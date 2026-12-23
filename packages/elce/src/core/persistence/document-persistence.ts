import { createActor, waitFor } from 'xstate'
import type { ActorRefFrom } from 'xstate'
import type { ProjectControllerPort } from '../controller/controller-types'
import type { MediaId, MediaMetadata } from '../document/content-document-types'
import { retainedHistoryMediaIds } from '../history/document-history'
import { MEDIA_TYPE } from '../media/media-config'
import type { DocumentUnitStore } from '../units/document-unit-store'
import type { ChangeBatch } from '../units/unit-types'
import { DEFAULT_COMPACTION_DELAY_MS } from './local-cache/local-cache-config'
import { mediaTypeFromMimeType } from '../media/media-resource-service'
import type { DocumentStore } from './indexed-db/document-store-types'
import type { ProjectSessionOperation } from '../projects/project-session-types'
import type { ProjectDocumentServices } from '../projects/project-document-services'
import { sameDocument } from '../projects/document-equality'
import { documentPersistenceMachine } from './document-persistence-machine'

export interface DocumentPersistenceOptions<TDocument> {
  readonly mediaSourceUrl?: (documentId: string, mediaId: MediaId) => string
  readonly onLocalSave?: (units: DocumentUnitStore<TDocument>) => void
  /** Quiet time after a write before the journal is folded into the image. */
  readonly compactionDelayMs?: number
}

export interface AttachedDocumentPersistence<TDocument> {
  flushLocalChanges(): Promise<void>
  restoreCurrentDocument(): Promise<void>
  installServerDocument(document: TDocument, uploadedMediaIds: readonly MediaId[]): Promise<void>
  detach(): void
}

type PersistedController<TDocument, TSelection, TProject> = ProjectControllerPort<TDocument, TSelection, TProject, ProjectSessionOperation>
type DocumentPersistenceActor = ActorRefFrom<typeof documentPersistenceMachine>

/** Restores the controller once and persists later document commits. */
export async function attachDocumentPersistence<TDocument, TSelection, TProject>(
  controller: PersistedController<TDocument, TSelection, TProject>,
  store: DocumentStore<TDocument>,
  documentServices: ProjectDocumentServices<TDocument>,
  options: DocumentPersistenceOptions<TDocument> = {},
): Promise<AttachedDocumentPersistence<TDocument>> {
  const persistence = new DocumentPersistence(controller, store, documentServices, options)
  await persistence.restoreCurrentDocument()
  persistence.start()
  return persistence
}

/**
 * Keeps the local copy of the active document: restores it, appends the batch
 * of each gesture to the journal, replaces the whole image when the document
 * itself was replaced, and folds the journal into the image when quiet.
 */
class DocumentPersistence<TDocument, TSelection, TProject> implements AttachedDocumentPersistence<TDocument> {
  /** The controller whose document is persisted. */
  private readonly controller: PersistedController<TDocument, TSelection, TProject>
  /** The local cache this document is written to. */
  private readonly store: DocumentStore<TDocument>
  /** Reads the identity, media and serialization of a document. */
  private readonly documentServices: ProjectDocumentServices<TDocument>
  /** Callbacks and delays supplied by the composition. */
  private readonly options: DocumentPersistenceOptions<TDocument>
  /** Owns restoration, serialized writes, failures, and compaction lifecycle. */
  private readonly actor: DocumentPersistenceActor
  /** The unit store the local copy holds. */
  private persistedUnits: DocumentUnitStore<TDocument>
  /** The last unit revision sent to IndexedDB. */
  private persistedRevision: number
  /** Media in the last document state sent to IndexedDB. */
  private persistedMedia: readonly MediaMetadata[]
  /** Media the history still needs, which the local copy keeps. */
  private retainedMediaIds: ReadonlySet<MediaId>
  /** Units the controller holds; a different store means the document was replaced. */
  private listenedUnits: DocumentUnitStore<TDocument>
  /** Batches the units committed since the last write. */
  private gestureBatches: ChangeBatch[] = []
  /** Stops listening to the units' commits. */
  private stopListening: () => void
  /** Waits for the quiet time after which the journal is folded into the image. */
  private compactionTimer: ReturnType<typeof setTimeout> | null = null
  /** Stops following the controller. */
  private subscription: { unsubscribe(): void } | null = null
  /** Prevents a confirmed server installation from being queued as a local edit. */
  private installingServerDocument = false

  /** Starts from the document the controller holds. */
  public constructor(
    controller: PersistedController<TDocument, TSelection, TProject>,
    store: DocumentStore<TDocument>,
    documentServices: ProjectDocumentServices<TDocument>,
    options: DocumentPersistenceOptions<TDocument>,
  ) {
    this.controller = controller
    this.store = store
    this.documentServices = documentServices
    this.options = options
    this.actor = createActor(documentPersistenceMachine).start()
    const { units } = controller.getSnapshot().context
    this.persistedUnits = units
    this.persistedRevision = units.units.currentRevision
    this.persistedMedia = documentServices.mediaFromUnits(units.units)
    this.retainedMediaIds = retainedMediaIdsOf(controller)
    this.listenedUnits = units
    this.stopListening = units.units.onCommit((batch) => this.gestureBatches.push(batch))
  }

  /** Follows the controller: each change of its document queues a local write. */
  public start(): void {
    this.actor.send({ type: 'ATTACH' })
    this.subscription = this.controller.subscribe(() => this.queueDocumentPersistence())
  }

  /** Writes what the controller changed and waits for every queued write. */
  public async flushLocalChanges(): Promise<void> {
    this.queueDocumentPersistence()
    await this.waitForWrites()
  }

  /** Restores the latest active-document cache before this window can edit. */
  public async restoreCurrentDocument(): Promise<void> {
    this.actor.send({ type: 'RESTORE.START' })
    try {
      await this.restoreFromCache()
    } catch (error) {
      this.actor.send({ type: 'RESTORE.FAILED' })
      throw error
    }
    this.actor.send({ type: 'RESTORE.SUCCEEDED' })
  }

  /** Loads and installs the active document while prior local writes are settled. */
  private async restoreFromCache(): Promise<void> {
    await this.waitForWrites()

    const { controller, store, documentServices, options } = this
    const currentUnits = controller.getSnapshot().context.units
    const currentDocumentId = documentServices.idFromUnits(currentUnits.units)
    const currentDocument = currentUnits.view()
    const storedDocument = await store.loadDocument(currentDocumentId)
    if (storedDocument === null) {
      await store.saveDocument(currentDocument)
      this.rememberCurrentUnits()
      options.onLocalSave?.(currentUnits)
      return
    }

    const isSameDocument = sameDocument(documentServices, currentDocument, storedDocument)
    if (!isSameDocument) {
      revokeRegisteredMediaSources(controller)
      controller.send({ type: 'document.replace', document: storedDocument })
      this.followReplacedUnits()
    }
    this.rememberCurrentUnits()
    const syncState = await store.loadSyncState(documentServices.id(storedDocument))
    controller.send({ type: 'document.sync.status', status: syncState.status })
    await restoreMediaSources(controller, controller.getSnapshot().context.units, store, documentServices, syncState.uploadedMediaIds, options.mediaSourceUrl)
    if (syncState.status !== 'synced') options.onLocalSave?.(controller.getSnapshot().context.units)
  }

  /** Installs a document the server confirmed, which the store already holds. */
  public async installServerDocument(document: TDocument, uploadedMediaIds: readonly MediaId[]): Promise<void> {
    await this.waitForWrites()

    const { controller, store, documentServices, options } = this
    const currentUnits = controller.getSnapshot().context.units
    if (documentServices.idFromUnits(currentUnits.units) !== documentServices.id(document)) throw new Error('Le document serveur ne correspond pas au projet actif.')

    revokeRegisteredMediaSources(controller)
    this.installingServerDocument = true
    try {
      controller.send({ type: 'document.replace', document })
    } finally {
      this.installingServerDocument = false
    }
    this.followReplacedUnits()
    this.rememberCurrentUnits()
    controller.send({ type: 'document.sync.status', status: 'synced' })
    await restoreMediaSources(controller, controller.getSnapshot().context.units, store, documentServices, uploadedMediaIds, options.mediaSourceUrl)
  }

  /** Stops following the controller, folds the journal into the image, and releases the history's media. */
  public detach(): void {
    const { controller, store, documentServices } = this
    this.subscription?.unsubscribe()
    this.stopListening()
    if (this.compactionTimer !== null) clearTimeout(this.compactionTimer)
    this.compactionTimer = null
    this.actor.send({ type: 'COMPACTION.CANCELLED' })
    this.actor.send({ type: 'DETACH.START' })
    const units = controller.getSnapshot().context.units
    const detachedDocumentId = documentServices.idFromUnits(units.units)
    const activeMediaIds = new Set(documentServices.mediaFromUnits(units.units).map((media) => media.id))
    const abandonedMediaIds = [...this.retainedMediaIds].filter((mediaId) => !activeMediaIds.has(mediaId))
    this.actor.send({
      type: 'WRITE.QUEUE',
      job: {
        kind: 'maintenance',
        run: async () => {
          const cleanups = [store.compact(detachedDocumentId).catch((error: unknown) => {
            console.error('Échec de compaction du cache local Elcé.', error)
          })]
          if (abandonedMediaIds.length > 0) {
            cleanups.push(store.deleteMedia(abandonedMediaIds).catch((error: unknown) => {
              console.error('Échec du nettoyage des médias de l’historique Elcé.', error)
            }))
          }
          await Promise.all(cleanups)
          return { fullImageWritten: false, detached: true }
        },
        reportFailure: (error) => console.error('Échec de fermeture du cache local Elcé.', error),
      },
    })
    revokeRegisteredMediaSources(controller)
  }

  /** Listens to the units of a document the controller replaced; returns whether it did. */
  private followReplacedUnits(): boolean {
    const { units } = this.controller.getSnapshot().context
    if (units === this.listenedUnits) return false
    this.stopListening()
    this.listenedUnits = units
    this.gestureBatches = []
    this.stopListening = units.units.onCommit((batch) => this.gestureBatches.push(batch))
    return true
  }

  /** Records the current store after a full document installation. */
  private rememberCurrentUnits(): void {
    const units = this.controller.getSnapshot().context.units
    this.persistedUnits = units
    this.persistedRevision = units.units.currentRevision
    this.persistedMedia = this.documentServices.mediaFromUnits(units.units)
    this.retainedMediaIds = retainedMediaIdsOf(this.controller)
  }

  /** Folds the journal into the image once the application has been quiet for a while. */
  private scheduleCompaction(documentId: string): void {
    if (this.compactionTimer !== null) clearTimeout(this.compactionTimer)
    this.actor.send({ type: 'COMPACTION.SCHEDULED' })
    this.compactionTimer = setTimeout(() => {
      this.compactionTimer = null
      this.actor.send({ type: 'COMPACTION.ELAPSED' })
      this.actor.send({
        type: 'WRITE.QUEUE',
        job: {
          kind: 'maintenance',
          run: async () => {
            await this.store.compact(documentId)
            return { fullImageWritten: false, detached: false }
          },
          reportFailure: (error) => console.error('Échec de compaction du cache local Elcé.', error),
        },
      })
    }, this.options.compactionDelayMs ?? DEFAULT_COMPACTION_DELAY_MS)
  }

  /** Queues changed units and media metadata without assembling the current document. */
  private queueDocumentPersistence(): void {
    const { controller, store, documentServices, options } = this
    const { units } = controller.getSnapshot().context
    const replaced = this.followReplacedUnits()
    if (this.installingServerDocument) {
      this.rememberCurrentUnits()
      return
    }
    const nextRetainedMediaIds = retainedMediaIdsOf(controller)
    const currentMedia = documentServices.mediaFromUnits(units.units)
    const currentMediaIds = currentMedia.map((media) => media.id)
    const unitsChanged = units !== this.persistedUnits || units.units.currentRevision !== this.persistedRevision
    if (!unitsChanged && sameMediaIds(this.retainedMediaIds, nextRetainedMediaIds)) return

    const nextMediaIds = new Set(currentMediaIds)
    const removedMediaIds = this.persistedMedia
      .map((media) => media.id)
      .filter((mediaId) => !nextMediaIds.has(mediaId) && !nextRetainedMediaIds.has(mediaId))
    const releasedMediaIds = [...this.retainedMediaIds]
      .filter((mediaId) => !nextRetainedMediaIds.has(mediaId) && !nextMediaIds.has(mediaId))
    const releasedCurrentImages = [...this.retainedMediaIds]
      .filter((mediaId) => !nextRetainedMediaIds.has(mediaId)
        && currentMedia.some((media) => media.id === mediaId && mediaTypeFromMimeType(media.mimeType) === MEDIA_TYPE.IMAGE))
    const mediaToDelete = [...new Set([...removedMediaIds, ...releasedMediaIds])]
    this.persistedUnits = units
    this.persistedRevision = units.units.currentRevision
    this.persistedMedia = currentMedia
    this.retainedMediaIds = nextRetainedMediaIds
    const batches = this.gestureBatches
    this.gestureBatches = []
    const wholeImage = unitsChanged && (replaced || batches.length === 0)
    const documentId = documentServices.idFromUnits(units.units)
    this.actor.send({
      type: 'WRITE.QUEUE',
      job: {
        kind: 'save',
        run: async (needsFullImage) => {
          const replaceImage = needsFullImage || wholeImage
          const fullImageWritten = unitsChanged && replaceImage
          if (unitsChanged && replaceImage) {
            const document = units.view()
            if (mediaToDelete.length > 0) await store.saveDocumentAndDeleteMedia(document, mediaToDelete)
            else await store.saveDocument(document)
          } else if (unitsChanged) {
            await store.appendBatches(documentId, currentMediaIds, batches, mediaToDelete)
            this.scheduleCompaction(documentId)
          } else if (mediaToDelete.length > 0) {
            await store.deleteMedia(mediaToDelete)
          }
          if (releasedCurrentImages.length > 0 && options.mediaSourceUrl !== undefined) {
            const checkpoint = await store.loadSyncState(documentId)
            const uploadedIds = releasedCurrentImages.filter((mediaId) => checkpoint.uploadedMediaIds.includes(mediaId))
            if (uploadedIds.length > 0) {
              await store.deleteMedia(uploadedIds)
              for (const mediaId of uploadedIds) {
                const previous = controller.getSnapshot().context.mediaSources[mediaId]
                if (previous?.startsWith('blob:') === true) URL.revokeObjectURL(previous)
                controller.send({ type: 'media.source.register', mediaId, source: options.mediaSourceUrl(documentId, mediaId) })
              }
            }
          }
          if (unitsChanged) {
            controller.send({ type: 'document.sync.status', status: 'pending' })
            options.onLocalSave?.(units)
          }
          return { fullImageWritten, detached: false }
        },
        reportFailure: (error) => {
          console.error('Échec de sauvegarde du document Elcé.', error)
        },
      },
    })
  }

  /** Waits until every queued local write has settled and reports its last failure. */
  private async waitForWrites(): Promise<void> {
    await waitFor(this.actor, (snapshot) => snapshot.matches({ writes: 'idle' }))
    const error = this.actor.getSnapshot().context.lastSaveError
    if (error !== null) throw error
  }
}

/** Lists the media the history still needs, read from the batches the controller recorded. */
function retainedMediaIdsOf<TDocument, TSelection, TProject>(
  controller: ProjectControllerPort<TDocument, TSelection, TProject, ProjectSessionOperation>,
): ReadonlySet<MediaId> {
  const { history, units } = controller.getSnapshot().context
  return retainedHistoryMediaIds(history, (batch) => units.createdMediaIds(batch))
}

/** Avoids scheduling a store write when the history retains the same blobs. */
function sameMediaIds(left: ReadonlySet<MediaId>, right: ReadonlySet<MediaId>): boolean {
  return left.size === right.size && [...left].every((mediaId) => right.has(mediaId))
}

/** Restores browser object URLs for media already persisted with the document. */
async function restoreMediaSources<TDocument, TSelection, TProject>(
  controller: ProjectControllerPort<TDocument, TSelection, TProject, ProjectSessionOperation>,
  units: DocumentUnitStore<TDocument>,
  store: DocumentStore<TDocument>,
  documentServices: ProjectDocumentServices<TDocument>,
  uploadedMediaIds: readonly MediaId[],
  mediaSourceUrl?: (documentId: string, mediaId: MediaId) => string,
): Promise<void> {
  const documentId = documentServices.idFromUnits(units.units)
  for (const media of documentServices.mediaFromUnits(units.units)) {
    if (controller.getSnapshot().context.mediaSources[media.id] !== undefined) continue
    const uploadedImage = uploadedMediaIds.includes(media.id)
      && mediaTypeFromMimeType(media.mimeType) === MEDIA_TYPE.IMAGE
      && mediaSourceUrl !== undefined
      && !retainedMediaIdsOf(controller).has(media.id)
    const blob = uploadedImage ? null : await store.loadMedia(media.id)
    let source: string | null = null
    if (uploadedImage) {
      await store.deleteMedia([media.id])
      source = mediaSourceUrl!(documentId, media.id)
    } else if (blob !== null && typeof URL.createObjectURL === 'function') {
      source = URL.createObjectURL(blob)
    } else if (uploadedMediaIds.includes(media.id) && mediaSourceUrl !== undefined) {
      source = mediaSourceUrl(documentId, media.id)
    }
    if (source === null) continue
    controller.send({ type: 'media.source.register', mediaId: media.id, source })
  }
}

/** Releases object URLs registered by the current controller session. */
function revokeRegisteredMediaSources<TDocument, TSelection, TProject>(
  controller: ProjectControllerPort<TDocument, TSelection, TProject, ProjectSessionOperation>,
): void {
  if (typeof URL.revokeObjectURL !== 'function') return
  for (const source of Object.values(controller.getSnapshot().context.mediaSources)) {
    if (source.startsWith('blob:')) URL.revokeObjectURL(source)
  }
}

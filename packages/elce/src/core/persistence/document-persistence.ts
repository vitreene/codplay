import type { ProjectControllerPort } from '../controller/controller-types'
import type { MediaId } from '../document/content-document-types'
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

export interface DocumentPersistenceOptions<TDocument> {
  readonly mediaSourceUrl?: (documentId: string, mediaId: MediaId) => string
  readonly onLocalSave?: (document: TDocument) => void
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
  /** The document the local copy holds. */
  private persistedDocument: TDocument
  /** Media the history still needs, which the local copy keeps. */
  private retainedMediaIds: ReadonlySet<MediaId>
  /** The writes queued so far; each waits for the one before. */
  private pendingSave: Promise<void> = Promise.resolve()
  /** The error of the last write, until a write succeeds. */
  private lastSaveError: unknown = null
  /** Units the controller holds; a different store means the document was replaced. */
  private listenedUnits: DocumentUnitStore<TDocument>
  /** Batches the units committed since the last write. */
  private gestureBatches: ChangeBatch[] = []
  /** Stops listening to the units' commits. */
  private stopListening: () => void
  /** True after a failed write, which leaves a hole in the journal: the next write replaces the whole image. */
  private needsFullImage = false
  /** Waits for the quiet time after which the journal is folded into the image. */
  private compactionTimer: ReturnType<typeof setTimeout> | null = null
  /** Stops following the controller. */
  private subscription: { unsubscribe(): void } | null = null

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
    const { document, units } = controller.getSnapshot().context
    this.persistedDocument = document
    this.retainedMediaIds = retainedMediaIdsOf(controller)
    this.listenedUnits = units
    this.stopListening = units.units.onCommit((batch) => this.gestureBatches.push(batch))
  }

  /** Follows the controller: each change of its document queues a local write. */
  public start(): void {
    this.subscription = this.controller.subscribe(() => this.queueDocumentPersistence())
  }

  /** Writes what the controller changed and waits for every queued write. */
  public async flushLocalChanges(): Promise<void> {
    this.queueDocumentPersistence()
    await this.pendingSave
    if (this.lastSaveError !== null) throw this.lastSaveError
  }

  /** Restores the latest active-document cache before this window can edit. */
  public async restoreCurrentDocument(): Promise<void> {
    await this.pendingSave
    if (this.lastSaveError !== null) throw this.lastSaveError

    const { controller, store, documentServices, options } = this
    const currentDocument = controller.getSnapshot().context.document
    const currentDocumentId = documentServices.id(currentDocument)
    const storedDocument = await store.loadDocument(currentDocumentId)
    if (storedDocument === null) {
      await store.saveDocument(currentDocument)
      this.persistedDocument = currentDocument
      options.onLocalSave?.(currentDocument)
      return
    }

    const isSameDocument = sameDocument(documentServices, currentDocument, storedDocument)
    this.persistedDocument = isSameDocument ? currentDocument : storedDocument
    if (!isSameDocument) {
      revokeRegisteredMediaSources(controller)
      controller.send({ type: 'document.replace', document: storedDocument })
      this.followReplacedUnits()
    }
    const syncState = await store.loadSyncState(documentServices.id(storedDocument))
    controller.send({ type: 'document.sync.status', status: syncState.status })
    await restoreMediaSources(controller, isSameDocument ? currentDocument : storedDocument, store, documentServices, syncState.uploadedMediaIds, options.mediaSourceUrl)
    if (syncState.status !== 'synced') options.onLocalSave?.(this.persistedDocument)
  }

  /** Installs a document the server confirmed, which the store already holds. */
  public async installServerDocument(document: TDocument, uploadedMediaIds: readonly MediaId[]): Promise<void> {
    await this.pendingSave
    if (this.lastSaveError !== null) throw this.lastSaveError

    const { controller, store, documentServices, options } = this
    const currentDocument = controller.getSnapshot().context.document
    if (documentServices.id(currentDocument) !== documentServices.id(document)) throw new Error('Le document serveur ne correspond pas au projet actif.')

    revokeRegisteredMediaSources(controller)
    this.persistedDocument = document
    controller.send({ type: 'document.replace', document })
    this.followReplacedUnits()
    controller.send({ type: 'document.sync.status', status: 'synced' })
    await restoreMediaSources(controller, document, store, documentServices, uploadedMediaIds, options.mediaSourceUrl)
  }

  /** Stops following the controller, folds the journal into the image, and releases the history's media. */
  public detach(): void {
    const { controller, store, documentServices } = this
    this.subscription?.unsubscribe()
    this.stopListening()
    if (this.compactionTimer !== null) clearTimeout(this.compactionTimer)
    const document = controller.getSnapshot().context.document
    const detachedDocumentId = documentServices.id(document)
    void this.pendingSave.then(() => store.compact(detachedDocumentId)).catch((error: unknown) => {
      console.error('Échec de compaction du cache local Elcé.', error)
    })
    const activeMediaIds = new Set(documentServices.media(document).map((media) => media.id))
    const abandonedMediaIds = [...this.retainedMediaIds].filter((mediaId) => !activeMediaIds.has(mediaId))
    if (abandonedMediaIds.length > 0) {
      void this.pendingSave.then(() => store.deleteMedia(abandonedMediaIds)).catch((error: unknown) => {
        console.error('Échec du nettoyage des médias de l’historique Elcé.', error)
      })
    }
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

  /** Folds the journal into the image once the application has been quiet for a while. */
  private scheduleCompaction(documentId: string): void {
    if (this.compactionTimer !== null) clearTimeout(this.compactionTimer)
    this.compactionTimer = setTimeout(() => {
      this.compactionTimer = null
      this.pendingSave = this.pendingSave.then(() => this.store.compact(documentId)).catch((error: unknown) => {
        console.error('Échec de compaction du cache local Elcé.', error)
      })
    }, this.options.compactionDelayMs ?? DEFAULT_COMPACTION_DELAY_MS)
  }

  /** Queues the latest actor-owned document once for local persistence. */
  private queueDocumentPersistence(): void {
    const { controller, store, documentServices, options } = this
    const { document } = controller.getSnapshot().context
    const replaced = this.followReplacedUnits()
    const nextRetainedMediaIds = retainedMediaIdsOf(controller)
    const documentChanged = document !== this.persistedDocument
    if (!documentChanged && sameMediaIds(this.retainedMediaIds, nextRetainedMediaIds)) return

    const currentMedia = documentServices.media(document)
    const persistedMedia = documentServices.media(this.persistedDocument)
    const nextMediaIds = new Set(currentMedia.map((media) => media.id))
    const removedMediaIds = persistedMedia
      .map((media) => media.id)
      .filter((mediaId) => !nextMediaIds.has(mediaId) && !nextRetainedMediaIds.has(mediaId))
    const releasedMediaIds = [...this.retainedMediaIds]
      .filter((mediaId) => !nextRetainedMediaIds.has(mediaId) && !nextMediaIds.has(mediaId))
    const releasedCurrentImages = [...this.retainedMediaIds]
      .filter((mediaId) => !nextRetainedMediaIds.has(mediaId)
        && currentMedia.some((media) => media.id === mediaId && mediaTypeFromMimeType(media.mimeType) === MEDIA_TYPE.IMAGE))
    const mediaToDelete = [...new Set([...removedMediaIds, ...releasedMediaIds])]
    this.persistedDocument = document
    this.retainedMediaIds = nextRetainedMediaIds
    const batches = this.gestureBatches
    this.gestureBatches = []
    const wholeImage = replaced || this.needsFullImage || batches.length === 0
    this.needsFullImage = false
    this.pendingSave = this.pendingSave
      .then(async () => {
        if (documentChanged && wholeImage) {
          if (mediaToDelete.length > 0) await store.saveDocumentAndDeleteMedia(document, mediaToDelete)
          else await store.saveDocument(document)
        } else if (documentChanged) {
          await store.appendBatches(document, batches, mediaToDelete)
          this.scheduleCompaction(documentServices.id(document))
        } else if (mediaToDelete.length > 0) {
          await store.deleteMedia(mediaToDelete)
        }
        if (releasedCurrentImages.length > 0 && options.mediaSourceUrl !== undefined) {
          const documentId = documentServices.id(document)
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
      })
      .then(() => {
        this.lastSaveError = null
        if (documentChanged) {
          controller.send({ type: 'document.sync.status', status: 'pending' })
          options.onLocalSave?.(document)
        }
      })
      .catch((error: unknown) => {
        this.lastSaveError = error
        this.needsFullImage = true
        console.error('Échec de sauvegarde du document Elcé.', error)
      })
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
  document: TDocument | null,
  store: DocumentStore<TDocument>,
  documentServices: ProjectDocumentServices<TDocument>,
  uploadedMediaIds: readonly MediaId[],
  mediaSourceUrl?: (documentId: string, mediaId: MediaId) => string,
): Promise<void> {
  if (document === null) return
  for (const media of documentServices.media(document)) {
    if (controller.getSnapshot().context.mediaSources[media.id] !== undefined) continue
    const uploadedImage = uploadedMediaIds.includes(media.id)
      && mediaTypeFromMimeType(media.mimeType) === MEDIA_TYPE.IMAGE
      && mediaSourceUrl !== undefined
      && !retainedMediaIdsOf(controller).has(media.id)
    const blob = uploadedImage ? null : await store.loadMedia(media.id)
    let source: string | null = null
    if (uploadedImage) {
      await store.deleteMedia([media.id])
      source = mediaSourceUrl!(documentServices.id(document), media.id)
    } else if (blob !== null && typeof URL.createObjectURL === 'function') {
      source = URL.createObjectURL(blob)
    } else if (uploadedMediaIds.includes(media.id) && mediaSourceUrl !== undefined) {
      source = mediaSourceUrl(documentServices.id(document), media.id)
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

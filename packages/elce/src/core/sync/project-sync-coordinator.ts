import { assign, createActor, setup, waitFor } from 'xstate'
import type { ActorRefFrom } from 'xstate'
import { MEDIA_TYPE } from '../media/media-config'
import { PROJECT_SYNC_DEBOUNCE_MS } from '../persistence/project-api/project-api-config'
import { mediaTypeFromMimeType } from '../media/media-resource-service'
import type { DocumentSyncState, DocumentStore } from '../persistence/indexed-db/document-store-types'
import type { ProjectApiClient } from '../persistence/project-api/project-api-client'
import type { ElceProjectSummary } from '../persistence/project-api/project-api-types'
import { ElceProjectApiError } from '../persistence/project-api/project-http-transport'
import { retainedHistoryMediaIds } from '../history/document-history'
import type { ProjectControllerPort } from '../controller/controller-types'
import type { ProjectSessionOperation } from '../projects/project-session-types'
import type { ProjectDocumentServices } from '../projects/project-document-services'
import { sameDocument } from '../projects/document-equality'
import type { UnitStore } from '../units/unit-store'
import type { UnitKey } from '../units/unit-types'
import type { DocumentUnitStore } from '../units/document-unit-store'

type SyncTarget<TDocument> = Readonly<{
  units: DocumentUnitStore<TDocument>
  revision: number
}>

/** The units a patch carried, with the version each had when it was read. */
type SentUnits = ReadonlyMap<UnitKey, number>

type ProjectSyncContext<TDocument> = Readonly<{
  latestTarget: SyncTarget<TDocument> | null
  inFlightTarget: SyncTarget<TDocument> | null
  lastFailure: unknown | null
  suspendAfterWrite: boolean
}>

type ProjectSyncEvent<TDocument> =
  | Readonly<{ type: 'SCHEDULE'; target: SyncTarget<TDocument> }>
  | Readonly<{ type: 'RESUME'; target: SyncTarget<TDocument> }>
  | Readonly<{ type: 'FLUSH' }>
  | Readonly<{ type: 'SUSPEND' }>
  | Readonly<{ type: 'CANCEL_TIMER' }>
  | Readonly<{ type: 'WRITE.SUCCEEDED' }>
  | Readonly<{ type: 'WRITE.FAILED'; error: unknown }>

/** Creates the coordinator actor that owns scheduling and write transitions. */
function createProjectSyncMachine<TDocument>(
  synchronizeDocument: (target: SyncTarget<TDocument> | null) => Promise<void>,
  onFailure: (error: unknown) => void,
) {
  return setup({
    types: {
      context: {} as ProjectSyncContext<TDocument>,
      events: {} as ProjectSyncEvent<TDocument>,
    },
    delays: {
      debounce: () => PROJECT_SYNC_DEBOUNCE_MS,
    },
    actions: {
      scheduleDocument: assign(({ event }) => event.type === 'SCHEDULE'
        ? { latestTarget: event.target, lastFailure: null }
        : {}),
      resumeDocument: assign(({ event }) => event.type === 'RESUME'
        ? { latestTarget: event.target, lastFailure: null, suspendAfterWrite: false }
        : {}),
      captureLatestDocument: assign(({ context }) => ({ inFlightTarget: context.latestTarget })),
      startWrite: ({ context, self }) => {
        void synchronizeDocument(context.inFlightTarget).then(
          () => self.send({ type: 'WRITE.SUCCEEDED' }),
          (error: unknown) => self.send({ type: 'WRITE.FAILED', error }),
        )
      },
      requestSuspension: assign({ suspendAfterWrite: true }),
      resumeDuringWrite: assign(({ event }) => event.type === 'RESUME'
        ? { latestTarget: event.target, lastFailure: null, suspendAfterWrite: false }
        : {}),
      clearFailure: assign({ lastFailure: null }),
      recordFailure: assign(({ event }) => {
        if (event.type !== 'WRITE.FAILED') return {}
        onFailure(event.error)
        return { lastFailure: event.error }
      }),
      clearSuspension: assign({ suspendAfterWrite: false }),
    },
    guards: {
      suspensionRequested: ({ context }) => context.suspendAfterWrite,
      hasFailure: ({ context }) => context.lastFailure !== null,
      hasNewerDocument: ({ context }) => context.latestTarget !== context.inFlightTarget,
    },
  }).createMachine({
    id: 'project-sync-coordinator',
    initial: 'idle',
    context: {
      latestTarget: null,
      inFlightTarget: null,
      lastFailure: null,
      suspendAfterWrite: false,
    } satisfies ProjectSyncContext<TDocument>,
    states: {
      idle: {
        on: {
          SCHEDULE: { target: 'scheduled', actions: 'scheduleDocument' },
          RESUME: { target: 'scheduled', actions: 'resumeDocument' },
          FLUSH: { target: 'writing', actions: 'clearFailure' },
          SUSPEND: 'suspended',
        },
      },
      scheduled: {
        after: {
          debounce: 'writing',
        },
        on: {
          SCHEDULE: { target: 'scheduled', reenter: true, actions: 'scheduleDocument' },
          RESUME: { target: 'scheduled', reenter: true, actions: 'resumeDocument' },
          FLUSH: { target: 'writing', actions: 'clearFailure' },
          SUSPEND: 'suspended',
          CANCEL_TIMER: 'idle',
        },
      },
      writing: {
        entry: ['captureLatestDocument', 'startWrite'],
        on: {
          SCHEDULE: { actions: 'scheduleDocument' },
          RESUME: { actions: 'resumeDuringWrite' },
          SUSPEND: { actions: 'requestSuspension' },
          'WRITE.SUCCEEDED': { target: 'settling', actions: 'clearFailure' },
          'WRITE.FAILED': { target: 'settling', actions: 'recordFailure' },
        },
      },
      settling: {
        always: [
          { guard: 'suspensionRequested', target: 'suspended', actions: 'clearSuspension' },
          { guard: 'hasFailure', target: 'failed' },
          { guard: 'hasNewerDocument', target: 'writing', reenter: true },
          { target: 'idle' },
        ],
      },
      failed: {
        on: {
          SCHEDULE: { target: 'scheduled', actions: 'scheduleDocument' },
          RESUME: { target: 'scheduled', actions: 'resumeDocument' },
          FLUSH: { target: 'writing', actions: 'clearFailure' },
          SUSPEND: 'suspended',
        },
      },
      suspended: {
        on: {
          SCHEDULE: { actions: 'scheduleDocument' },
          RESUME: { target: 'scheduled', actions: 'resumeDocument' },
          FLUSH: {},
          SUSPEND: {},
        },
      },
    },
  })
}

type ProjectSyncActor<TDocument> = ActorRefFrom<ReturnType<typeof createProjectSyncMachine<TDocument>>>

/** Coalesces local saves into serialized project and media API requests. */
export class ProjectSyncCoordinator<TDocument, TSerialized, TSelection> {
  private readonly controller: ProjectControllerPort<TDocument, TSelection, ElceProjectSummary, ProjectSessionOperation>
  private readonly store: DocumentStore<TDocument>
  private readonly api: ProjectApiClient<TDocument, TSerialized>
  private readonly documentServices: ProjectDocumentServices<TDocument>
  private readonly actor: ProjectSyncActor<TDocument>

  public constructor(
    controller: ProjectControllerPort<TDocument, TSelection, ElceProjectSummary, ProjectSessionOperation>,
    store: DocumentStore<TDocument>,
    api: ProjectApiClient<TDocument, TSerialized>,
    documentServices: ProjectDocumentServices<TDocument>,
  ) {
    this.controller = controller
    this.store = store
    this.api = api
    this.documentServices = documentServices
    this.actor = createActor(createProjectSyncMachine<TDocument>(
      (target) => target === null ? Promise.resolve() : this.synchronize(target),
      (error) => {
        this.controller.send({ type: 'document.sync.status', status: 'pending' })
        console.error('La synchronisation locale Elcé a échoué.', error)
      },
    )).start()
    if (typeof window !== 'undefined') window.addEventListener('online', this.retry)
  }

  /** Schedules synchronization after the matching document has been cached. */
  public schedule(units: DocumentUnitStore<TDocument>): void {
    this.controller.send({ type: 'document.sync.status', status: 'pending' })
    this.actor.send({ type: 'SCHEDULE', target: { units, revision: units.units.currentRevision } })
  }

  /** Waits for the queued document and every referenced media upload to be acknowledged. */
  public async waitUntilCurrentDocumentSynced(flushLocal?: () => Promise<void>): Promise<void> {
    if (String(this.actor.getSnapshot().value) === 'suspended') throw new Error('La synchronisation Elcé est suspendue.')
    for (;;) {
      await flushLocal?.()
      const units = this.controller.getSnapshot().context.units
      const revision = units.units.currentRevision
      const target = this.actor.getSnapshot().context.latestTarget
      if (target?.units !== units || target.revision !== revision) {
        if (flushLocal === undefined) {
          throw new Error('Le document courant doit être enregistré localement avant sa synchronisation.')
        }
        this.schedule(units)
      }
      await this.flushNow()

      if (this.controller.getSnapshot().context.units !== units || units.units.currentRevision !== revision) {
        if (flushLocal === undefined) throw new Error('Le document a changé pendant l’attente de sa synchronisation.')
        continue
      }

      const syncState = await this.store.loadSyncState(this.documentServices.idFromUnits(units.units))
      switch (syncState.status) {
        case 'synced':
          if (syncState.remoteRevision !== null) return
          break
        case 'conflict':
          throw new Error('Le document présente un conflit avec sa version serveur.')
        case 'pending':
          break
      }

      const { lastFailure } = this.actor.getSnapshot().context
      if (lastFailure !== null) throw lastFailure
      throw new Error('La synchronisation du document ne s’est pas terminée.')
    }
  }

  /** Flushes pending writes immediately or waits for an attempt already in progress. */
  public async flushNow(): Promise<void> {
    this.actor.send({ type: 'FLUSH' })
    await waitFor(this.actor, (snapshot) => ['idle', 'failed', 'suspended'].includes(String(snapshot.value)))
  }

  /** Stops new network writes and waits for the current write to settle. */
  public async suspend(): Promise<void> {
    this.actor.send({ type: 'SUSPEND' })
    await waitFor(this.actor, (snapshot) => String(snapshot.value) === 'suspended')
  }

  /** Resumes server synchronization from the latest locally restored document. */
  public resume(units: DocumentUnitStore<TDocument>): void {
    this.controller.send({ type: 'document.sync.status', status: 'pending' })
    this.actor.send({ type: 'RESUME', target: { units, revision: units.units.currentRevision } })
  }

  /** Reports synchronization work that must keep its edit grant alive. */
  public hasPendingWork(): boolean {
    const snapshot = this.actor.getSnapshot()
    return ['scheduled', 'writing'].includes(String(snapshot.value)) || snapshot.context.lastFailure !== null
  }

  /** Releases pending timers and the browser network-recovery listener. */
  public destroy(): void {
    this.actor.send({ type: 'CANCEL_TIMER' })
    if (typeof window !== 'undefined') window.removeEventListener('online', this.retry)
  }

  /** Saves the current document revision before transferring its media. */
  private async synchronize(target: SyncTarget<TDocument>): Promise<void> {
    const { units: documentUnits, revision: scheduledRevision } = target
    const units = documentUnits.units
    if (units.currentRevision !== scheduledRevision) {
      this.schedule(documentUnits)
      return
    }
    const documentId = this.documentServices.idFromUnits(units)
    const media = this.documentServices.mediaFromUnits(units)
    let syncState = await this.store.loadSyncState(documentId)
    if (syncState.status === 'conflict') {
      this.controller.send({ type: 'document.sync.status', status: 'conflict' })
      return
    }
    if (syncState.status === 'synced' && syncState.remoteRevision !== null) {
      this.controller.send({ type: 'document.sync.status', status: 'synced' })
      return
    }

    const unitsRevision = units.currentRevision
    let remoteRevision: number
    let sent: SentUnits | null = null
    switch (syncState.remoteRevision) {
      case null:
        remoteRevision = await this.createOrConfirmProject(documentUnits, syncState)
        if (remoteRevision < 0) return
        break
      default:
        if (syncState.pendingUnitKeys !== undefined) {
          sent = new Map(syncState.pendingUnitKeys.map((key) => [key, units.version(key)]))
          remoteRevision = await this.patchOrConfirmDocument(documentId, documentUnits, syncState, syncState.pendingUnitKeys)
        } else {
          remoteRevision = await this.saveOrConfirmDocument(documentUnits, syncState)
        }
        if (remoteRevision < 0) return
        break
    }

    syncState = await this.settleProgress(documentId, remoteRevision, sent, units, unitsRevision)

    for (const mediaItem of media) {
      if (syncState.uploadedMediaIds.includes(mediaItem.id)) continue
      let blob = await this.store.loadMedia(mediaItem.id)
      const sourceProjectId = syncState.mediaSourceProjectIds?.[mediaItem.id]
      if (blob === null && sourceProjectId !== undefined) {
        blob = await this.api.downloadMedia(sourceProjectId, mediaItem.id)
        await this.store.saveMedia({ id: mediaItem.id, blob })
      }
      if (blob === null) throw new Error(`Le média local ${mediaItem.id} est absent avant son transfert.`)

      let source: string
      try {
        source = await this.api.uploadMedia(documentId, mediaItem, blob)
      } catch (error) {
        if (this.mergeServerDuplicate(error, documentUnits, mediaItem.id)) return
        throw error
      }

      syncState = await this.saveProgress(documentId, { uploadedMediaIds: [...syncState.uploadedMediaIds, mediaItem.id], status: 'pending' })
      if (mediaTypeFromMimeType(mediaItem.mimeType) === MEDIA_TYPE.IMAGE
        && !retainedHistoryMediaIds(
          this.controller.getSnapshot().context.history,
          (batch) => this.controller.getSnapshot().context.units.createdMediaIds(batch),
        ).has(mediaItem.id)) {
        await this.store.deleteMedia([mediaItem.id])
        this.replaceMediaSource(mediaItem.id, source)
      }
    }

    const latestTarget = this.actor.getSnapshot().context.latestTarget
    const status = latestTarget?.units === documentUnits && latestTarget.revision === scheduledRevision
      && units.currentRevision === scheduledRevision
      ? 'synced'
      : 'pending'
    await this.saveProgress(documentId, { uploadedMediaIds: syncState.uploadedMediaIds, status })
    this.controller.send({ type: 'document.sync.status', status })
  }

  /** Creates a project or verifies an identical remote project after a lost checkpoint. */
  private async createOrConfirmProject(documentUnits: DocumentUnitStore<TDocument>, syncState: DocumentSyncState): Promise<number> {
    try {
      return await this.api.createProject(documentUnits.view())
    } catch (error) {
      if (!(error instanceof ElceProjectApiError) || error.code !== 'project_already_exists') throw error
      return this.confirmRemoteDocument(documentUnits, syncState)
    }
  }

  /** Updates a project with If-Match and marks a changed remote revision as conflict. */
  private async saveOrConfirmDocument(documentUnits: DocumentUnitStore<TDocument>, syncState: DocumentSyncState): Promise<number> {
    try {
      return await this.api.saveDocument(documentUnits.view(), syncState.remoteRevision!)
    } catch (error) {
      if (!(error instanceof ElceProjectApiError) || error.code !== 'revision_mismatch') throw error
      return this.confirmRemoteDocument(documentUnits, syncState)
    }
  }

  /** Sends the pending units as a patch; a stale revision follows the same confirmation as a replacement. */
  private async patchOrConfirmDocument(
    documentId: string,
    documentUnits: DocumentUnitStore<TDocument>,
    syncState: DocumentSyncState,
    keys: readonly UnitKey[],
  ): Promise<number> {
    if (keys.length === 0) return syncState.remoteRevision!
    const units = documentUnits.units
    const patch = {
      units: keys.map((key) => units.has(key) ? { key, value: units.read(key) } : { key, removed: true as const }),
    }
    try {
      return await this.api.patchDocument(documentId, patch, syncState.remoteRevision!)
    } catch (error) {
      if (!(error instanceof ElceProjectApiError) || error.code !== 'revision_mismatch') throw error
      return this.confirmRemoteDocument(documentUnits, syncState)
    }
  }

  /**
   * Records the confirmed revision and what is still to send. After a patch, a unit
   * stays pending when it changed since it was read; after a replacement, nothing is
   * pending when no unit changed since the document was read, and the pending set is
   * otherwise unknown (the next send is a full replacement).
   */
  private async settleProgress(
    documentId: string,
    remoteRevision: number,
    sent: SentUnits | null,
    units: UnitStore,
    unitsRevision: number,
  ): Promise<DocumentSyncState> {
    const stored = await this.store.loadSyncState(documentId)
    const { pendingUnitKeys: _previous, ...rest } = stored
    const pendingUnitKeys = sent === null
      ? units.currentRevision === unitsRevision ? [] : undefined
      : stored.pendingUnitKeys?.filter((key) => !sent.has(key) || units.version(key) !== sent.get(key))
    const settled: DocumentSyncState = {
      ...rest,
      remoteRevision,
      status: 'pending',
      ...(pendingUnitKeys === undefined ? {} : { pendingUnitKeys }),
    }
    await this.store.saveSyncState(settled)
    return settled
  }

  /** Saves the progress fields over the stored checkpoint, so units marked pending since it was read are kept. */
  private async saveProgress(
    documentId: string,
    progress: Pick<DocumentSyncState, 'uploadedMediaIds' | 'status'>,
  ): Promise<DocumentSyncState> {
    const next = { ...await this.store.loadSyncState(documentId), ...progress }
    await this.store.saveSyncState(next)
    return next
  }

  /** Accepts a lost response only when the server document already matches locally. */
  private async confirmRemoteDocument(documentUnits: DocumentUnitStore<TDocument>, syncState: DocumentSyncState): Promise<number> {
    const document = documentUnits.view()
    const remote = await this.api.readProject(this.documentServices.idFromUnits(documentUnits.units))
    if (sameDocument(this.documentServices, remote.document, document)) return remote.revision
    await this.store.saveSyncState({ ...syncState, remoteRevision: remote.revision, status: 'conflict' })
    this.controller.send({ type: 'document.sync.status', status: 'conflict' })
    return -1
  }

  /** Merges content the server identifies as a duplicate through the document command. */
  private mergeServerDuplicate(error: unknown, documentUnits: DocumentUnitStore<TDocument>, duplicateMediaId: string): boolean {
    if (!(error instanceof ElceProjectApiError) || error.code !== 'media_already_exists' || error.mediaId === null) return false
    if (!this.documentServices.mediaFromUnits(documentUnits.units).some((media) => media.id === error.mediaId)) return false
    const documentId = this.documentServices.idFromUnits(documentUnits.units)
    if (this.controller.getSnapshot().context.activeProject?.id !== documentId) return false
    this.controller.send({
      type: 'document.sync.merge',
      projectId: documentId,
      canonicalMediaId: error.mediaId,
      duplicateMediaId,
    })
    return true
  }

  /** Replaces the imported Blob URL with the confirmed server URL in XState. */
  private replaceMediaSource(mediaId: string, source: string): void {
    const previous = this.controller.getSnapshot().context.mediaSources[mediaId]
    if (previous?.startsWith('blob:') === true && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(previous)
    this.controller.send({ type: 'media.source.register', mediaId, source })
  }

  /** Schedules a retry after the browser reports network access again. */
  private readonly retry = (): void => {
    const target = this.actor.getSnapshot().context.latestTarget
    if (target !== null) this.schedule(target.units)
  }
}

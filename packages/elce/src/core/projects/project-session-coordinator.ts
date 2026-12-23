import { ExclusiveSyncSession } from '@codplay/exclusive-sync'
import type { ConfirmedValue } from '@codplay/exclusive-sync'
import { createStableId } from '../document/stable-id'
import type { ElceProjectSummary } from '../persistence/project-api/project-api-types'
import type { DocumentStore } from '../persistence/indexed-db/document-store-types'
import type { UnitPatch } from '../units/unit-patch'
import type { ProjectApiClient } from '../persistence/project-api/project-api-client'
import { ElceProjectApiError } from '../persistence/project-api/project-http-transport'
import type { ProjectControllerPort } from '../controller/controller-types'
import { attachDocumentPersistence } from '../persistence/document-persistence'
import type { AttachedDocumentPersistence } from '../persistence/document-persistence'
import { ProjectEditorLock } from '../sync/project-editor-lock'
import { ProjectSyncCoordinator } from '../sync/project-sync-coordinator'
import type { ProjectSessionOperation, ProjectSessionPort, ProjectSessionResult, ProjectSessionStatus } from './project-session-types'
import type { ProjectSessionDocumentServices } from './project-document-services'
import { sameDocument } from './document-equality'
import { ProjectRevisionFollower } from './project-revision-follower'

const ACTIVE_PROJECT_SESSION_KEY = 'elce-active-project'
const EDIT_PAGE_SESSION_KEY = 'elce-edit-page-id'
const EDIT_ACCESS_RETRY_MS = 2000
type SessionResult<TDocument> = ProjectSessionResult<TDocument, ElceProjectSummary>

/** What a reader window confirms: the whole document, or the units the server published since its last confirmed revision. */
type ConfirmedProject<TDocument> =
  | Readonly<{ kind: 'document'; document: TDocument }>
  | Readonly<{ kind: 'units'; patch: UnitPatch }>

/** Returns the keys of the published patches that follow `from` without a gap, up to the last revision they reach. */
function contiguousUnitEvents(events: ReadonlyMap<number, readonly string[]>, from: number): Readonly<{ revision: number; keys: readonly string[] }> | null {
  let revision = from
  const keys = new Set<string>()
  while (events.has(revision + 1)) {
    revision += 1
    for (const key of events.get(revision)!) keys.add(key)
  }
  return revision === from ? null : { revision, keys: [...keys] }
}

interface PreparedProject<TDocument> {
  readonly project: ElceProjectSummary
  readonly document: TDocument
}

/** Tracks confirmation and recovery within one attached project access session. */
class ProjectAccessState<TDocument> {
  /** Last fully loaded document, available when grant recovery fails. */
  public confirmedCache: ConfirmedValue<TDocument> | null = null
  /** Latest confirmed revision, including reads of only changed units. */
  public confirmedRevision: number | null = null
  /** Whether the server grant must be recovered by installing the confirmed document. */
  public recoveredGrant = false
}

/** Coordinates the browser resources that follow the XState-owned active project. */
export class ProjectSessionCoordinator<TDocument, TSerialized, TSelection>
implements ProjectSessionPort<TDocument, ElceProjectSummary> {
  /** Local cache for the active project and independent copies. */
  private readonly store: DocumentStore<TDocument>
  /** Server transport for projects, revisions, and edit access. */
  private readonly api: ProjectApiClient<TDocument, TSerialized>
  /** Mod-specific document, media, and persistence operations. */
  private readonly documentServices: ProjectSessionDocumentServices<TDocument>
  /** Tab-local storage for the active route and editing identity. */
  private readonly session: Storage | null
  /** Stable ID stored for this editing tab. */
  private pageId: string
  /** Identifies this loaded page on the identity channel. */
  private readonly pageInstanceId: string
  /** Waits for the duplicate-tab identity exchange before acquiring access. */
  private readonly identityReady: Promise<void>
  /** Detects multiple live tabs with the same stored identity. */
  private readonly pageIdentityChannel: BroadcastChannel | null
  /** Single attached actor that owns the active document and selection. */
  private controller: ProjectControllerPort<TDocument, TSelection, ElceProjectSummary, ProjectSessionOperation> | null = null
  /** Publishes local writes for the active project. */
  private sync: ProjectSyncCoordinator<TDocument, TSerialized, TSelection> | null = null
  /** Current attachment of the cache writer to the project actor. */
  private persistence: AttachedDocumentPersistence<TDocument> | null = null
  /** Browser lock that mediates editing access for the current project. */
  private lock: ProjectEditorLock | null = null
  /** Project whose browser resources are installed. */
  private activeProjectId: string | null = null
  /** Coordinates the reader revision and the edit grant. */
  private exclusive: ExclusiveSyncSession<ConfirmedProject<TDocument>> | null = null
  /** Retries access when the current tab regains focus. */
  private accessRetryTimer: ReturnType<typeof setInterval> | null = null
  /** Releases the current project’s revision subscription. */
  private stopWatchingRevisions: (() => void) | null = null
  /** Local copies awaiting their first publication to the server. */
  private readonly independentCopies = new Set<string>()
  /** Applies the requested forced acquisition to the next grant call. */
  private forceNextAcquire = false

  /** Receives project ports and starts the browser identity exchange. */
  public constructor(
    store: DocumentStore<TDocument>,
    api: ProjectApiClient<TDocument, TSerialized>,
    documentServices: ProjectSessionDocumentServices<TDocument>,
    session: Storage | null = typeof sessionStorage === 'undefined' ? null : sessionStorage,
  ) {
    this.store = store
    this.api = api
    this.documentServices = documentServices
    this.session = session
    this.pageId = editPageId(session)
    this.pageInstanceId = crypto.randomUUID()
    this.pageIdentityChannel = typeof window === 'undefined' || typeof BroadcastChannel === 'undefined'
      ? null : new BroadcastChannel('elce-page-identities')
    this.pageIdentityChannel?.addEventListener('message', this.onPageIdentityMessage)
    this.identityReady = this.pageIdentityChannel === null ? Promise.resolve() : new Promise((resolve) => {
      this.pageIdentityChannel!.postMessage({ type: 'probe', pageId: this.pageId, senderId: this.pageInstanceId })
      setTimeout(resolve, 75)
    })
  }

  /** Reads the project previously selected in this browser tab. */
  public rememberedProjectId(): string | null {
    return this.session?.getItem(ACTIVE_PROJECT_SESSION_KEY) ?? null
  }

  /** Attaches the single application actor before any project event is sent. */
  public async attach(controller: ProjectControllerPort<TDocument, TSelection, ElceProjectSummary, ProjectSessionOperation>): Promise<void> {
    this.controller = controller
    this.sync = new ProjectSyncCoordinator(controller, this.store, this.api, this.documentServices)
    await this.sync.suspend()
  }

  /** Executes one project operation requested through the application actor. */
  public async perform(
    operation: ProjectSessionOperation,
    document: TDocument,
    activeProject: ElceProjectSummary | null,
    _editAccess: 'waiting' | 'active',
    hadEditAccess: boolean,
  ): Promise<ProjectSessionResult<TDocument, ElceProjectSummary>> {
    switch (operation.kind) {
      case 'bootstrap':
        return this.bootstrap(operation.rememberedProjectId, operation.requestedProjectId ?? null)
      case 'refresh':
        return this.projectList(activeProject, hadEditAccess)
      case 'create':
        return this.createProject(document, hadEditAccess, operation.name)
      case 'save-as':
        return this.saveAs(document, activeProject, operation.name)
      case 'save-local-as':
        return this.saveLocalAs(activeProject, operation.name)
      case 'open':
        return this.openProject(operation.projectId, document, activeProject, hadEditAccess)
      case 'release-for-route':
        return this.releaseForRoute(document, activeProject, hadEditAccess)
      case 'close':
        return this.closeProject(document, activeProject, hadEditAccess)
      case 'delete':
        return this.deleteProject(operation.projectId, document, activeProject, hadEditAccess)
    }
  }

  /** Starts access to the project after XState has installed its document. */
  public startLock(projectId: string): void {
    const controller = this.requireController()
    const access = new ProjectAccessState<TDocument>()
    /** The keys each published patch wrote, by the revision it produced, until a read confirms them. */
    const unitEvents = new Map<number, readonly string[]>()
    const exclusive = new ExclusiveSyncSession<ConfirmedProject<TDocument>>({
      acquire: async () => {
        await this.identityReady
        if (this.independentCopies.has(projectId)) await this.createIndependentRemoteCopy(projectId)
        const grant = await this.api.acquireEditAccess(projectId, this.pageId, this.forceNextAcquire)
        this.forceNextAcquire = false
        access.recoveredGrant = grant?.recovered ?? false
        return grant
      },
      release: async () => this.api.releaseEditAccess(projectId),
      stillHeld: async () => {
        const held = await this.api.stillHasEditAccess(projectId)
        if (!held) this.api.forgetEditAccess(projectId)
        return held
      },
      readConfirmed: async () => {
        const published = this.persistence === null && access.confirmedRevision !== null
          ? contiguousUnitEvents(unitEvents, access.confirmedRevision)
          : null
        if (published !== null) {
          const read = await this.api.readUnits(projectId, published.keys)
          if (read.revision === published.revision) return { revision: read.revision, value: { kind: 'units' as const, patch: read.patch } }
        }
        unitEvents.clear()
        const remote = await this.api.readProject(projectId).catch((error: unknown) => {
          if (error instanceof ElceProjectApiError && error.code === 'project_not_found') {
            throw new Error('Ce projet n’existe plus sur le serveur.')
          }
          throw error
        })
        access.confirmedCache = { value: remote.document, revision: remote.revision }
        access.confirmedRevision = remote.revision
        return { revision: remote.revision, value: { kind: 'document' as const, document: remote.document } }
      },
      publishPending: async () => {
        if (access.recoveredGrant) {
          await this.sync?.suspend()
          this.persistence?.detach()
          this.persistence = null
          const remote = await this.api.readProject(projectId)
          await this.store.saveDocument(remote.document)
          await this.store.saveSyncState({
            documentId: projectId,
            remoteRevision: remote.revision,
            uploadedMediaIds: this.documentServices.media(remote.document).map((media) => media.id),
            status: 'synced',
          })
          access.confirmedCache = { value: remote.document, revision: remote.revision }
          access.confirmedRevision = remote.revision
          await this.installConfirmedProject(projectId, access.confirmedCache)
          access.recoveredGrant = false
        }
        if (this.persistence === null) {
          const checkpoint = await this.store.loadSyncState(projectId)
          if (checkpoint.status === 'synced' && checkpoint.remoteRevision !== null) {
            const remote = await this.api.readProject(projectId)
            if (remote.revision !== checkpoint.remoteRevision) {
              await this.store.saveDocument(remote.document)
              await this.store.saveSyncState({
                documentId: projectId,
                remoteRevision: remote.revision,
                uploadedMediaIds: this.documentServices.media(remote.document).map((media) => media.id),
                status: 'synced',
              })
              await this.installConfirmedProject(projectId, { value: remote.document, revision: remote.revision })
              access.confirmedRevision = remote.revision
            }
          }
          this.persistence = await attachDocumentPersistence(controller, this.store, this.documentServices, {
            mediaSourceUrl: (documentId, mediaId) => this.api.mediaUrl(documentId, mediaId),
            onLocalSave: (units) => this.sync?.schedule(units),
          })
        }
        await waitForControllerQuiescence(controller)
        await this.persistence.flushLocalChanges()
        this.sync?.resume(controller.getSnapshot().context.units)
        await retryPublish(() => this.sync!.waitUntilCurrentDocumentSynced(() => this.persistence!.flushLocalChanges()))
        await this.refreshLocalCopyAvailability(projectId)
      },
      installConfirmed: async (confirmed) => {
        if (this.exclusive !== exclusive) return
        if (confirmed.value.kind === 'document') {
          await this.installConfirmedProject(projectId, { revision: confirmed.revision, value: confirmed.value.document })
          access.confirmedRevision = confirmed.revision
          return
        }
        for (const revision of unitEvents.keys()) if (revision <= confirmed.revision) unitEvents.delete(revision)
        this.applyConfirmedUnits(projectId, confirmed.value.patch, confirmed.revision)
        access.confirmedCache = null
        access.confirmedRevision = confirmed.revision
      },
      setEditable: (editable) => controller.send({ type: editable ? 'editor.access.activate' : 'editor.access.suspend' }),
    })
    this.exclusive = exclusive
    this.lock = new ProjectEditorLock(projectId, {
      onAccessWaiting: () => controller.send({ type: 'editor.access.suspend' }),
      onAccessPriorityRequest: async () => {
        if (this.activeProjectId !== projectId || this.independentCopies.has(projectId) || this.exclusive === null) return false
        await this.exclusive.refreshReader()
        const checkpoint = await this.store.loadSyncState(projectId)
        return checkpoint.status === 'synced' && checkpoint.remoteRevision !== null
      },
      onAccessGranted: async (force = false) => {
        this.forceNextAcquire = force
        try {
          return await this.exclusive?.requestEdit() ?? false
        } catch (error) {
          if (this.independentCopies.has(projectId) && isCopyRecoveryError(error)) {
            if (this.persistence === null) {
              this.persistence = await attachDocumentPersistence(controller, this.store, this.documentServices, {
                mediaSourceUrl: (documentId, mediaId) => this.api.mediaUrl(documentId, mediaId),
                onLocalSave: (units) => this.sync?.schedule(units),
              })
            }
            controller.send({ type: 'editor.access.activate' })
            controller.send({ type: 'project.sync.warning', message: copyRecoveryMessage(error) })
            return true
          }
          await this.sync?.suspend()
          this.persistence?.detach()
          this.persistence = null
          try {
            const remote = await this.api.readProject(projectId)
            access.confirmedCache = { value: remote.document, revision: remote.revision }
            access.confirmedRevision = remote.revision
          } catch { /* The last confirmed reader revision remains available offline. */ }
          if (access.confirmedCache !== null) await this.installConfirmedProject(projectId, access.confirmedCache)
          throw error
        }
      },
      onAccessSuspending: async () => {
        controller.send({ type: 'editor.access.suspend' })
        await this.exclusive?.yieldEdit()
        await this.sync?.suspend()
        this.persistence?.detach()
        this.persistence = null
      },
      onAccessBusy: () => this.sync?.hasPendingWork() ?? false,
      onAccessRenewal: async () => this.api.renewEditAccess(projectId),
      onAccessCheck: async () => this.api.stillHasEditAccess(projectId),
      onAccessLost: async () => {
        controller.send({ type: 'editor.access.suspend' })
        await this.persistence?.flushLocalChanges()
        this.persistence?.detach()
        this.persistence = null
        void this.sync?.suspend().catch((error: unknown) => {
          console.warn('La synchronisation Elcé n’a pas pu être suspendue après la perte du droit.', error)
        })
      },
      onAccessRecoveryRequired: (error) => {
        controller.send({ type: 'project.access.recovery', message: accessRecoveryMessage(error) })
      },
      onAccessError: (error) => {
        if (isExpectedAccessTransition(error)) return
        void this.refreshLocalCopyAvailability(projectId).catch(() => undefined)
        if (error instanceof TypeError
          && (document.visibilityState !== 'visible' || !document.hasFocus())) return
        controller.send({ type: 'project.access.error', message: errorMessage(error) })
        console.error('Le verrou d’édition Elcé n’a pas pu être transféré.', error)
      },
    })
    this.lock.start()
    void this.refreshLocalCopyAvailability(projectId).catch(() => undefined)
    if (this.independentCopies.has(projectId)) controller.send({ type: 'project.reader.ready' })
    if (typeof window !== 'undefined') window.addEventListener('focus', this.onReaderFocus)
    if (typeof window !== 'undefined') window.addEventListener('online', this.onCopyOnline)
    this.accessRetryTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      if (this.independentCopies.has(projectId)) return
      if (this.exclusive?.hasGrant()) return
      if (typeof document !== 'undefined' && document.hasFocus()) this.lock?.retry()
    }, EDIT_ACCESS_RETRY_MS)
    if (this.independentCopies.has(projectId)) return

    const revisions = new ProjectRevisionFollower(
      () => exclusive.hasGrant(),
      () => access.confirmedCache?.revision ?? null,
      () => exclusive.refreshReader(),
    )
    const close = this.api.watchProjectRevisions(
      projectId,
      (revision) => { void revisions.read(revision) },
      (revision, keys) => {
        unitEvents.set(revision, keys)
        void revisions.read(revision)
      },
    )
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', revisions.onVisibilityChange)
    this.stopWatchingRevisions = () => {
      revisions.stop()
      close?.()
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', revisions.onVisibilityChange)
    }
    if (close === null) void revisions.read(null)
  }

  /** Loads a newer confirmed server revision after this editor regains focus. */
  public async refreshFromServerOnFocus(): Promise<void> {
    await this.exclusive?.refreshReader()
  }

  /** Rechecks the visible confirmed revision and requests editing again. */
  public retryAccess(): void {
    void this.exclusive?.refreshReader().catch((error: unknown) => {
      this.controller?.send({ type: 'project.access.error', message: errorMessage(error) })
    })
    this.lock?.retry()
  }

  /** Uses the temporary emergency path to replace a blocked project grant. */
  public forceAccess(): void {
    void this.lock?.forceAccess()
  }

  /** Releases browser resources when the tab closes. */
  public async dispose(): Promise<void> {
    this.pageIdentityChannel?.removeEventListener('message', this.onPageIdentityMessage)
    this.pageIdentityChannel?.close()
    this.stopReaderRefresh()
    await this.lock?.stop()
    this.lock = null
    this.exclusive = null
    this.persistence?.detach()
    this.persistence = null
    this.sync?.destroy()
    this.sync = null
    this.controller = null
  }

  /** Loads the server list and restores only this tab's remembered project. */
  private async bootstrap(
    rememberedProjectId: string | null,
    requestedProjectId: string | null,
  ): Promise<SessionResult<TDocument>> {
    const selectedProjectId = requestedProjectId ?? rememberedProjectId
    let unsupportedRememberedCacheError: unknown = null
    if (selectedProjectId !== null) {
      try {
        const cached = await this.store.loadDocument(selectedProjectId)
        const checkpoint = await this.store.loadSyncState(selectedProjectId)
        if (requestedProjectId === null && cached !== null && checkpoint.independentCopyOf !== undefined && checkpoint.status !== 'synced') {
          this.independentCopies.add(selectedProjectId)
          this.activeProjectId = selectedProjectId
          const project = {
            id: this.documentServices.id(cached),
            name: this.documentServices.name(cached),
            revision: checkpoint.remoteRevision ?? 0,
          }
          return result<TDocument>([project], project, cached, 'opening', 'waiting')
        }
      } catch (error) {
        if (!this.documentServices.isUnsupportedFormatError(error)) {
          const projects = await this.api.listProjects()
          return result<TDocument>(projects, null, null, 'list', 'waiting', errorMessage(error))
        }
        unsupportedRememberedCacheError = error
      }
    }
    const projects = await this.api.listProjects()
    const remembered = selectedProjectId === null ? null : projects.find((entry) => entry.id === selectedProjectId) ?? null
    if (requestedProjectId !== null && remembered === null) {
      return result<TDocument>(projects, null, null, 'list', 'waiting', 'Le document demandé est introuvable dans ce mod.')
    }
    if (unsupportedRememberedCacheError !== null && remembered === null) {
      return result<TDocument>(projects, null, null, 'list', 'waiting', errorMessage(unsupportedRememberedCacheError))
    }
    const initialPocProject = projects.find((entry) => entry.id === 'elce-document') ?? null
    const target = remembered ?? initialPocProject
    if (target === null) return result<TDocument>(projects, null, null, 'list', 'waiting')
    let prepared: PreparedProject<TDocument>
    try {
      prepared = await this.prepareProject(target)
    } catch (error) {
      return result<TDocument>(projects, null, null, 'list', 'waiting', errorMessage(error))
    }
    this.rememberProject(prepared.project.id)
    this.activeProjectId = prepared.project.id
    return result<TDocument>(
      projects.map((entry) => entry.id === prepared.project.id ? prepared.project : entry),
      prepared.project,
      prepared.document,
      'opening',
      'waiting',
    )
  }

  /** Refreshes the server list without changing the active document or lock. */
  private async projectList(activeProject: ElceProjectSummary | null, hadEditAccess: boolean): Promise<SessionResult<TDocument>> {
    const projects = await this.api.listProjects()
    const active = activeProject === null ? null : projects.find((entry) => entry.id === activeProject.id) ?? activeProject
    return result<TDocument>(projects, active, null, active === null ? 'list' : 'active', hadEditAccess ? 'active' : 'waiting')
  }

  /** Creates a fresh server project and switches only after the current one is saved. */
  private async createProject(document: TDocument, hadEditAccess: boolean, name: string): Promise<SessionResult<TDocument>> {
    await this.ensureCurrentProjectSynced(document, hadEditAccess)
    const projects = await this.api.listProjects()
    const newDocument = this.documentServices.createProjectDocument(projects, name)
    const revision = await this.api.createProject(newDocument)
    await this.store.saveDocument(newDocument)
    await this.store.saveSyncState({
      documentId: this.documentServices.id(newDocument),
      remoteRevision: revision,
      uploadedMediaIds: [],
      status: 'synced',
    })
    await this.releaseCurrentProject(false)
    const project = { id: this.documentServices.id(newDocument), name: this.documentServices.name(newDocument), revision }
    const nextProjects = [...projects.filter((entry) => entry.id !== project.id), project]
    this.rememberProject(project.id)
    this.activeProjectId = project.id
    return result<TDocument>(nextProjects, project, newDocument, 'opening', 'waiting')
  }

  /** Creates an independent local copy and lets its own session publish it. */
  private async saveAs(
    document: TDocument,
    source: ElceProjectSummary | null,
    name: string,
    abandonSource = false,
  ): Promise<SessionResult<TDocument>> {
    if (source === null || name.trim().length === 0) throw new Error('Un projet source et un nom sont nécessaires pour enregistrer une copie.')
    if (this.documentServices.id(document) !== source.id) throw new Error('Le document affiché ne correspond pas au projet source.')
    const copy = this.documentServices.withProjectIdentity(document, createStableId('elce-document'), name.trim())
    await this.store.saveDocument(copy)
    await this.store.saveSyncState({
      documentId: this.documentServices.id(copy),
      remoteRevision: null,
      uploadedMediaIds: [],
      status: 'pending',
      independentCopyOf: source.id,
      mediaSourceProjectIds: Object.fromEntries(this.documentServices.media(copy).map((media) => [media.id, source.id])),
    })
    const copyId = this.documentServices.id(copy)
    this.independentCopies.add(copyId)
    if (abandonSource) {
      await this.sync?.suspend()
      await this.exclusive?.releaseAfterIndependentCopy()
    }
    await this.releaseCurrentProject(false)
    const project = { id: copyId, name: this.documentServices.name(copy), revision: 0 }
    this.rememberProject(copyId)
    this.activeProjectId = copyId
    const projects = this.requireController().getSnapshot().context.projects
    return result<TDocument>([...projects, project], project, copy, 'opening', 'waiting')
  }

  /** Preserves a pending local cache before deliberately releasing its source right. */
  private async saveLocalAs(source: ElceProjectSummary | null, name: string): Promise<SessionResult<TDocument>> {
    if (source === null) throw new Error('Aucun projet actif ne possède de copie locale à conserver.')
    const checkpoint = await this.store.loadSyncState(source.id)
    const local = await this.store.loadDocument(source.id)
    if (local === null || checkpoint.status === 'synced') throw new Error('Aucune modification locale en attente à enregistrer sous un nouveau nom.')
    return this.saveAs(local, source, name, true)
  }

  /** Prepares the target before releasing the current project, then changes lock. */
  private async openProject(
    projectId: string,
    document: TDocument,
    activeProject: ElceProjectSummary | null,
    hadEditAccess: boolean,
  ): Promise<SessionResult<TDocument>> {
    const projects = await this.api.listProjects()
    const summary = projects.find((entry) => entry.id === projectId)
    if (summary === undefined) throw new Error('Ce projet n’existe plus sur le serveur.')
    if (this.activeProjectId === projectId && activeProject?.id === projectId) {
      return result<TDocument>(projects, summary, null, 'active', hadEditAccess ? 'active' : 'waiting')
    }

    const prepared = await this.prepareProject(summary)
    await this.ensureCurrentProjectSynced(document, hadEditAccess)
    await this.releaseCurrentProject(false)
    this.rememberProject(projectId)
    this.activeProjectId = projectId
    return result<TDocument>(projects, prepared.project, prepared.document, 'opening', 'waiting')
  }

  /** Saves the active project before returning to the server project list. */
  private async closeProject(
    document: TDocument,
    activeProject: ElceProjectSummary | null,
    hadEditAccess: boolean,
  ): Promise<SessionResult<TDocument>> {
    if (activeProject === null || this.activeProjectId === null) {
      return this.projectList(null, false)
    }
    await this.ensureCurrentProjectSynced(document, hadEditAccess)
    const projects = await this.api.listProjects()
    await this.releaseCurrentProject(true)
    return result<TDocument>(projects, null, null, 'list', 'waiting')
  }

  /** Synchronizes and releases the active project while preserving its local copy for route changes. */
  private async releaseForRoute(
    document: TDocument,
    activeProject: ElceProjectSummary | null,
    hadEditAccess: boolean,
  ): Promise<SessionResult<TDocument>> {
    if (activeProject === null || this.activeProjectId === null) {
      return this.projectList(null, false)
    }
    await this.ensureCurrentProjectSynced(document, hadEditAccess)
    const projects = await this.api.listProjects()
    await this.releaseCurrentProject(false)
    return result<TDocument>(projects, null, null, 'list', 'waiting')
  }

  /** Deletes on the server first and removes only the selected local cache. */
  private async deleteProject(
    projectId: string,
    document: TDocument,
    activeProject: ElceProjectSummary | null,
    hadEditAccess: boolean,
  ): Promise<SessionResult<TDocument>> {
    const deletingActive = activeProject?.id === projectId
    if (deletingActive) await this.ensureCurrentProjectSynced(document, hadEditAccess)
    await this.identityReady
    const temporaryGrant = deletingActive ? null : await this.api.acquireEditAccess(projectId, this.pageId)
    if (!deletingActive && temporaryGrant === null) throw new Error('Ce projet est en cours d’édition dans une autre page.')
    let deletedOnServer = false
    try {
      await this.api.deleteProject(projectId)
      deletedOnServer = true
    } finally {
      if (temporaryGrant !== null) {
        if (deletedOnServer) this.api.forgetEditAccess(projectId)
        else await this.api.releaseEditAccess(projectId)
      }
    }
    if (deletingActive) await this.releaseCurrentProject(true)
    else {
      await this.store.deleteDocument(projectId)
      if (this.rememberedProjectId() === projectId) this.forgetProject()
    }
    const projects = (await this.api.listProjects()).filter((entry) => entry.id !== projectId)
    if (deletingActive) return result<TDocument>(projects, null, null, 'list', 'waiting')
    return result<TDocument>(projects, activeProject, null, activeProject === null ? 'list' : 'active', hadEditAccess ? 'active' : 'waiting')
  }

  /** Loads the confirmed revision while preserving any unpublished local copy. */
  private async prepareProject(summary: ElceProjectSummary): Promise<PreparedProject<TDocument>> {
    let cached: TDocument | null
    try {
      cached = await this.store.loadDocument(summary.id)
    } catch (error) {
      if (!this.documentServices.isUnsupportedFormatError(error)) throw error

      const remote = await this.api.readProject(summary.id)
      await this.store.deleteDocument(summary.id)
      await this.store.saveDocument(remote.document)
      await this.store.saveSyncState({
        documentId: this.documentServices.id(remote.document),
        remoteRevision: remote.revision,
        uploadedMediaIds: this.documentServices.media(remote.document).map((media) => media.id),
        status: 'synced',
      })
      return {
        project: { ...summary, name: this.documentServices.name(remote.document), revision: remote.revision },
        document: remote.document,
      }
    }

    const checkpoint = await this.store.loadSyncState(summary.id)
    if (cached !== null && checkpoint.independentCopyOf !== undefined) {
      this.independentCopies.add(summary.id)
      return { project: { ...summary, name: this.documentServices.name(cached) }, document: cached }
    }
    if (cached !== null && checkpoint.status === 'synced' && checkpoint.remoteRevision === summary.revision) {
      return { project: { ...summary, name: this.documentServices.name(cached) }, document: cached }
    }

    const remote = await this.api.readProject(summary.id)
    if (cached !== null && checkpoint.status === 'synced' && checkpoint.remoteRevision === remote.revision) {
      return { project: { ...summary, name: this.documentServices.name(cached), revision: remote.revision }, document: cached }
    }
    if (cached === null || checkpoint.status === 'synced') {
      await this.store.saveDocument(remote.document)
      await this.store.saveSyncState({
        documentId: this.documentServices.id(remote.document),
        remoteRevision: remote.revision,
        uploadedMediaIds: this.documentServices.media(remote.document).map((media) => media.id),
        status: 'synced',
      })
    }
    return {
      project: { ...summary, name: this.documentServices.name(remote.document), revision: remote.revision },
      document: remote.document,
    }
  }

  /** Waits for network acknowledgement while keeping the current lock intact. */
  private async ensureCurrentProjectSynced(document: TDocument, shouldWait: boolean): Promise<void> {
    if (this.activeProjectId === null) return
    if (shouldWait) {
      const sync = this.sync
      if (sync === null) {
        await this.persistence?.flushLocalChanges()
        return
      }
      await sync.waitUntilCurrentDocumentSynced(async () => {
        await this.persistence?.flushLocalChanges()
      })
      return
    }
    const checkpoint = await this.store.loadSyncState(this.documentServices.id(document))
    if (checkpoint.status !== 'synced' || checkpoint.remoteRevision === null) {
      throw new Error('Le projet courant doit reprendre son accès avant de pouvoir être changé.')
    }
  }

  /** Suspends and detaches the current project's browser resources. */
  private async releaseCurrentProject(deleteCache: boolean): Promise<void> {
    const projectId = this.activeProjectId
    if (projectId === null) return
    this.stopReaderRefresh()
    await this.lock?.stop()
    this.lock = null
    this.exclusive = null
    await this.sync?.suspend()
    this.persistence?.detach()
    this.persistence = null
    if (deleteCache) await this.store.deleteDocument(projectId)
    this.activeProjectId = null
    this.forgetProject()
  }

  /** Requires the actor that owns the application's XState state. */
  private requireController(): ProjectControllerPort<TDocument, TSelection, ElceProjectSummary, ProjectSessionOperation> {
    if (this.controller === null) throw new Error('Le contrôleur Elcé n’est pas raccordé au gestionnaire de projets.')
    return this.controller
  }

  /** Stores the active project for this tab without sharing it with other tabs. */
  private rememberProject(projectId: string): void {
    this.session?.setItem(ACTIVE_PROJECT_SESSION_KEY, projectId)
  }

  /** Clears this tab's project selection after an explicit close or deletion. */
  private forgetProject(): void {
    this.session?.removeItem(ACTIVE_PROJECT_SESSION_KEY)
  }

  /** Installs a confirmed revision through the existing actor without publishing it. */
  private async installConfirmedProject(projectId: string, confirmed: ConfirmedValue<TDocument>): Promise<void> {
    const controller = this.requireController()
    if (this.activeProjectId !== projectId) return
    const current = controller.getSnapshot().context.units.view()
    const same = sameDocument(this.documentServices, current, confirmed.value)
    if (!same) {
      if (this.persistence !== null) {
        await this.store.saveDocument(confirmed.value)
        await this.persistence.installServerDocument(
          confirmed.value,
          this.documentServices.media(confirmed.value).map((media) => media.id),
        )
      } else {
        controller.send({ type: 'document.replace', document: confirmed.value })
      }
    }
    if (this.persistence === null) {
      for (const media of this.documentServices.media(confirmed.value)) {
        controller.send({ type: 'media.source.register', mediaId: media.id, source: this.api.mediaUrl(projectId, media.id) })
      }
    }
    this.announceConfirmed(projectId, confirmed.value, confirmed.revision)
  }

  /** Applies the units a patch published to the reader's store, and returns the document they make. */
  private applyConfirmedUnits(projectId: string, patch: UnitPatch, revision: number): void {
    const controller = this.requireController()
    if (this.activeProjectId !== projectId) return
    controller.send({ type: 'document.units.apply', projectId, patch })
    const { units } = controller.getSnapshot().context
    const created = units.createdMediaIds({ changes: patch.units.map((unit) => ({ key: unit.key, before: undefined, after: unit.value })) })
    for (const mediaId of created) controller.send({ type: 'media.source.register', mediaId, source: this.api.mediaUrl(projectId, mediaId) })
    this.announceConfirmedName(projectId, this.documentServices.nameFromUnits(units.units), revision)
  }

  /** Tells the controller which revision the reader now shows. */
  private announceConfirmed(projectId: string, document: TDocument, revision: number): void {
    this.announceConfirmedName(projectId, this.documentServices.name(document), revision)
  }

  /** Tells the controller which revision the unit store now shows. */
  private announceConfirmedName(projectId: string, name: string, revision: number): void {
    const controller = this.requireController()
    controller.send({ type: 'project.summary.refresh', project: { id: projectId, name, revision } })
    controller.send({ type: 'project.reader.ready' })
    controller.send({ type: 'document.sync.status', status: 'synced' })
  }

  /** Projects whether an unpublished local cache can be saved under a new project identity. */
  private async refreshLocalCopyAvailability(projectId: string): Promise<void> {
    if (this.activeProjectId !== projectId) return
    const [local, checkpoint] = await Promise.all([
      this.store.loadDocument(projectId),
      this.store.loadSyncState(projectId),
    ])
    this.controller?.send({
      type: 'project.local-copy.availability', projectId,
      available: local !== null && checkpoint.status !== 'synced',
    })
  }

  /** Stops the reader subscription and retries when its project closes. */
  private stopReaderRefresh(): void {
    if (this.accessRetryTimer !== null) clearInterval(this.accessRetryTimer)
    this.accessRetryTimer = null
    this.stopWatchingRevisions?.()
    this.stopWatchingRevisions = null
    if (typeof window !== 'undefined') window.removeEventListener('focus', this.onReaderFocus)
    if (typeof window !== 'undefined') window.removeEventListener('online', this.onCopyOnline)
  }

  /** Refreshes the confirmed reader immediately when the page regains focus. */
  private readonly onReaderFocus = (): void => {
    if (this.activeProjectId !== null && this.independentCopies.has(this.activeProjectId)) return
    void this.exclusive?.refreshReader().catch((error: unknown) => {
      console.warn('La lecture du projet Elcé a échoué.', error)
    })
  }

  /** Retries publishing a local rescue copy through its normal exclusive session. */
  private readonly onCopyOnline = (): void => {
    const projectId = this.activeProjectId
    const controller = this.controller
    if (projectId === null || controller === null || !this.independentCopies.has(projectId)
      || controller.getSnapshot().context.editAccess !== 'active') return
    controller.send({ type: 'editor.access.suspend' })
    void this.exclusive?.requestEdit().catch((error: unknown) => {
      if (isCopyRecoveryError(error)) {
        controller.send({ type: 'editor.access.activate' })
        controller.send({ type: 'project.sync.warning', message: copyRecoveryMessage(error) })
      }
      else controller.send({ type: 'project.access.error', message: errorMessage(error) })
    })
  }

  /** Rejects a session-storage identity copied into a second living tab. */
  private readonly onPageIdentityMessage = (event: MessageEvent<unknown>): void => {
    const message = event.data
    if (typeof message !== 'object' || message === null) return
    const value = message as Record<string, unknown>
    if (value.type === 'probe' && value.pageId === this.pageId && value.senderId !== this.pageInstanceId) {
      this.pageIdentityChannel?.postMessage({ type: 'occupied', pageId: this.pageId, recipientId: value.senderId })
    }
    if (value.type === 'occupied' && value.pageId === this.pageId && value.recipientId === this.pageInstanceId) {
      this.pageId = crypto.randomUUID()
      this.session?.setItem(EDIT_PAGE_SESSION_KEY, this.pageId)
    }
  }

  /** Creates a new remote identity before attempting its independent edit grant. */
  private async createIndependentRemoteCopy(projectId: string): Promise<void> {
    const checkpoint = await this.store.loadSyncState(projectId)
    if (checkpoint.remoteRevision !== null) return
    const copy = await this.store.loadDocument(projectId)
    if (copy === null) throw new Error('La copie locale à enregistrer est introuvable.')
    let revision: number
    try {
      revision = await this.api.createProject(copy)
    } catch (error) {
      if (!(error instanceof ElceProjectApiError) || error.code !== 'project_already_exists') throw error
      const remote = await this.api.readProject(projectId)
      if (!sameDocument(this.documentServices, remote.document, copy)) {
        throw new Error('La copie distante ne correspond pas à la copie locale.')
      }
      revision = remote.revision
    }
    await this.store.saveSyncState({ ...checkpoint, remoteRevision: revision, status: 'pending' })
  }
}

/** Limits local copy editing to recoverable network or missing-source-media failures. */
function isCopyRecoveryError(error: unknown): boolean {
  return error instanceof TypeError
    || error instanceof ElceProjectApiError && error.code === 'source_media_unavailable'
    || error instanceof Error && /network|fetch|média local/.test(error.message.toLowerCase())
}

/** Explains why a rescue copy remains local while preserving its editability. */
function copyRecoveryMessage(error: unknown): string {
  if (error instanceof ElceProjectApiError && error.code === 'source_media_unavailable') {
    return `Le média ${error.mediaId ?? ''} est introuvable dans le projet source. Remplacez-le dans cette copie pour terminer la synchronisation.`
  }
  if (error instanceof TypeError) return 'La synchronisation de cette copie a échoué. Son état local est conservé.'
  return errorMessage(error)
}

/** Reuses the page identity only for a recognized reload of this tab. */
function editPageId(session: Storage | null): string {
  const navigation = typeof performance === 'undefined' ? null : performance.getEntriesByType('navigation')[0]
  const reload = navigation != null && 'type' in navigation && navigation.type === 'reload'
  const previous = reload ? session?.getItem(EDIT_PAGE_SESSION_KEY) : null
  const id = previous ?? crypto.randomUUID()
  session?.setItem(EDIT_PAGE_SESSION_KEY, id)
  return id
}

/** Identifies a local cache format error that can be recovered from the server. */
/** Retries transient publication failures without repeating a confirmed conflict. */
async function retryPublish(publish: () => Promise<void>): Promise<void> {
  let lastError: unknown
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await publish()
      return
    } catch (error) {
      if (error instanceof ElceProjectApiError
        && ['revision_mismatch', 'edit_access_lost', 'source_media_unavailable', 'invalid_request'].includes(error.code)) throw error
      if (error instanceof Error && /conflit/.test(error.message)) throw error
      lastError = error
      if (attempt < 2) await new Promise<void>((resolve) => setTimeout(resolve, 150 * (attempt + 1)))
    }
  }
  throw lastError
}

/** Builds the actor result for a completed project operation. */
function result<TDocument>(
  projects: readonly ElceProjectSummary[],
  activeProject: ElceProjectSummary | null,
  document: TDocument | null,
  status: ProjectSessionStatus,
  editAccess: 'waiting' | 'active',
  projectError: string | null = null,
): ProjectSessionResult<TDocument, ElceProjectSummary> {
  return { projects, activeProject, document, status, editAccess, projectError }
}

/** Waits for imports and local writes to settle before a lock handoff. */
function waitForControllerQuiescence<TDocument, TSelection, TProject>(
  controller: ProjectControllerPort<TDocument, TSelection, TProject, ProjectSessionOperation>,
): Promise<void> {
  const isQuiescent = () => controller.getSnapshot().context.editAccess === 'waiting'
    && controller.getSnapshot().context.documentChanges.length === 0
  if (isQuiescent()) return Promise.resolve()

  return new Promise((resolve) => {
    const subscription = controller.subscribe(() => {
      if (!isQuiescent()) return
      subscription.unsubscribe()
      resolve()
    })
  })
}

/** Converts browser and network failures to a short user-facing message. */
function errorMessage(error: unknown): string {
  if (error instanceof ElceProjectApiError) {
    switch (error.code) {
      case 'revision_mismatch':
        return 'Une version plus récente existe sur le serveur. Fermez l’autre édition avant de réessayer.'
      case 'edit_access_lost':
        return 'Cette page a perdu son droit d’édition. Réessayez l’accès.'
      case 'edit_access_occupied':
        return 'Une autre page édite ce projet. Fermez cette édition, puis réessayez l’accès.'
    }
  }
  if (error instanceof TypeError) {
    return 'La communication avec le serveur a échoué. Réessayez l’accès.'
  }
  return error instanceof Error ? error.message : String(error)
}

/** Recognizes ordinary access changes that should not be presented as errors. */
function isExpectedAccessTransition(error: unknown): boolean {
  if (error instanceof ElceProjectApiError) {
    return error.code === 'edit_access_lost' || error.code === 'edit_access_occupied'
  }
  return error instanceof Error && (error.message === 'edit_access_lost' || error.message === 'edit_access_occupied')
}

/** Replaces internal access codes with a recovery message after repeated requests. */
function accessRecoveryMessage(error: unknown): string {
  if (error instanceof Error && error.message === 'edit_access_wait_timeout') {
    return 'L’accès attend toujours la libération du verrou d’un autre onglet.'
  }
  if (isExpectedAccessTransition(error)) {
    return 'L’accès n’a pas pu être repris après plusieurs tentatives.'
  }
  return errorMessage(error)
}

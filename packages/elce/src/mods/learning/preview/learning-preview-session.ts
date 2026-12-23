import { BDC_TYPE } from '../learning-definition'
import type { PageId } from '../../../core/document/content-document-types'
import type { PageSceneCache } from '../../../core/reading/page-scene-cache'
import { loadPreviewMediaSources, loadServerPreviewMediaSources } from '../../../core/preview/preview-media-sources'
import { PreviewSession } from '../../../core/preview/preview-session'
import type { PreviewChangeOutcome, PreviewFollowedChange, PreviewSnapshotMessage } from '../../../core/preview/preview-session-machine'
import { createLearningDocumentStore } from '../persistence/learning-document-store'
import type { LearningDocumentStore } from '../persistence/learning-document-store'
import { LearningProjectApiClient } from '../persistence/learning-project-api-client'
import { ElceProjectApiError, LearningTestStateApiClient } from '../persistence/learning-test-state-api-client'
import { ProjectHttpTransport } from '../../../core/persistence/project-api/project-http-transport'
import type { LearningDocument } from '../document/learning-document'
import type { ProjectTestState } from '../reading/learning-test-state-types'
import type { EvaluationResultBranch } from '../evaluation/learning-evaluation-config'
import type { PreviewAccessMode } from '../reading/learning-scenario-types'
import { learningTestStateService } from '../reading/learning-test-state-service'
import { LearningTestStateSession } from './learning-test-state-session'
import { learningPreviewService } from './learning-preview-service'
import type { LearningPlayer } from '../reading/learning-player'
import { PreviewUnitFollower } from '../../../core/preview/preview-unit-follower'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { CATALOG_UNIT_KEY, LEARNING_UNIT_KIND } from '../units/learning-unit-types'
import type { LearningCatalogUnit } from '../units/learning-unit-types'
import type { LearningBdc } from '../document/learning-document-types'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'

export interface LearningPreviewSnapshot {
  readonly documentModel: LearningDocument
  readonly selectedPageId: PageId | null
  readonly mediaSources: Readonly<Record<string, string>>
  readonly testState: ProjectTestState
  readonly adminStylesheet?: string
}

export interface LearningPreviewSessionView {
  readonly snapshot: Pick<LearningPreviewSnapshot, 'selectedPageId' | 'testState'> | null
  readonly isCatalogPage: boolean
  readonly hasEvaluationResultBdc: boolean
  readonly error: string | null
  readonly pending: boolean
  readonly automaticSync: boolean
  readonly testStateNotice: string | null
  readonly testControlsOpen: boolean
  readonly isNetworkPreview: boolean
  readonly previewAccessMode: PreviewAccessMode
  readonly previewEvaluationResultBranch: EvaluationResultBranch | null
}

export interface LearningPreviewSessionOptions {
  readonly sessionId: string | null
  readonly projectId: string | null
  readonly startPageId: PageId | null
  readonly stage: () => HTMLElement | null
  readonly store?: LearningDocumentStore
  readonly projectApi?: LearningProjectApiClient
  readonly testStateApi?: LearningTestStateApiClient
}

/**
 * Owns one Learning preview's source snapshot, consultation state, and player lifecycle. The exchange
 * with the editor (handshake, requests, following, unit patches) belongs to the common `PreviewSession`.
 */
export class LearningPreviewSession {
  /** Identifies the protocol session with the editor; null for a network preview. */
  private readonly sessionId: string | null
  /** Identifies the server project of a network preview; null for an editor session. */
  private readonly projectId: string | null
  /** Page the preview starts on. */
  private readonly startPageId: PageId | null
  /** Gives the element the player is mounted in. */
  private readonly stage: () => HTMLElement | null
  /** Local document store, for the media of unsynchronized documents. */
  private readonly store: LearningDocumentStore
  /** Server client for projects, media URLs and themes. */
  private readonly projectApi: LearningProjectApiClient
  /** Server client for the author test state. */
  private readonly testStateApi: LearningTestStateApiClient
  /** Page scenes kept between rebuilds, keyed by page. */
  private readonly sceneCache: PageSceneCache = new Map()
  /** Media source URLs resolved so far, to release Blob URLs on exit. */
  private readonly sourceUrls = new Map<string, string>()
  /** Presentation surfaces notified of each change. */
  private readonly listeners = new Set<() => void>()
  /** The document and consultation state currently shown. */
  private snapshot: LearningPreviewSnapshot | null = null
  /** Pages placed in the author-only catalog. */
  private catalogPageIds: ReadonlySet<string> = new Set()
  /** Result BDCs enabling the author control in the installed document. */
  private evaluationResultIds = new Set<string>()
  /** The running player, or null when none is shown. */
  private composition: LearningPlayer | null = null
  /** The exchange with the editor window: handshake, requests, following and unit patches. */
  private readonly protocol: PreviewSession
  /** Notice about the author test state. */
  private testStateNotice: string | null = null
  /** True while the test controls are open. */
  private testControlsOpen = false
  /** Visitor rules or direct access for author review. */
  private previewAccessMode: PreviewAccessMode = 'visitor'
  /** Page reached when switching from author review to visitor reading. */
  private visitorResumePageId: PageId | undefined
  /** Result branch previewed in author mode, or null for automatic. */
  private previewEvaluationResultBranch: EvaluationResultBranch | null = null
  /** Server revision of the test state; null when it cannot be persisted. */
  private testStateRevision: number | null = null
  /** True once `start` ran. */
  private started = false
  /** True once `destroy` ran. */
  private destroyed = false
  /** Stops the theme stylesheet watch of a network preview. */
  private stopWatchingStylesheet: (() => void) | null = null
  /** Applies the editor's unit patches to the shown document and player. */
  private readonly unitFollower = new PreviewUnitFollower<LearningDocument>()

  /** Receives the Learning adapters and the host stage for this preview window. */
  public constructor(options: LearningPreviewSessionOptions) {
    this.sessionId = options.sessionId
    this.projectId = options.projectId
    this.startPageId = options.startPageId
    this.stage = options.stage
    this.store = options.store ?? createLearningDocumentStore()
    const transport = options.projectApi?.transport ?? new ProjectHttpTransport()
    this.projectApi = options.projectApi ?? new LearningProjectApiClient(transport)
    this.testStateApi = options.testStateApi ?? new LearningTestStateApiClient(transport)
    this.protocol = new PreviewSession({
      sessionId: this.sessionId,
      projectId: this.projectId,
      messages: {
        editorClosed: 'La fenêtre de l’éditeur est fermée. Rouvre la lecture depuis l’éditeur.',
        noDocument: 'L’éditeur n’a pas transmis le document. Rouvre la prévisualisation depuis l’éditeur.',
      },
      adapter: {
        loadServerProject: (projectId) => this.loadServerProject(projectId),
        presentSnapshot: (message, automatic, following) => this.presentEditorSnapshot(message, automatic, following),
        hasSnapshot: () => this.snapshot !== null,
        applyChange: (message) => this.applyChange(message),
      },
      onChange: () => this.notify(),
      onThemeStylesheet: (cssText) => this.updateAdminStylesheet(cssText),
    })
  }

  /** Returns the current view without exposing mutable session internals. */
  public getView(): LearningPreviewSessionView {
    const { error, pending, automaticSync } = this.protocol.getView()
    return {
      snapshot: this.snapshot,
      isCatalogPage: this.snapshot?.selectedPageId != null && this.catalogPageIds.has(this.snapshot.selectedPageId),
      hasEvaluationResultBdc: this.evaluationResultIds.size > 0,
      error,
      pending,
      automaticSync,
      testStateNotice: this.testStateNotice,
      testControlsOpen: this.testControlsOpen,
      isNetworkPreview: this.projectId !== null,
      previewAccessMode: this.previewAccessMode,
      previewEvaluationResultBranch: this.previewEvaluationResultBranch,
    }
  }

  /** Subscribes a presentation surface to changes and returns its cleanup. */
  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Starts network loading or connects this session to its opener exactly once. */
  public start(): void {
    if (this.started || this.destroyed) return
    this.started = true
    document.title = 'Elcé — lecture'
    if (this.projectId !== null) {
      this.stopWatchingStylesheet = this.projectApi.watchProjectStylesheet(
        this.projectId,
        (cssText) => this.updateAdminStylesheet(cssText),
      )
    }
    this.protocol.start()
  }

  /** Re-enables editor following and synchronizes its current document and page. */
  public returnToEditedPage(): void {
    this.protocol.returnToEditedPage()
  }

  /** Stops following editor changes or resumes through the current snapshot request. */
  public toggleAutomaticSync(): void {
    this.protocol.toggleAutomaticSync()
  }

  /** Renders a received snapshot through the existing Learning player circuit. */
  public async presentSnapshot(
    nextSnapshot: LearningPreviewSnapshot,
    selectedPageId: PageId | null = nextSnapshot.selectedPageId,
  ): Promise<void> {
    if (this.destroyed) return
    const snapshot = { ...nextSnapshot, selectedPageId }
    this.snapshot = snapshot
    this.updateDocumentControls(snapshot.documentModel)
    this.testStateNotice = learningPreviewService.isPageExcludedByProfile(
      snapshot.documentModel,
      selectedPageId,
      snapshot.testState,
    ) ? 'La page sélectionnée est exclue par le profil du test auteur.' : null
    this.protocol.setError(null)

    this.composition?.destroy()
    this.composition = null
    const stage = this.stage()
    if (stage === null) {
      this.protocol.setError('La scène de lecture n’est pas disponible.')
      return
    }

    this.composition = learningPreviewService.createPlayer(stage, {
      documentModel: snapshot.documentModel,
      selectedPageId,
      mediaSources: snapshot.mediaSources,
      adminStylesheet: snapshot.adminStylesheet ?? '',
      testState: snapshot.testState,
      previewAccessMode: this.previewAccessMode,
      visitorResumePageId: this.visitorResumePageId,
      ...(this.previewEvaluationResultBranch === null ? {} : { previewEvaluationResultBranch: this.previewEvaluationResultBranch }),
      onTestStateChange: (state) => { void this.updateConsultationState(state) },
      onPageChange: (pageId) => this.handlePageChange(pageId),
      sceneCache: this.sceneCache,
    })
    if (this.composition !== null) {
      const currentComposition = this.composition
      void currentComposition.initialize().catch((cause: unknown) => {
        if (!this.destroyed && this.composition === currentComposition) {
          this.protocol.setError(cause instanceof Error ? cause.message : 'La prévisualisation n’a pas pu démarrer.')
        }
      })
    }
  }

  /** Rebuilds the reader for a local test action, using every patch already received. */
  private rebuildPlayer(snapshot: LearningPreviewSnapshot, selectedPageId: PageId | null): Promise<void> {
    return this.presentSnapshot({
      ...snapshot,
      documentModel: this.unitFollower.store?.view() ?? snapshot.documentModel,
    }, selectedPageId)
  }

  /** Updates consultation state and persists only explicit profile operations. */
  public async updateConsultationState(
    state: ProjectTestState,
    options: Readonly<{ rebuild?: boolean; resetSelection?: boolean; profilePersistence?: 'save' | 'clear' }> = {},
  ): Promise<void> {
    const current = this.snapshot
    if (this.destroyed || current === null) return
    const submittedNow = !current.testState.profileSubmitted && state.profileSubmitted
    const rebuild = options.rebuild === true || submittedNow
    const selectedPageId = options.resetSelection === true || submittedNow
      ? null
      : this.composition?.getCurrentPageId?.() ?? current.selectedPageId
    this.snapshot = { ...current, selectedPageId, testState: state }
    this.notify()
    const profilePersistence = options.profilePersistence ?? (submittedNow ? 'save' : undefined)
    if (profilePersistence !== undefined) await this.persistProfile(profilePersistence, state)
    if (rebuild) await this.rebuildPlayer(this.snapshot, selectedPageId)
  }

  /** Applies a compiled theme update while retaining the current reader instance. */
  public updateAdminStylesheet(cssText: string): void {
    if (this.destroyed || this.projectId === null && !this.protocol.getView().automaticSync) return
    const snapshot = this.snapshot
    if (snapshot === null) return
    this.snapshot = { ...snapshot, adminStylesheet: cssText }
    this.composition?.setAdminStylesheet(cssText)
  }

  /** Clears profile answers while preserving independent page and question progress. */
  public resetTestProfile(): void {
    if (this.snapshot === null) return
    const state = { ...this.snapshot.testState, profileSubmitted: false, profileValues: {} }
    this.testControlsOpen = false
    void this.updateConsultationState(state, { rebuild: true, resetSelection: true, profilePersistence: 'clear' })
  }

  /** Clears page completion, Question answers, and Evaluation attempts only. */
  public resetTestProgress(): void {
    if (this.snapshot === null) return
    this.previewEvaluationResultBranch = null
    this.visitorResumePageId = undefined
    const state = {
      ...this.snapshot.testState,
      finishedPageIds: [],
      questionAnswers: {},
      evaluationStates: {},
    }
    this.testControlsOpen = false
    void this.updateConsultationState(state, { rebuild: true })
  }

  /** Toggles profile filtering while preserving the rest of consultation state. */
  public toggleProfileMode(enabled: boolean): void {
    if (this.snapshot === null) return
    const state = { ...this.snapshot.testState, profileEnabled: enabled }
    this.testControlsOpen = false
    void this.updateConsultationState(state, { rebuild: true })
  }

  /** Opens or closes the visual test controls. */
  public toggleTestControls(): void {
    this.testControlsOpen = !this.testControlsOpen
    this.notify()
  }

  /** Switches modes on the current page and uses it as the visitor's reached page. */
  public setPreviewAccessMode(mode: PreviewAccessMode): void {
    if (this.previewAccessMode === mode) return
    const activePageId = this.composition?.getCurrentPageId()
    this.previewAccessMode = mode
    this.visitorResumePageId = mode === 'visitor' ? activePageId : undefined
    if (mode === 'visitor') this.previewEvaluationResultBranch = null
    const current = this.snapshot
    if (current === null) {
      this.notify()
      return
    }
    const selectedPageId = activePageId ?? current.selectedPageId
    void this.rebuildPlayer(current, selectedPageId)
  }

  /** Selects a temporary Result branch for the author preview without changing test progress. */
  public setPreviewEvaluationResultBranch(branch: EvaluationResultBranch | null): void {
    if (this.previewAccessMode !== 'author' && branch !== null) return
    if (this.previewEvaluationResultBranch === branch) return
    this.previewEvaluationResultBranch = branch
    const current = this.snapshot
    if (current === null) {
      this.notify()
      return
    }
    const selectedPageId = this.composition?.getCurrentPageId?.() ?? current.selectedPageId
    void this.rebuildPlayer(current, selectedPageId)
  }

  /** Closes the message bridge and releases the player, Blob URLs, and scene cache. */
  public destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.protocol.destroy()
    this.stopWatchingStylesheet?.()
    this.stopWatchingStylesheet = null
    this.composition?.destroy()
    this.composition = null
    for (const source of this.sourceUrls.values()) {
      if (source.startsWith('blob:')) URL.revokeObjectURL(source)
    }
    this.sourceUrls.clear()
    this.sceneCache.clear()
    this.listeners.clear()
  }

  /** Loads the server document before resolving its media and initial test state. */
  private async loadServerProject(projectId: string): Promise<void> {
    const { document: documentModel } = await this.projectApi.readProject(projectId)
    if (this.destroyed) return
    const adminStylesheet = await this.projectApi.readProjectStylesheet(projectId)
    const mediaSources = loadServerPreviewMediaSources({
      documentId: documentModel.id,
      media: documentModel.medias,
      urlProvider: this.projectApi,
    })
    await this.presentDocument(documentModel, this.startPageId, true, mediaSources, () => true, adminStylesheet)
  }

  /** Decodes the editor's answer and shows it unless the reader stopped following the editor meanwhile. */
  private async presentEditorSnapshot(
    message: PreviewSnapshotMessage,
    automatic: boolean,
    following: () => boolean,
  ): Promise<void> {
    const documentModel = learningPreviewService.decodeDocument(message.document)
    await this.presentDocument(
      documentModel,
      message.selectedPageId,
      false,
      undefined,
      () => !automatic || following(),
      message.stylesheet ?? '',
      message.sequence ?? null,
    )
  }

  /** Resolves media, reads and reconciles test state, then replaces the player; `wanted` can cancel it between waits. */
  private async presentDocument(
    documentModel: LearningDocument,
    selectedPageId: PageId | null,
    fromServer: boolean,
    serverMediaSources: Readonly<Record<string, string>> | undefined,
    wanted: () => boolean,
    adminStylesheet = '',
    unitSequence: number | null = null,
  ): Promise<void> {
    const mediaSources = serverMediaSources ?? await loadPreviewMediaSources({
      documentId: documentModel.id,
      media: documentModel.medias,
      store: this.store,
      urlProvider: this.projectApi,
      sourceUrls: this.sourceUrls,
    })
    if (this.destroyed || !wanted()) return
    const testStateSession = await LearningTestStateSession.open(
      this.testStateApi,
      documentModel.id,
      { allowOffline: !fromServer },
    )
    if (this.destroyed || !wanted()) return
    const testState = learningTestStateService.reconcileProjectTestState(documentModel, testStateSession.state)
    this.testStateRevision = testStateSession.isPersisted ? testStateSession.revision : null
    const snapshot = {
      documentModel,
      selectedPageId: selectedPageId !== null && documentModel.pages.some((page) => page.id === selectedPageId)
        ? selectedPageId
        : null,
      mediaSources,
      testState,
      adminStylesheet,
    }
    this.unitFollower.reset(LearningUnitCodec.createStore(documentModel), mediaSources, unitSequence)
    await this.presentSnapshot(snapshot)
  }

  /** Applies one change the editor sent to the running player: a unit patch, or the page now selected. */
  private applyChange(message: PreviewFollowedChange): Promise<PreviewChangeOutcome> {
    return message.type === 'units' ? this.applyUnits(message) : this.followSelection(message.selectedPageId)
  }

  /**
   * Applies one unit patch the editor sent to the running player. A patch the player cannot take
   * (structural change, missing predecessor, reader state made stale) asks for a full synchronization.
   */
  private async applyUnits(message: Extract<PreviewFollowedChange, Readonly<{ type: 'units' }>>): Promise<PreviewChangeOutcome> {
    const { snapshot, composition } = this
    const store = this.unitFollower.store
    if (snapshot === null || composition === null || store === null) return 'resync'
    const result = await this.unitFollower.apply(
      message,
      (ids) => loadPreviewMediaSources({
        documentId: snapshot.documentModel.id,
        media: ids.map((id) => ({ id })),
        store: this.store,
        urlProvider: this.projectApi,
        sourceUrls: this.sourceUrls,
      }),
      async (batch, sources) => {
        if (this.destroyed || this.composition !== composition) return false
        if (!await composition.applyUnits(store.units, batch, sources, this.snapshot?.testState ?? snapshot.testState)) return false
        if (this.destroyed || this.composition !== composition) return false
        for (const { key, after } of batch.changes) {
          if (key === CATALOG_UNIT_KEY) this.catalogPageIds = new Set((after as LearningCatalogUnit).pageIds)
          if (unitKindOf(key) !== LEARNING_UNIT_KIND.BDC) continue
          const id = unitIdOf(key)!
          if ((after as LearningBdc | undefined)?.type === BDC_TYPE.EVALUATION_RESULT) this.evaluationResultIds.add(id)
          else this.evaluationResultIds.delete(id)
        }
        this.snapshot = { ...(this.snapshot ?? snapshot), mediaSources: sources }
        return true
      },
    )
    if (result === 'applied') this.notify()
    return result
  }

  /**
   * Moves the player to the page the editor now shows, without rebuilding it. A page the player cannot show
   * (outside the scenario, refused by the access rules) asks for a full synchronization.
   */
  private async followSelection(selectedPageId: PageId | null): Promise<PreviewChangeOutcome> {
    const snapshot = this.snapshot
    if (snapshot === null || this.composition === null) return 'resync'
    if (selectedPageId === null || snapshot.selectedPageId === selectedPageId) return 'ignored'
    if (!await this.composition.showPage(selectedPageId)) return 'resync'
    if (this.destroyed) return 'ignored'
    this.snapshot = {
      ...(this.snapshot ?? snapshot),
      selectedPageId,
    }
    this.notify()
    return 'applied'
  }

  /** Reads the document-wide controls only when the installed organization changes. */
  private updateDocumentControls(document: LearningDocument): void {
    this.catalogPageIds = new Set(document.catalogPageIds)
    this.evaluationResultIds = new Set(document.bdcs.flatMap((bdc) => bdc.type === BDC_TYPE.EVALUATION_RESULT ? [bdc.id] : []))
  }

  /** Persists only the profile fields and retries once after a test-state conflict. */
  private async persistProfile(action: 'save' | 'clear', state: ProjectTestState): Promise<void> {
    const projectId = this.snapshot?.documentModel.id
    if (projectId === undefined || this.testStateRevision === null) {
      this.testStateNotice = 'Le profil reste dans cette session ; le serveur ne peut pas le conserver.'
      this.notify()
      return
    }

    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          this.testStateRevision = action === 'save'
            ? await this.testStateApi.saveProfile(projectId, state.profileValues, this.testStateRevision)
            : await this.testStateApi.clearProfile(projectId, this.testStateRevision)
          this.testStateNotice = action === 'save'
            ? 'Profil enregistré pour les prochaines prévisualisations.'
            : 'Profil réinitialisé.'
          this.notify()
          return
        } catch (error) {
          if (!(error instanceof ElceProjectApiError) || error.status !== 412 || attempt > 0) throw error
          const current = await this.testStateApi.readTestState(projectId)
          this.testStateRevision = current.revision
        }
      }
    } catch {
      this.testStateNotice = action === 'save'
        ? 'Le profil n’a pas pu être enregistré ; il pourra être redemandé à la prochaine prévisualisation.'
        : 'Le profil n’a pas pu être réinitialisé sur le serveur.'
      this.notify()
    }
  }

  /** Stops editor following when the reader changes its active page. */
  private handlePageChange(pageId: PageId): void {
    const current = this.snapshot
    if (current === null || current.selectedPageId === pageId) return
    this.snapshot = { ...current, selectedPageId: pageId }
    this.protocol.readerNavigated()
    this.notify()
  }

  /** Notifies the current Remix surface after a session-owned change. */
  private notify(): void {
    this.listeners.forEach((listener) => listener())
  }
}

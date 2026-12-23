import { loadPreviewMediaSources, loadServerPreviewMediaSources } from '../../../core/preview/preview-media-sources'
import { PreviewSession } from '../../../core/preview/preview-session'
import type { PreviewChangeOutcome, PreviewFollowedChange, PreviewSnapshotMessage } from '../../../core/preview/preview-session-machine'
import { createQuizHuntDocumentStore } from '../persistence/quiz-hunt-document-store'
import { createQuizHuntProjectApi } from '../persistence/quiz-hunt-project-api'
import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'
import type { QuizHuntPlayer } from '../reading/quiz-hunt-player'
import { PreviewUnitFollower } from '../../../core/preview/preview-unit-follower'
import { QuizHuntUnitCodec } from '../units/quiz-hunt-unit-codec'
import { QuizHuntUnitIndex } from '../commands/quiz-hunt-unit-index'
import { readQuizHuntDocument } from '../persistence/quiz-hunt-document-codec'

export interface QuizHuntPreviewSnapshot {
  readonly document: QuizHuntDocument
  readonly selectedPageId: string | null
  readonly mediaSources: Readonly<Record<string, string>>
}

export interface QuizHuntPreviewSessionView {
  readonly snapshot: QuizHuntPreviewSnapshot | null
  readonly error: string | null
  readonly pending: boolean
  readonly automaticSync: boolean
  readonly isNetworkPreview: boolean
}

export interface QuizHuntPreviewSessionOptions {
  readonly sessionId: string | null
  readonly projectId: string | null
  readonly startPageId: string | null
  readonly stage: () => HTMLElement | null
}

/**
 * Owns Quiz Hunt document snapshots, referenced media, and its Sighty player. The exchange with the
 * editor (handshake, requests, following) belongs to the common `PreviewSession`.
 */
export class QuizHuntPreviewSession {
  /** Identifies the server project of a network preview; null for an editor session. */
  private readonly projectId: string | null
  /** Page the preview starts on. */
  private readonly startPageId: string | null
  /** Gives the element the player is mounted in. */
  private readonly stage: () => HTMLElement | null
  /** Local document store, for the media of unsynchronized documents. */
  private readonly store = createQuizHuntDocumentStore()
  /** Server client for projects and media URLs. */
  private readonly projectApi = createQuizHuntProjectApi()
  /** Media source URLs resolved so far, to release Blob URLs on exit. */
  private readonly sourceUrls = new Map<string, string>()
  /** Presentation surfaces notified of each change. */
  private readonly listeners = new Set<() => void>()
  /** The exchange with the editor window: handshake, requests and following. */
  private readonly protocol: PreviewSession
  /** Follows ranked editor patches and resolves only their changed media. */
  private readonly follower = new PreviewUnitFollower<QuizHuntDocument>()
  /** Relationships of the installed units used by the page builders. */
  private unitIndex: QuizHuntUnitIndex | null = null
  /** The document and page currently shown. */
  private snapshot: QuizHuntPreviewSnapshot | null = null
  /** The running player, or null when none is shown. */
  private player: QuizHuntPlayer | null = null
  /** True once `start` ran. */
  private started = false
  /** True once `destroy` ran. */
  private destroyed = false

  /** Receives the mod-specific project identifiers and player host. */
  public constructor(options: QuizHuntPreviewSessionOptions) {
    this.projectId = options.projectId
    this.startPageId = options.startPageId
    this.stage = options.stage
    this.protocol = new PreviewSession({
      sessionId: options.sessionId,
      projectId: options.projectId,
      messages: {
        editorClosed: 'La fenêtre de l’éditeur est fermée. Rouvre la lecture depuis l’éditeur Quiz Hunt.',
        noDocument: 'L’éditeur Quiz Hunt n’a pas transmis le document. Rouvre la prévisualisation depuis l’éditeur.',
      },
      adapter: {
        loadServerProject: (projectId) => this.loadServerProject(projectId),
        presentSnapshot: (message, automatic, following) => this.presentEditorSnapshot(message, automatic, following),
        hasSnapshot: () => this.snapshot !== null,
        applyChange: (message) => this.applyChange(message),
      },
      onChange: () => this.notify(),
    })
  }

  /** Returns the current view state without exposing mutable session internals. */
  public getView(): QuizHuntPreviewSessionView {
    const { error, pending, automaticSync } = this.protocol.getView()
    return { snapshot: this.snapshot, error, pending, automaticSync, isNetworkPreview: this.projectId !== null }
  }

  /** Subscribes one Remix view and returns its cleanup function. */
  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Starts a server project load or connects this local popup to its editor. */
  public start(): void {
    if (this.started || this.destroyed) return
    this.started = true
    document.title = 'Elcé — Quiz Hunt'
    this.protocol.start()
  }

  /** Follows the selected page in the editor and resumes automatic updates. */
  public returnToEditedPage(): void {
    this.protocol.returnToEditedPage()
  }

  /** Stops or resumes the local editor-following connection. */
  public toggleAutomaticSync(): void {
    this.protocol.toggleAutomaticSync()
  }

  /** Stops the player and releases local media URLs and message listeners. */
  public destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.protocol.destroy()
    this.player?.destroy()
    this.player = null
    for (const source of this.sourceUrls.values()) {
      if (source.startsWith('blob:')) URL.revokeObjectURL(source)
    }
    this.sourceUrls.clear()
    this.listeners.clear()
  }

  /** Decodes one editor snapshot and rebuilds the player with its selected page, unless following stopped meanwhile. */
  private async presentEditorSnapshot(
    message: PreviewSnapshotMessage,
    automatic: boolean,
    following: () => boolean,
  ): Promise<void> {
    const documentModel = readQuizHuntDocument(message.document)
    const mediaSources = await loadPreviewMediaSources({
      documentId: documentModel.id,
      media: documentModel.medias,
      store: this.store,
      urlProvider: this.projectApi,
      sourceUrls: this.sourceUrls,
    })
    if (this.destroyed || (automatic && !following())) return
    const units = QuizHuntUnitCodec.createStore(documentModel)
    this.follower.reset(units, mediaSources, message.sequence ?? null)
    this.unitIndex = new QuizHuntUnitIndex(units.units)
    this.unitIndex.observe(units.units)
    await this.presentDocument(documentModel, message.selectedPageId, mediaSources)
  }

  /** Follows the author selection or applies a content patch to the installed game. */
  private async applyChange(message: PreviewFollowedChange): Promise<PreviewChangeOutcome> {
    const { player, snapshot, unitIndex } = this
    const store = this.follower.store
    if (this.destroyed || player === null || snapshot === null || unitIndex === null || store === null) return 'resync'
    if (message.type === 'selection') {
      if (message.selectedPageId === null || message.selectedPageId === snapshot.selectedPageId) return 'ignored'
      if (!await player.showPreviewPage(message.selectedPageId)) return 'resync'
      this.snapshot = { ...snapshot, selectedPageId: message.selectedPageId }
      this.notify()
      return 'applied'
    }
    return this.follower.apply(
      message,
      (ids) => loadPreviewMediaSources({
        documentId: snapshot.document.id,
        media: ids.map((id) => ({ id })),
        store: this.store,
        urlProvider: this.projectApi,
        sourceUrls: this.sourceUrls,
      }),
      (batch, sources) => !this.destroyed && this.player === player
        ? player.applyUnits(store.units, batch, unitIndex, sources)
        : Promise.resolve(false),
    )
  }

  /** Loads a stable server project before starting its player and media sources. */
  private async loadServerProject(projectId: string): Promise<void> {
    const { document: documentModel } = await this.projectApi.readProject(projectId)
    if (this.destroyed) return
    const mediaSources = loadServerPreviewMediaSources({
      documentId: documentModel.id,
      media: documentModel.medias,
      urlProvider: this.projectApi,
    })
    await this.presentDocument(documentModel, this.startPageId, mediaSources)
  }

  /** Replaces the existing player with the supplied document snapshot. */
  private async presentDocument(
    documentModel: QuizHuntDocument,
    selectedPageId: string | null,
    mediaSources: Readonly<Record<string, string>>,
  ): Promise<void> {
    this.snapshot = { document: documentModel, selectedPageId, mediaSources }
    this.protocol.setError(null)
    this.player?.destroy()
    this.player = null
    const stage = this.stage()
    if (stage === null) {
      this.protocol.setError('La scène de lecture Quiz Hunt n’est pas disponible.')
      return
    }
    const player = new (await import('../reading/quiz-hunt-player')).QuizHuntPlayer({
      stage,
      document: documentModel,
      mediaSources,
      startPageId: selectedPageId ?? undefined,
      context: this.projectId === null ? 'authoring' : 'release',
      ...(this.projectId === null ? {
        readPreviewDocument: () => this.follower.store?.view() ?? documentModel,
        readPreviewMediaSources: () => this.follower.mediaSources,
      } : {}),
      showAuthoringGridDebug: documentModel.settings.authoringGridDebug,
      onLog: (message, level) => {
        if (level === 'error') console.error(`[Quiz Hunt] ${message}`)
      },
    })
    this.player = player
    void player.initialize().catch((cause: unknown) => {
      if (this.destroyed || this.player !== player) return
      this.protocol.setError(cause instanceof Error ? cause.message : 'La prévisualisation Quiz Hunt n’a pas pu démarrer.')
    })
  }

  /** Notifies mounted views without exposing the listener collection. */
  private notify(): void {
    this.listeners.forEach((listener) => listener())
  }
}

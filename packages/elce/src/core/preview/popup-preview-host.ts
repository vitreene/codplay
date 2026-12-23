import type { PageId } from '../document/content-document-types'
import { ControllerUnitChangeSource } from '../units/controller-unit-change-source'
import type { UnitChangeSource, UnitControllerLike } from '../units/controller-unit-change-source'
import { patchOfBatches } from '../units/unit-patch'
import type { ChangeBatch } from '../units/unit-types'
import {
  POPUP_PREVIEW_PAGE_PARAM,
  POPUP_PREVIEW_MOD_PARAM,
  POPUP_PREVIEW_PROJECT_PARAM,
  POPUP_PREVIEW_SESSION_PARAM,
  isPopupPreviewRequest,
  type PopupPreviewDocumentCodec,
} from './popup-preview-messages'

export interface PopupPreviewHostSnapshot<Document> {
  readonly projectId: string
  readonly documentIdentity: object
  readonly documentRevision: number
  readonly readDocument: () => Document
  readonly selectedPageId: PageId | null
  readonly stylesheet?: string
}

type PopupPreviewOpeningSnapshot<Document> = PopupPreviewHostSnapshot<Document> & Readonly<{ document: Document }>

/** Connects one preview window to a document owner through encoded snapshots. */
export class PopupPreviewHost<Document, DocumentPayload = unknown> {
  /** The reader window, or null before it opens and after it is released. */
  private popup: Window | null = null
  /** Identifies the protocol session of the open reader. */
  private sessionId: string | null = null
  /** The snapshot taken when the reader opened, sent for its first `ready`. */
  private initialSnapshot: PopupPreviewOpeningSnapshot<Document> | null = null
  /** Reads the owner's current snapshot. */
  private readonly readSnapshot: () => PopupPreviewHostSnapshot<Document> | null
  /** Encodes the owner's document for the message and decodes it back. */
  private readonly codec: PopupPreviewDocumentCodec<Document, DocumentPayload>
  /** Starts the owner's change notifications. */
  private readonly subscribeToSnapshot?: (listener: () => void) => () => void
  /** Stops the owner's change notifications. */
  private unsubscribeFromSnapshot: (() => void) | null = null
  /** The last snapshot the reader was told about. */
  private lastSnapshot: PopupPreviewHostSnapshot<Document> | null = null
  /** Reports the batch of each owner gesture, when the owner holds its document as units. */
  private readonly changeSource?: UnitChangeSource
  /** Stops the batch reports. */
  private stopWatchingChanges: (() => void) | null = null
  /** Batches reported since the reader was last told about the document. */
  private queuedBatches: ChangeBatch[] = []
  /** True when a change was reported without a batch: the queue cannot tell the whole change. */
  private queueIncomplete = false
  /** True once the reader said `ready`; patches are sent only to a connected reader. */
  private readerConnected = false
  /** Rank of the last patch sent in this session. */
  private unitsSequence = 0

  /** Receives the snapshot reader and codec without depending on an authoring actor. */
  public constructor(
    readSnapshot: () => PopupPreviewHostSnapshot<Document> | null,
    codec: PopupPreviewDocumentCodec<Document, DocumentPayload>,
    subscribeToSnapshot?: (listener: () => void) => () => void,
    changeSource?: UnitChangeSource,
  ) {
    this.readSnapshot = readSnapshot
    this.codec = codec
    this.subscribeToSnapshot = subscribeToSnapshot
    this.changeSource = changeSource
  }

  /** Builds the change source of a document controller that holds its document as units. */
  public static unitChangesOf(controller: UnitControllerLike): UnitChangeSource {
    return new ControllerUnitChangeSource(controller)
  }

  /** Opens the independent reader from the page visible in the owner at this click. */
  public open(previewModKey: string | null = null): boolean {
    this.destroy()
    const snapshot = this.readSnapshot()
    if (snapshot === null) return false

    if (window.__ELCE_PREVIEW_ORIGIN__ !== undefined && window.__ELCE_PREVIEW_ORIGIN__ !== null) {
      const url = new URL(window.__ELCE_PREVIEW_ORIGIN__)
      if (previewModKey === null) url.searchParams.delete(POPUP_PREVIEW_MOD_PARAM)
      else url.searchParams.set(POPUP_PREVIEW_MOD_PARAM, previewModKey)
      url.searchParams.set(POPUP_PREVIEW_PROJECT_PARAM, snapshot.projectId)
      if (snapshot.selectedPageId === null) url.searchParams.delete(POPUP_PREVIEW_PAGE_PARAM)
      else url.searchParams.set(POPUP_PREVIEW_PAGE_PARAM, snapshot.selectedPageId)
      const popup = window.open(url.href, 'elce-player-preview', 'popup,width=1280,height=840')
      if (popup === null) return false
      this.popup = popup
      popup.focus()
      return true
    }

    const sessionId = crypto.randomUUID()
    const url = new URL(window.location.href)
    if (previewModKey === null) url.searchParams.delete(POPUP_PREVIEW_MOD_PARAM)
    else url.searchParams.set(POPUP_PREVIEW_MOD_PARAM, previewModKey)
    url.searchParams.set(POPUP_PREVIEW_SESSION_PARAM, sessionId)
    if (snapshot.selectedPageId !== null) url.searchParams.set(POPUP_PREVIEW_PAGE_PARAM, snapshot.selectedPageId)
    window.addEventListener('message', this.receiveMessage)
    const popup = window.open(url.href, 'elce-player-preview', 'popup,width=1280,height=840')
    if (popup === null) {
      window.removeEventListener('message', this.receiveMessage)
      return false
    }
    this.popup = popup
    this.sessionId = sessionId
    this.initialSnapshot = { ...snapshot, document: snapshot.readDocument() }
    this.lastSnapshot = snapshot
    this.stopWatchingChanges = this.changeSource?.subscribe((batch) => {
      if (batch === null) this.queueIncomplete = true
      else this.queuedBatches.push(batch)
    }) ?? null
    this.unsubscribeFromSnapshot = this.subscribeToSnapshot?.(() => this.notifyEditorChanged(popup, sessionId)) ?? null
    popup.focus()
    return true
  }

  /** Releases protocol handling without closing an independently opened reader. */
  public destroy(): void {
    window.removeEventListener('message', this.receiveMessage)
    this.unsubscribeFromSnapshot?.()
    this.unsubscribeFromSnapshot = null
    this.stopWatchingChanges?.()
    this.stopWatchingChanges = null
    this.queuedBatches = []
    this.queueIncomplete = false
    this.readerConnected = false
    this.unitsSequence = 0
    this.popup = null
    this.sessionId = null
    this.initialSnapshot = null
    this.lastSnapshot = null
  }

  /** Routes requests to the opening snapshot or the owner's current snapshot. */
  private readonly receiveMessage = (event: MessageEvent): void => {
    if (event.origin !== window.location.origin || event.source !== this.popup) return
    if (!isPopupPreviewRequest(event.data) || event.data.sessionId !== this.sessionId) return
    const popup = this.popup
    if (popup === null) return

    if (event.data.type === 'ready') {
      const snapshot = this.initialSnapshot
      if (snapshot === null) return
      this.readerConnected = true
      this.discardQueuedChanges()
      const currentSnapshot = this.readSnapshot()
      // The opening document only has a place in the patch sequence while it is still the owner's document.
      const followsPatches = currentSnapshot !== null
        && currentSnapshot.projectId === snapshot.projectId
        && currentSnapshot.documentIdentity === snapshot.documentIdentity
        && currentSnapshot.documentRevision === snapshot.documentRevision
      popup.postMessage({
        type: 'snapshot',
        sessionId: event.data.sessionId,
        requestId: event.data.requestId,
        document: this.codec.encode(snapshot.document),
        selectedPageId: snapshot.selectedPageId,
        ...(followsPatches ? { sequence: this.unitsSequence } : {}),
        ...(snapshot.stylesheet === undefined ? {} : { stylesheet: snapshot.stylesheet }),
      }, window.location.origin)
      if (currentSnapshot !== null && this.snapshotChanged(snapshot, currentSnapshot)) {
        this.lastSnapshot = currentSnapshot
        popup.postMessage({ type: 'editor-changed', sessionId: event.data.sessionId }, window.location.origin)
      }
      return
    }

    const snapshot = this.readSnapshot()
    if (snapshot === null) return
    this.lastSnapshot = snapshot
    this.discardQueuedChanges()
    popup.postMessage({
      type: 'snapshot',
      sessionId: event.data.sessionId,
      requestId: event.data.requestId,
      document: this.codec.encode(snapshot.readDocument()),
      selectedPageId: snapshot.selectedPageId,
      sequence: this.unitsSequence,
      ...(snapshot.stylesheet === undefined ? {} : { stylesheet: snapshot.stylesheet }),
    }, window.location.origin)
  }

  /** Sends one coalescible notification when the owner's document or selection changes. */
  private notifyEditorChanged(popup: Window, sessionId: string): void {
    if (popup.closed) {
      this.destroy()
      return
    }
    const snapshot = this.readSnapshot()
    const previous = this.lastSnapshot
    if (snapshot === null || previous === null || !this.snapshotChanged(previous, snapshot)) return
    this.lastSnapshot = snapshot
    const batches = this.queuedBatches
    const documentChanged = previous.projectId !== snapshot.projectId
      || previous.documentIdentity !== snapshot.documentIdentity
      || previous.documentRevision !== snapshot.documentRevision
    const patchable = this.changeSource !== undefined && this.readerConnected && !this.queueIncomplete
      && previous.stylesheet === snapshot.stylesheet
      && (!documentChanged || batches.length > 0)
    this.discardQueuedChanges()
    if (!patchable) {
      popup.postMessage({ type: 'editor-changed', sessionId }, window.location.origin)
      return
    }
    // The patch goes first: a page the gesture created must exist in the reader before it is selected.
    if (documentChanged) {
      this.unitsSequence += 1
      popup.postMessage({ type: 'units', sessionId, sequence: this.unitsSequence, patch: patchOfBatches(batches) }, window.location.origin)
    }
    if (previous.selectedPageId !== snapshot.selectedPageId) {
      popup.postMessage({ type: 'selection', sessionId, selectedPageId: snapshot.selectedPageId }, window.location.origin)
    }
  }

  /** Forgets the batches a snapshot or a notification has already accounted for. */
  private discardQueuedChanges(): void {
    this.queuedBatches = []
    this.queueIncomplete = false
  }

  /** Sends one valid compiled stylesheet to the active same-origin preview session. */
  public notifyThemeStylesheet(projectId: string, cssText: string): void {
    const popup = this.popup
    const sessionId = this.sessionId
    if (popup === null || sessionId === null || popup.closed || this.lastSnapshot?.projectId !== projectId) return
    this.lastSnapshot = this.lastSnapshot === null ? null : { ...this.lastSnapshot, stylesheet: cssText }
    popup.postMessage({ type: 'theme-stylesheet', sessionId, cssText }, window.location.origin)
  }

  /** Compares the unit revision and selected page observed by the preview. */
  private snapshotChanged(
    previous: PopupPreviewHostSnapshot<Document>,
    next: PopupPreviewHostSnapshot<Document>,
  ): boolean {
    return previous.projectId !== next.projectId
      || previous.documentIdentity !== next.documentIdentity
      || previous.documentRevision !== next.documentRevision
      || previous.selectedPageId !== next.selectedPageId
      || previous.stylesheet !== next.stylesheet
  }
}

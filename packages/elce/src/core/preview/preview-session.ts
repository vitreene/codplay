import { createActor } from 'xstate'
import { isPopupPreviewResponse, isPopupPreviewSelectionResponse, isPopupPreviewUnitsResponse } from './popup-preview-messages'
import {
  previewSessionMachine,
  type PreviewSessionAdapter,
  type PreviewSessionBridge,
  type PreviewSessionMessages,
} from './preview-session-machine'

/** What a mod gives to open a preview session. */
export type PreviewSessionOptions = Readonly<{
  /** Identifies the protocol session with the editor; null for a network preview. */
  sessionId: string | null
  /** Identifies the server project of a network preview; null for an editor session. */
  projectId: string | null
  adapter: PreviewSessionAdapter
  messages: PreviewSessionMessages
  /** Called after each change of the session state. */
  onChange: () => void
  /** Called with the compiled theme the editor sends; absent for a mod without theme. */
  onThemeStylesheet?: (cssText: string) => void
}>

/** What a presentation surface reads from the session. */
export type PreviewSessionView = Readonly<{
  error: string | null
  pending: boolean
  automaticSync: boolean
}>

/**
 * The preview protocol of every mod: it owns the XState actor of the exchange with the editor window,
 * relays the editor's messages to it and exposes its commands. The mod keeps its document, its media
 * and its player behind the adapter it supplies.
 */
export class PreviewSession {
  /** Identifies the protocol session with the editor; null for a network preview. */
  private readonly sessionId: string | null
  /** Receives the compiled theme the editor sends. */
  private readonly onThemeStylesheet: ((cssText: string) => void) | undefined
  /** The actor that owns the exchange state. */
  private readonly actor

  /** Opens the actor over the editor window bridge; it waits for `start`. */
  public constructor(options: PreviewSessionOptions) {
    this.sessionId = options.sessionId
    this.onThemeStylesheet = options.onThemeStylesheet
    const bridge: PreviewSessionBridge = {
      editorAvailable: () => window.opener !== null && !window.opener.closed,
      post: (type, requestId) => window.opener?.postMessage({ type, sessionId: this.sessionId, requestId }, window.location.origin),
      listen: () => window.addEventListener('message', this.receiveMessage),
      unlisten: () => window.removeEventListener('message', this.receiveMessage),
    }
    this.actor = createActor(previewSessionMachine, {
      input: {
        sessionId: options.sessionId,
        projectId: options.projectId,
        adapter: options.adapter,
        bridge,
        messages: options.messages,
      },
    })
    this.actor.subscribe(() => options.onChange())
    this.actor.start()
  }

  /** Returns the state a presentation surface shows. */
  public getView(): PreviewSessionView {
    const { error, pending, automaticSync } = this.actor.getSnapshot().context
    return { error, pending, automaticSync }
  }

  /** Starts the network load or the handshake with the editor, once. */
  public start(): void {
    this.actor.send({ type: 'start' })
  }

  /** Follows the editor again and requests its current document and page. */
  public returnToEditedPage(): void {
    this.actor.send({ type: 'return-to-edited-page' })
  }

  /** Stops following the editor, or resumes through the same request as the return command. */
  public toggleAutomaticSync(): void {
    this.actor.send({ type: 'toggle-automatic-sync' })
  }

  /** Records that the reader changed page by itself: it stops following the editor. */
  public readerNavigated(): void {
    this.actor.send({ type: 'reader-navigated' })
  }

  /** Shows or clears a failure the mod met outside the exchange. */
  public setError(message: string | null): void {
    this.actor.send({ type: 'fail', message })
  }

  /** Closes the bridge and stops the actor, which drops what it was waiting for. */
  public destroy(): void {
    this.actor.send({ type: 'destroy' })
  }

  /** Relays to the actor the messages of the editor window that belong to this session. */
  private readonly receiveMessage = (event: MessageEvent): void => {
    if (this.sessionId === null || event.origin !== window.location.origin || event.source !== window.opener) return
    const data: unknown = event.data
    if ((isPopupPreviewUnitsResponse(data) || isPopupPreviewSelectionResponse(data)) && data.sessionId === this.sessionId) {
      this.actor.send({ type: 'change', message: data })
      return
    }
    if (!isPopupPreviewResponse(data) || data.sessionId !== this.sessionId) return
    if (data.type === 'editor-changed') {
      if (this.actor.getSnapshot().context.automaticSync) this.actor.send({ type: 'request' })
      return
    }
    if (data.type === 'theme-stylesheet') {
      this.onThemeStylesheet?.(data.cssText)
      return
    }
    this.actor.send({ type: 'snapshot', message: data })
  }
}

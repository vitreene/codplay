import { assign, enqueueActions, fromPromise, raise, setup } from 'xstate'
import type { PopupPreviewResponse, PopupPreviewSelectionResponse, PopupPreviewUnitsResponse } from './popup-preview-messages'

/** The snapshot answer of the editor to a `ready` or `synchronize` request. */
export type PreviewSnapshotMessage = Extract<PopupPreviewResponse, Readonly<{ type: 'snapshot' }>>

/** A change of the editor the reader follows without a snapshot: a unit patch, or the page now shown. */
export type PreviewFollowedChange = PopupPreviewUnitsResponse | PopupPreviewSelectionResponse

/** What applying one followed change leaves to do: nothing, or a full synchronization. */
export type PreviewChangeOutcome = 'applied' | 'resync' | 'ignored'

/** What a mod gives the common session: how its document is loaded, shown and kept up to date. */
export interface PreviewSessionAdapter {
  /** Loads a server project and shows it (network preview). */
  loadServerProject(projectId: string): Promise<void>
  /**
   * Shows the snapshot the editor sent. `following` tells, after each wait, whether an automatic
   * answer is still wanted: it stops being so when the reader stops following the editor.
   */
  presentSnapshot(message: PreviewSnapshotMessage, automatic: boolean, following: () => boolean): Promise<void>
  /** Tells whether the reader already shows a document. */
  hasSnapshot(): boolean
  /** Applies one followed change to the shown document; absent for a mod that only follows snapshots. */
  applyChange?(message: PreviewFollowedChange): Promise<PreviewChangeOutcome>
}

/** The effects of the window bridge, which the machine drives but does not own. */
export interface PreviewSessionBridge {
  /** Tells whether the editor window that opened this reader is still there. */
  editorAvailable(): boolean
  /** Sends one request to the editor window. */
  post(type: 'ready' | 'synchronize', requestId: number): void
  /** Starts listening to the editor window's messages. */
  listen(): void
  /** Stops listening to the editor window's messages. */
  unlisten(): void
}

/** The messages a mod words in its own terms. */
export type PreviewSessionMessages = Readonly<{
  /** Shown when the editor window is gone. */
  editorClosed: string
  /** Shown when the editor never answers the first request. */
  noDocument: string
}>

/** What builds the machine: the session identity and the collaborators. */
export type PreviewSessionInput = Readonly<{
  /** Identifies the protocol session with the editor; null for a network preview. */
  sessionId: string | null
  /** Identifies the server project of a network preview; null for an editor session. */
  projectId: string | null
  adapter: PreviewSessionAdapter
  bridge: PreviewSessionBridge
  messages: PreviewSessionMessages
}>

type PendingRequest = Readonly<{ id: number; type: 'ready' | 'synchronize' }>

type PreviewSessionContext = PreviewSessionInput & Readonly<{
  /** True while the reader follows the editor. */
  automaticSync: boolean
  /** True when a change arrived during a request: one more synchronization follows it. */
  synchronizeAgain: boolean
  /** Message of the last failure, shown to the reader. */
  error: string | null
  /** True while a request to the editor is in flight. */
  pending: boolean
  /** Last request number sent to the editor. */
  requestId: number
  /** The request awaiting its answer, if any. */
  pendingRequest: PendingRequest | null
  /** True once the editor answered the first request. */
  receivedEditorSnapshot: boolean
  /** The answer being shown. */
  incoming: PreviewSnapshotMessage | null
  /** Changes received while another one was applied, in order. */
  queuedChanges: readonly PreviewFollowedChange[]
  /** The change being applied. */
  applying: PreviewFollowedChange | null
}>

type PreviewSessionEvent =
  | Readonly<{ type: 'start' }>
  | Readonly<{ type: 'request' }>
  | Readonly<{ type: 'return-to-edited-page' }>
  | Readonly<{ type: 'toggle-automatic-sync' }>
  | Readonly<{ type: 'reader-navigated' }>
  | Readonly<{ type: 'snapshot'; message: PreviewSnapshotMessage }>
  | Readonly<{ type: 'change'; message: PreviewFollowedChange }>
  | Readonly<{ type: 'fail'; message: string | null }>
  | Readonly<{ type: 'destroy' }>

/** Milliseconds the editor has to answer the first request. */
const HANDSHAKE_TIMEOUT_MS = 3000

/**
 * The protocol of a preview reader with its editor: handshake, request and answer, following of the
 * editor, unit patches in order, and destruction. A mod keeps what is its own — decoding, media,
 * consultation state, the player — behind the adapter.
 */
export const previewSessionMachine = setup({
  types: {
    context: {} as PreviewSessionContext,
    events: {} as PreviewSessionEvent,
    input: {} as PreviewSessionInput,
  },
  actors: {
    loadServerProject: fromPromise(({ input }: { input: PreviewSessionContext }) =>
      input.adapter.loadServerProject(input.projectId ?? '')),
    presentSnapshot: fromPromise(({ input }: { input: PreviewSessionContext & { following: () => boolean } }) =>
      input.adapter.presentSnapshot(input.incoming as PreviewSnapshotMessage, input.pendingRequest?.type === 'synchronize', input.following)),
    applyChange: fromPromise(({ input }: { input: PreviewSessionContext }) =>
      input.adapter.applyChange?.(input.applying as PreviewFollowedChange) ?? Promise.resolve<PreviewChangeOutcome>('resync')),
  },
  guards: {
    isNetworkPreview: ({ context }) => context.projectId !== null,
    hasNoEditorSession: ({ context }) => context.sessionId === null,
    editorGone: ({ context }) => !context.bridge.editorAvailable(),
    canRequest: ({ context }) => context.sessionId !== null,
    isAwaitedAnswer: ({ context, event }) =>
      event.type === 'snapshot' && event.message.requestId === context.pendingRequest?.id,
    handshakeUnanswered: ({ context }) => !context.receivedEditorSnapshot && !context.adapter.hasSnapshot(),
    isFollowing: ({ context }) => context.automaticSync,
    isNotFollowing: ({ context }) => !context.automaticSync,
    showsDocument: ({ context }) => context.adapter.hasSnapshot(),
    appliesChange: ({ context }) => context.automaticSync && context.adapter.hasSnapshot(),
    hasQueuedChangesToApply: ({ context }) => context.automaticSync && context.queuedChanges.length > 0,
    wantsAnotherSynchronization: ({ context }) => context.automaticSync && context.synchronizeAgain,
    isChangeResync: ({ event }) => (event as unknown as { output?: PreviewChangeOutcome }).output === 'resync',
    isLeavingSync: ({ context }) => context.automaticSync,
    isReturningToSync: ({ context }) => !context.automaticSync,
    isNavigationUnlinking: ({ context }) => context.automaticSync && context.sessionId !== null,
  },
  actions: {
    listen: ({ context }) => context.bridge.listen(),
    unlisten: ({ context }) => context.bridge.unlisten(),
    reportEditorClosed: assign({ error: ({ context }) => context.messages.editorClosed, pendingRequest: null, pending: false }),
    reportNoDocument: assign({ error: ({ context }) => context.messages.noDocument, pendingRequest: null, pending: false }),
    reportEditorClosedOnRequest: assign({ error: ({ context }) => context.messages.editorClosed }),
    postReady: ({ context }) => context.bridge.post('ready', 0),
    sendRequest: enqueueActions(({ context, enqueue }) => {
      const id = context.requestId + 1
      enqueue.assign({ requestId: id, pendingRequest: { id, type: 'synchronize' }, pending: true, error: null })
      context.bridge.post('synchronize', id)
    }),
    markSynchronizeAgain: assign({ synchronizeAgain: true }),
    acceptAnswer: assign({
      incoming: ({ event }) => (event.type === 'snapshot' ? event.message : null),
      receivedEditorSnapshot: ({ context, event }) =>
        context.receivedEditorSnapshot || (event.type === 'snapshot' && event.message.requestId === 0),
      error: null,
    }),
    finishRequest: assign({ pendingRequest: null, pending: false, incoming: null }),
    recordFailure: assign({ error: ({ event }) => ((event as unknown as { error?: unknown }).error instanceof Error
      ? (event as unknown as { error: Error }).error.message
      : 'La prévisualisation a échoué.') }),
    setError: assign({ error: ({ event }) => (event.type === 'fail' ? event.message : null) }),
    queueChange: assign({
      queuedChanges: ({ context, event }) => (event.type === 'change' ? [...context.queuedChanges, event.message] : context.queuedChanges),
    }),
    takeNextChange: assign({
      applying: ({ context }) => context.queuedChanges[0] ?? null,
      queuedChanges: ({ context }) => context.queuedChanges.slice(1),
    }),
    dropQueuedChanges: assign({ queuedChanges: [], applying: null }),
    startFollowing: assign({ automaticSync: true, synchronizeAgain: false }),
    stopFollowing: assign({ automaticSync: false, synchronizeAgain: false }),
    raiseRequest: raise({ type: 'request' }),
    requestAgain: enqueueActions(({ context, enqueue }) => {
      if (!context.automaticSync || !context.synchronizeAgain) return
      enqueue.assign({ synchronizeAgain: false })
      enqueue.raise({ type: 'request' })
    }),
  },
  delays: { handshakeTimeout: HANDSHAKE_TIMEOUT_MS },
}).createMachine({
  id: 'preview-session',
  context: ({ input }) => ({
    ...input,
    automaticSync: input.sessionId !== null,
    synchronizeAgain: false,
    error: null,
    pending: false,
    requestId: 0,
    pendingRequest: input.sessionId === null ? null : { id: 0, type: 'ready' },
    receivedEditorSnapshot: false,
    incoming: null,
    queuedChanges: [],
    applying: null,
  }),
  initial: 'unstarted',
  on: {
    fail: { actions: 'setError' },
    'reader-navigated': { guard: 'isNavigationUnlinking', actions: 'stopFollowing' },
    'toggle-automatic-sync': [
      { guard: 'isLeavingSync', actions: ['stopFollowing', 'dropQueuedChanges'] },
      { guard: 'isReturningToSync', actions: ['startFollowing', 'raiseRequest'] },
    ],
    'return-to-edited-page': { actions: ['startFollowing', 'raiseRequest'] },
    destroy: { target: '.destroyed' },
  },
  states: {
    unstarted: {
      on: {
        start: [
          { guard: 'isNetworkPreview', target: 'loadingServer' },
          { guard: 'hasNoEditorSession', target: 'settled' },
          { guard: 'editorGone', target: 'settled', actions: ['listen', 'reportEditorClosed'] },
          { target: 'waiting.handshake', actions: ['listen', 'postReady'] },
        ],
      },
    },
    loadingServer: {
      invoke: {
        src: 'loadServerProject',
        input: ({ context }) => context,
        onDone: { target: 'settled' },
        onError: { target: 'settled', actions: 'recordFailure' },
      },
    },
    settled: {
      entry: 'requestAgain',
      on: {
        request: [
          { guard: 'canRequest', actions: [{ type: 'sendRequest' }], target: 'waiting.request' },
        ],
        change: [
          { guard: 'appliesChange', actions: ['queueChange'], target: 'applyingChange' },
          { guard: 'isFollowing', actions: 'markSynchronizeAgain' },
        ],
      },
    },
    waiting: {
      initial: 'request',
      on: {
        snapshot: { guard: 'isAwaitedAnswer', actions: 'acceptAnswer', target: 'presenting' },
        change: { guard: 'isFollowing', actions: 'markSynchronizeAgain' },
      },
      states: {
        handshake: {
          after: { handshakeTimeout: { guard: 'handshakeUnanswered', target: '#preview-session.settled', actions: 'reportNoDocument' } },
          on: {
            request: [
              { guard: 'editorGone', actions: 'reportEditorClosedOnRequest' },
              { actions: 'sendRequest', target: 'request' },
            ],
          },
        },
        request: {
          on: {
            request: { guard: 'isFollowing', actions: 'markSynchronizeAgain' },
          },
        },
      },
    },
    presenting: {
      invoke: {
        src: 'presentSnapshot',
        input: ({ context, self }) => ({ ...context, following: () => self.getSnapshot().context.automaticSync }),
        onDone: { target: 'settled', actions: 'finishRequest' },
        onError: { target: 'settled', actions: ['recordFailure', 'finishRequest'] },
      },
      on: {
        request: { guard: 'isFollowing', actions: 'markSynchronizeAgain' },
        change: { guard: 'isFollowing', actions: 'markSynchronizeAgain' },
      },
    },
    applyingChange: {
      entry: 'takeNextChange',
      invoke: {
        src: 'applyChange',
        input: ({ context }) => context,
        onDone: [
          { guard: 'isChangeResync', target: 'settled', actions: ['markSynchronizeAgain', 'dropQueuedChanges'] },
          { guard: 'hasQueuedChangesToApply', target: 'applyingChange', reenter: true },
          { target: 'settled', actions: 'dropQueuedChanges' },
        ],
        onError: { target: 'settled', actions: ['recordFailure', 'dropQueuedChanges'] },
      },
      on: {
        change: { guard: 'isFollowing', actions: 'queueChange' },
        request: { guard: 'isFollowing', actions: 'markSynchronizeAgain' },
      },
    },
    destroyed: { type: 'final', entry: 'unlisten' },
  },
})

// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PreviewSession } from './preview-session'
import type { PreviewSessionAdapter, PreviewSnapshotMessage, PreviewChangeOutcome } from './preview-session-machine'

const SESSION = 'session-fixture'
const MESSAGES = { editorClosed: 'closed', noDocument: 'no document' }

type Posted = Readonly<{ type: string; requestId: number }>

let openerDescriptor: PropertyDescriptor | undefined
let posted: Posted[]
let opener: Window
let session: PreviewSession | undefined

/** Creates a deferred value, resolved by the test. */
function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

/** Builds an adapter that records what it is asked to show and lets each test hold its answers. */
function createAdapter(overrides: Partial<PreviewSessionAdapter> = {}) {
  const presented: PreviewSnapshotMessage[] = []
  const followingAtEnd: boolean[] = []
  let shown = false
  const adapter: PreviewSessionAdapter = {
    loadServerProject: vi.fn(async () => { shown = true }),
    presentSnapshot: vi.fn(async (message, _automatic, following) => {
      presented.push(message)
      shown = true
      followingAtEnd.push(following())
    }),
    hasSnapshot: () => shown,
    ...overrides,
  }
  return { adapter, presented, followingAtEnd }
}

/** Opens a session over the fake editor window; it is not started. */
function openSession(adapter: PreviewSessionAdapter, sessionId: string | null = SESSION, projectId: string | null = null) {
  const onChange = vi.fn()
  session = new PreviewSession({ sessionId, projectId, adapter, messages: MESSAGES, onChange })
  return { session, onChange }
}

/** Delivers one message from the editor window, as the browser would. */
function fromEditor(data: unknown, source: unknown = opener): void {
  window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, source: source as MessageEventSource, data }))
}

/** Answers a request with a snapshot. */
function snapshot(requestId: number, sessionId = SESSION) {
  return { type: 'snapshot', sessionId, requestId, document: {}, selectedPageId: null }
}

beforeEach(() => {
  posted = []
  opener = { closed: false, postMessage: (message: Posted) => posted.push(message) } as unknown as Window
  openerDescriptor = Object.getOwnPropertyDescriptor(window, 'opener')
  Object.defineProperty(window, 'opener', { configurable: true, value: opener })
})

afterEach(() => {
  session?.destroy()
  session = undefined
  vi.useRealTimers()
  if (openerDescriptor === undefined) delete (window as Window & { opener?: Window }).opener
  else Object.defineProperty(window, 'opener', openerDescriptor)
})

describe('PreviewSession', () => {
  it('asks for the document, shows the answer to its first request and follows the editor', async () => {
    const { adapter, presented } = createAdapter()
    const { session } = openSession(adapter)

    session.start()
    expect(posted).toEqual([{ type: 'ready', sessionId: SESSION, requestId: 0 }])
    expect(session.getView()).toMatchObject({ automaticSync: true, error: null })

    fromEditor(snapshot(0))
    await vi.waitFor(() => expect(presented).toHaveLength(1))
    expect(session.getView()).toMatchObject({ pending: false, error: null })
  })

  it('ignores a stale answer, another session and a foreign window', async () => {
    const { adapter, presented } = createAdapter()
    const { session } = openSession(adapter)
    session.start()

    fromEditor(snapshot(7))
    fromEditor(snapshot(0, 'another-session'))
    fromEditor(snapshot(0), {} as Window)
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(presented).toHaveLength(0)
    fromEditor(snapshot(0))
    await vi.waitFor(() => expect(presented).toHaveLength(1))
  })

  it('reports an editor that never answers the first request, unless a document is shown', () => {
    vi.useFakeTimers()
    const first = createAdapter()
    const { session } = openSession(first.adapter)
    session.start()

    vi.advanceTimersByTime(3000)

    expect(session.getView().error).toBe(MESSAGES.noDocument)
  })

  it('reports a closed editor window at start', () => {
    ;(opener as unknown as { closed: boolean }).closed = true
    const { adapter } = createAdapter()
    const { session } = openSession(adapter)

    session.start()

    expect(session.getView().error).toBe(MESSAGES.editorClosed)
    expect(posted).toHaveLength(0)
  })

  it('groups the editor changes that arrive during a request into one following request', async () => {
    const hold = deferred()
    const { adapter, presented } = createAdapter({
      presentSnapshot: vi.fn(async () => { await hold.promise }),
    })
    const { session } = openSession(adapter)
    session.start()
    fromEditor(snapshot(0))
    await vi.waitFor(() => expect(adapter.presentSnapshot).toHaveBeenCalledTimes(1))

    fromEditor({ type: 'editor-changed', sessionId: SESSION })
    fromEditor({ type: 'editor-changed', sessionId: SESSION })
    fromEditor({ type: 'editor-changed', sessionId: SESSION })
    expect(posted.filter((message) => message.type === 'synchronize')).toHaveLength(0)

    hold.resolve()
    await vi.waitFor(() => expect(posted.filter((message) => message.type === 'synchronize')).toHaveLength(1))
    expect(presented).toHaveLength(0)
  })

  it('does not show an automatic answer once the reader stopped following the editor', async () => {
    const wait = deferred()
    const { adapter, followingAtEnd } = createAdapter({
      presentSnapshot: vi.fn(async (_message, _automatic, following) => {
        await wait.promise
        followingAtEnd.push(following())
      }),
    })
    const { session } = openSession(adapter)
    session.start()
    fromEditor(snapshot(0))
    await vi.waitFor(() => expect(adapter.presentSnapshot).toHaveBeenCalledTimes(1))
    session.toggleAutomaticSync()
    wait.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(followingAtEnd).toEqual([false])
    expect(session.getView().automaticSync).toBe(false)
  })

  it('stops following when the reader navigates, and follows again on return', async () => {
    const { adapter } = createAdapter()
    const { session } = openSession(adapter)
    session.start()
    fromEditor(snapshot(0))
    await vi.waitFor(() => expect(session.getView().pending).toBe(false))

    session.readerNavigated()
    fromEditor({ type: 'editor-changed', sessionId: SESSION })
    expect(posted.filter((message) => message.type === 'synchronize')).toHaveLength(0)
    expect(session.getView().automaticSync).toBe(false)

    session.returnToEditedPage()
    expect(posted.at(-1)).toMatchObject({ type: 'synchronize', requestId: 1 })
    expect(session.getView()).toMatchObject({ automaticSync: true, pending: true })
  })

  it('resumes following with the same request as the return command', async () => {
    const { adapter } = createAdapter()
    const { session } = openSession(adapter)
    session.start()
    fromEditor(snapshot(0))
    await vi.waitFor(() => expect(session.getView().pending).toBe(false))

    session.toggleAutomaticSync()
    expect(session.getView().automaticSync).toBe(false)
    session.toggleAutomaticSync()

    expect(session.getView().automaticSync).toBe(true)
    expect(posted.at(-1)).toMatchObject({ type: 'synchronize' })
  })

  it('applies unit patches one after the other and asks for a snapshot when one cannot be applied', async () => {
    const first = deferred<PreviewChangeOutcome>()
    const applied: number[] = []
    const outcomes = [first.promise, Promise.resolve<PreviewChangeOutcome>('resync')]
    const { adapter } = createAdapter({
      applyChange: vi.fn(async (message) => {
        applied.push(message.sequence)
        return outcomes.shift() ?? 'ignored'
      }),
    })
    const { session } = openSession(adapter)
    session.start()
    fromEditor(snapshot(0))
    await vi.waitFor(() => expect(session.getView().pending).toBe(false))

    fromEditor({ type: 'units', sessionId: SESSION, sequence: 1, patch: { units: [] } })
    fromEditor({ type: 'units', sessionId: SESSION, sequence: 2, patch: { units: [] } })
    await vi.waitFor(() => expect(applied).toEqual([1]))
    first.resolve('applied')
    await vi.waitFor(() => expect(applied).toEqual([1, 2]))

    await vi.waitFor(() => expect(posted.at(-1)).toMatchObject({ type: 'synchronize' }))
  })

  it('applies a selection after the patch that created its page, in the order received', async () => {
    const first = deferred<PreviewChangeOutcome>()
    const applied: string[] = []
    const outcomes = [first.promise, Promise.resolve<PreviewChangeOutcome>('applied')]
    const { adapter } = createAdapter({
      applyChange: vi.fn(async (message) => {
        applied.push(message.type === 'units' ? `units ${message.sequence}` : `selection ${message.selectedPageId}`)
        return outcomes.shift() ?? 'ignored'
      }),
    })
    const { session } = openSession(adapter)
    session.start()
    fromEditor(snapshot(0))
    await vi.waitFor(() => expect(session.getView().pending).toBe(false))

    fromEditor({ type: 'units', sessionId: SESSION, sequence: 1, patch: { units: [] } })
    fromEditor({ type: 'selection', sessionId: SESSION, selectedPageId: 'page-new' })
    await vi.waitFor(() => expect(applied).toEqual(['units 1']))
    first.resolve('applied')

    await vi.waitFor(() => expect(applied).toEqual(['units 1', 'selection page-new']))
    expect(posted.filter((message) => message.type === 'synchronize')).toHaveLength(0)
  })

  it('asks for one more synchronization when a patch arrives during a request', async () => {
    const { adapter } = createAdapter({ applyChange: vi.fn(async () => 'applied' as const) })
    const { session } = openSession(adapter)
    session.start()

    fromEditor({ type: 'units', sessionId: SESSION, sequence: 1, patch: { units: [] } })
    fromEditor(snapshot(0))

    await vi.waitFor(() => expect(posted.filter((message) => message.type === 'synchronize')).toHaveLength(1))
    expect(adapter.applyChange).not.toHaveBeenCalled()
  })

  it('shows the failure of a snapshot and goes on', async () => {
    const { adapter } = createAdapter({
      presentSnapshot: vi.fn(async () => { throw new Error('document invalide') }),
    })
    const { session } = openSession(adapter)
    session.start()

    fromEditor(snapshot(0))

    await vi.waitFor(() => expect(session.getView()).toMatchObject({ error: 'document invalide', pending: false }))
  })

  it('loads a network project without listening to an editor', async () => {
    const { adapter } = createAdapter()
    const { session } = openSession(adapter, null, 'project-fixture')

    session.start()

    await vi.waitFor(() => expect(adapter.loadServerProject).toHaveBeenCalledWith('project-fixture'))
    expect(session.getView()).toMatchObject({ automaticSync: false, error: null })
    fromEditor(snapshot(0))
    expect(adapter.presentSnapshot).not.toHaveBeenCalled()
  })

  it('ignores every message after destruction', async () => {
    const { adapter } = createAdapter()
    const { session } = openSession(adapter)
    session.start()

    session.destroy()
    fromEditor(snapshot(0))
    session.returnToEditedPage()
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(adapter.presentSnapshot).not.toHaveBeenCalled()
    expect(posted.filter((message) => message.type === 'synchronize')).toHaveLength(0)
  })
})

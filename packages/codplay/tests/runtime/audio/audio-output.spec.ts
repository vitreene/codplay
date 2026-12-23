import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = () => void

/** A document probe: records the listeners the audio output registers on it. */
function fakeDocument() {
  const listeners = new Map<string, Set<Handler>>()
  return {
    listeners,
    addEventListener: (type: string, handler: Handler, capture: boolean) => {
      expect(capture).toBe(true)
      listeners.set(type, (listeners.get(type) ?? new Set()).add(handler))
    },
    removeEventListener: (type: string, handler: Handler) => { listeners.get(type)?.delete(handler) },
    /** Delivers one user gesture of the given type to every listener registered for it. */
    gesture: (type: string) => { for (const handler of [...(listeners.get(type) ?? [])]) handler() },
    registered: () => [...listeners].filter(([, handlers]) => handlers.size > 0).map(([type]) => type).sort(),
  }
}

/** Builds the audio context class a page would construct, starting in the given state. */
function fakeContextClass(initialState: AudioContextState) {
  const created: FakeContext[] = []
  class FakeContext {
    state = initialState
    resumed = 0
    private readonly handlers = new Set<Handler>()
    constructor() { created.push(this) }
    resume() { this.resumed += 1; return Promise.resolve() }
    addEventListener(_type: string, handler: Handler) { this.handlers.add(handler) }
    removeEventListener(_type: string, handler: Handler) { this.handlers.delete(handler) }
    /** The browser lets the context run and announces it. */
    run() { this.state = 'running'; for (const handler of [...this.handlers]) handler() }
  }
  return { FakeContext, created }
}

describe('shared audio context', () => {
  let document: ReturnType<typeof fakeDocument>

  beforeEach(() => {
    vi.resetModules()
    document = fakeDocument()
    vi.stubGlobal('document', document)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** Loads a fresh audio-output module, whose context is not created yet. */
  const loadAudioOutput = () => import('../../../src/runtime/audio/audio-output')

  it('creates the context once, on first use', async () => {
    const { FakeContext, created } = fakeContextClass('running')
    vi.stubGlobal('AudioContext', FakeContext)
    const { getAudioContext } = await loadAudioOutput()

    expect(created).toHaveLength(0)
    expect(getAudioContext()).toBe(getAudioContext())
    expect(created).toHaveLength(1)
  })

  it('resumes a context created suspended at the first user gesture, whatever the event', async () => {
    const { FakeContext, created } = fakeContextClass('suspended')
    vi.stubGlobal('AudioContext', FakeContext)
    const { getAudioContext } = await loadAudioOutput()
    getAudioContext()

    expect(document.registered()).toEqual(['click', 'keydown', 'touchend'])
    document.gesture('keydown')

    expect(created[0]!.resumed).toBe(1)
  })

  it('lets go of the gestures once the context runs', async () => {
    const { FakeContext, created } = fakeContextClass('suspended')
    vi.stubGlobal('AudioContext', FakeContext)
    const { getAudioContext } = await loadAudioOutput()
    getAudioContext()

    created[0]!.run()
    document.gesture('click')

    expect(document.registered()).toEqual([])
    expect(created[0]!.resumed).toBe(0)
  })

  it('keeps listening while the context still does not run', async () => {
    const { FakeContext, created } = fakeContextClass('suspended')
    vi.stubGlobal('AudioContext', FakeContext)
    const { getAudioContext } = await loadAudioOutput()
    getAudioContext()

    document.gesture('click')
    document.gesture('click')

    expect(created[0]!.resumed).toBe(2)
    expect(document.registered()).toEqual(['click', 'keydown', 'touchend'])
  })

  it('registers nothing for a context created running or supplied by a host', async () => {
    const running = fakeContextClass('running')
    vi.stubGlobal('AudioContext', running.FakeContext)
    const { getAudioContext } = await loadAudioOutput()
    getAudioContext()
    expect(document.registered()).toEqual([])

    vi.resetModules()
    const host = new (fakeContextClass('suspended').FakeContext)()
    const second = await loadAudioOutput()
    second.useAudioContext(host as unknown as AudioContext)

    expect(second.getAudioContext()).toBe(host)
    expect(document.registered()).toEqual([])
  })
})

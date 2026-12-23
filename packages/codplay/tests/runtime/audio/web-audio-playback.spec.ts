import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebAudioPlayback, type PlaybackContext } from '../../../src/runtime/components/sound'

/** A source node probe: records how it was started and stopped. */
function fakeSource() {
  const source = {
    buffer: null as unknown,
    playbackRate: { value: 1 },
    onended: null as null | (() => void),
    started: undefined as undefined | { when: number; offset: number; duration: number },
    stopped: false,
    connect: () => undefined,
    disconnect: () => undefined,
    start(when: number, offset: number, duration: number) { source.started = { when, offset, duration } },
    stop() { source.stopped = true },
  }
  return source
}

/**
 * An audio context whose clock the test moves, with every source it creates. A suspended
 * context runs only once the test sets `state.contextState`, as a browser does after a gesture.
 */
function fakeContext(initialState: AudioContextState = 'running') {
  const sources: ReturnType<typeof fakeSource>[] = []
  const gain = { gain: { value: 1 }, connect: () => undefined, disconnect: () => undefined }
  const state = { resumed: 0, contextState: initialState }
  const context = {
    currentTime: 0,
    destination: {},
    get state() { return state.contextState },
    createGain: () => gain,
    createBufferSource: () => { const source = fakeSource(); sources.push(source); return source },
    resume: () => { state.resumed += 1; return Promise.resolve() },
  }
  return { context: context as unknown as PlaybackContext & { currentTime: number }, sources, gain, state }
}

const buffer = { duration: 10 } as AudioBuffer

describe('WebAudioPlayback', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('starts at the held position and reads the position from the audio clock', () => {
    const { context, sources } = fakeContext()
    const playback = new WebAudioPlayback(context, buffer)

    playback.seekTo(2000)
    playback.play()
    context.currentTime = 1.5

    expect(sources[0]!.started).toEqual({ when: 0, offset: 2, duration: 8 })
    expect(playback.isPaused()).toBe(false)
    expect(playback.getCurrentTimeMs()).toBeCloseTo(3500, 6)
  })

  it('schedules the source at once on a suspended context, and the scene waits on the frozen audio clock', () => {
    const { context, sources, state } = fakeContext('suspended')
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()

    expect(state.resumed).toBe(1)
    expect(sources[0]!.started).toEqual({ when: 0, offset: 0, duration: 10 })
    expect(playback.isPaused()).toBe(false)
    expect(playback.getCurrentTimeMs()).toBe(0)
    state.contextState = 'running'
    context.currentTime = 0.5
    expect(playback.getCurrentTimeMs()).toBeCloseTo(500, 6)
  })

  it('keeps its source when the context runs within the grace period', () => {
    vi.useFakeTimers()
    const { context, sources, state } = fakeContext('suspended')
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()
    state.contextState = 'running'
    vi.advanceTimersByTime(5000)

    expect(sources[0]!.stopped).toBe(false)
    expect(playback.isPaused()).toBe(false)
    expect(playback.isAwaitingOutput()).toBe(false)
  })

  it('gives up after the grace period: drops the source and waits paused at its position', () => {
    vi.useFakeTimers()
    const { context, sources } = fakeContext('suspended')
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()
    vi.advanceTimersByTime(999)
    expect(playback.isPaused()).toBe(false)
    vi.advanceTimersByTime(1)

    expect(sources[0]!.stopped).toBe(true)
    expect(playback.isPaused()).toBe(true)
    expect(playback.isAwaitingOutput()).toBe(true)
    expect(playback.getCurrentTimeMs()).toBe(0)
  })

  it('after giving up, schedules nothing while the context is suspended, and joins where it was moved once it runs', () => {
    vi.useFakeTimers()
    const { context, sources, state } = fakeContext('suspended')
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()
    vi.advanceTimersByTime(1000)
    playback.seekTo(2000)
    playback.play()
    playback.seekTo(2500)
    playback.play()

    expect(sources).toHaveLength(1)
    expect(state.resumed).toBe(1)
    state.contextState = 'running'
    playback.play()

    expect(sources[1]!.started).toEqual({ when: 0, offset: 2.5, duration: 7.5 })
    expect(playback.isAwaitingOutput()).toBe(false)
  })

  it('drops the request when paused or stopped: no give-up later, and the context is asked again at the next play', () => {
    vi.useFakeTimers()
    const { context, state } = fakeContext('suspended')
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()
    playback.pause()
    vi.advanceTimersByTime(1000)
    expect(playback.isAwaitingOutput()).toBe(false)
    playback.play()
    playback.stopAt(0)
    vi.advanceTimersByTime(1000)
    expect(playback.isAwaitingOutput()).toBe(false)
    playback.play()

    expect(state.resumed).toBe(3)
  })

  it('holds its position when paused and never moves back on its own', () => {
    const { context, sources } = fakeContext()
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()
    context.currentTime = 2
    playback.pause()
    context.currentTime = 5

    expect(sources[0]!.stopped).toBe(true)
    expect(playback.isPaused()).toBe(true)
    expect(playback.getCurrentTimeMs()).toBe(2000)
  })

  it('restarts the source at a far seek while playing, and ignores a seek within tolerance', () => {
    const { context, sources } = fakeContext()
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()
    context.currentTime = 1
    playback.seekTo(1020)
    expect(sources).toHaveLength(1)
    playback.seekTo(7000)

    expect(sources).toHaveLength(2)
    expect(sources[0]!.stopped).toBe(true)
    expect(sources[1]!.started?.offset).toBe(7)
    expect(playback.getCurrentTimeMs()).toBe(7000)
  })

  it('follows the rate without moving the position', () => {
    const { context, sources } = fakeContext()
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()
    context.currentTime = 1
    playback.setRate(2)
    context.currentTime = 2

    expect(sources[0]!.playbackRate.value).toBe(2)
    expect(playback.getCurrentTimeMs()).toBeCloseTo(3000, 6)
  })

  it('stays within the playback window and ends the source at its end', () => {
    const { context, sources } = fakeContext()
    const playback = new WebAudioPlayback(context, buffer)

    playback.setPlaybackWindow(1000, 4000)
    playback.seekTo(0)
    expect(playback.getCurrentTimeMs()).toBe(1000)
    playback.play()
    expect(sources[0]!.started).toEqual({ when: 0, offset: 1, duration: 3 })

    sources[0]!.onended?.()
    expect(playback.isPaused()).toBe(true)
    expect(playback.getCurrentTimeMs()).toBe(4000)
  })

  it('holds the end of the sound after a natural end, without a stop event of its own counting as one', () => {
    const { context, sources } = fakeContext()
    const playback = new WebAudioPlayback(context, buffer)

    playback.play()
    playback.stopAt(3000)
    sources[0]!.onended?.()

    expect(playback.getCurrentTimeMs()).toBe(3000)
  })

  it('sets the gain from the transitioned volume, within 0 and 1', () => {
    const { context, gain } = fakeContext()
    const playback = new WebAudioPlayback(context, buffer)

    playback.applyTransition({ volume: 0.4 })
    expect(gain.gain.value).toBe(0.4)
    playback.applyTransition({ volume: 3 })
    expect(gain.gain.value).toBe(1)
  })

  it('starts its gain at the initial volume, full by default', () => {
    const half = fakeContext()
    new WebAudioPlayback(half.context, buffer, 0.5)
    expect(half.gain.gain.value).toBe(0.5)

    const full = fakeContext()
    new WebAudioPlayback(full.context, buffer)
    expect(full.gain.gain.value).toBe(1)
  })

  it('reports the duration of the decoded sound', () => {
    const { context } = fakeContext()
    expect(new WebAudioPlayback(context, buffer).getDurationMs()).toBe(10_000)
  })
})

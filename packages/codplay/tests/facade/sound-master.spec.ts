/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodPlay, type CodPlayInstance } from '../../src'
import { getAudioBuffer, releaseAudioBuffer, storeAudioBuffer, useAudioContext } from '../../src/runtime/audio'
import type { SceneDoc } from '../../src/scene/types'

const VOICE = '/owned-voice.mp3'
const MUSIC = '/owned-music.mp3'
const REPLY = '/owned-reply.mp3'

/** An audio source probe that records how it was started. */
function fakeSource() {
  const source = {
    buffer: null as unknown,
    playbackRate: { value: 1 },
    onended: null as null | (() => void),
    offset: -1,
    stopped: false,
    connect: () => undefined,
    disconnect: () => undefined,
    start(_when: number, offset: number) { source.offset = offset },
    stop() { source.stopped = true },
  }
  return source
}

/** An audio context whose clock the test moves; gains are recorded in creation order. */
function fakeAudio() {
  const sources: ReturnType<typeof fakeSource>[] = []
  const gains: { gain: { value: number }; disconnected: boolean }[] = []
  const context = {
    currentTime: 0,
    destination: {},
    state: 'running' as AudioContextState,
    decodeAudioData: async () => ({ duration: 1 }) as AudioBuffer,
    createGain: () => {
      const gain = { gain: { value: 1 }, disconnected: false, connect: () => undefined, disconnect: () => { gain.disconnected = true } }
      gains.push(gain)
      return gain
    },
    createBufferSource: () => { const source = fakeSource(); sources.push(source); return source },
    resume: () => Promise.resolve(),
  }
  return { context, sources, gains }
}

/** A voice that drives the clock, a music at its side, and a second master voice at half volume, declared by this test. */
function soundScene(): SceneDoc {
  return {
    id: 'sound-master',
    stories: {
      main: {
        id: 'main',
        listen: [{ on: 'play-voice' }, { on: 'play-music' }, { on: 'duck' }, { on: 'play-reply' }],
        persos: [
          {
            id: 'voice',
            type: 'sound',
            initial: { src: VOICE, sync: 'master' },
            actions: { 'play-voice': { broadcast: { type: 'START' } } },
          },
          {
            id: 'music',
            type: 'sound',
            initial: { src: MUSIC },
            actions: {
              'play-music': { broadcast: { type: 'START' } },
              duck: { broadcast: { transition: { volume: { to: 0.3, duration: 500 } } } },
            },
          },
          {
            id: 'reply',
            type: 'sound',
            initial: { src: REPLY, sync: 'master', volume: 0.5 },
            actions: { 'play-reply': { broadcast: { type: 'START' } } },
          },
        ],
      },
    },
  }
}

describe('sound perso through the public player', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
    releaseAudioBuffer(VOICE)
    releaseAudioBuffer(MUSIC)
    releaseAudioBuffer(REPLY)
  })

  /** Mounts the scene with a fake audio output and its sounds already decoded, or only the ones given. */
  function mount(decoded: readonly string[] = [VOICE, MUSIC, REPLY]) {
    const audio = fakeAudio()
    useAudioContext(audio.context as unknown as AudioContext)
    for (const url of decoded) storeAudioBuffer(url, { duration: url === MUSIC ? 60 : 20 } as AudioBuffer)
    codplay = new CodPlay({ frameScheduler: { request: () => 1, cancel: () => undefined }, pauseOnDocumentHidden: false, engine: { idle: false } })
    const build = codplay.build({ scene: soundScene() })
    if (!build.ok) throw new Error('Sound integration fixture did not compile')
    codplay.resources.register({
      loaded: [VOICE, MUSIC, REPLY],
      skipped: [],
      metadata: {
        [VOICE]: { type: 'audio-buffer', durationMs: 20_000 },
        [MUSIC]: { type: 'audio-buffer', durationMs: 60_000 },
        [REPLY]: { type: 'audio-buffer', durationMs: 20_000 },
      },
    })
    const root = document.createElement('div')
    document.body.appendChild(root)
    const instance = codplay.instances.create({ instanceId: 'sound-player', compiledScene: build.compiledScene, functions: build.functions, root })
    return { ...audio, instance, root }
  }

  /** Emits one declared command through the public journal. */
  const emit = (instance: CodPlayInstance, name: string) => instance.events.emit({ name }, { scope: 'story', storyId: 'main' })

  it('plays through the audio graph, without any media element', async () => {
    const { instance, root, sources } = mount()

    await instance.telco.play()
    await emit(instance, 'play-voice')

    expect(sources).toHaveLength(1)
    expect(root.querySelector('audio, video')).toBeNull()
  })

  it('lets the master voice drive the scene clock from the audio clock', async () => {
    const { instance, context } = mount()

    codplay!.engine.advance(0)
    await instance.telco.play()
    await emit(instance, 'play-voice')
    context.currentTime = 2
    codplay!.engine.advance(16)

    expect(instance.telco.getProgress().timelineMs).toBeCloseTo(2000, 0)
  })

  it('lowers a playing music by a broadcast carrying only a transition, leaving the voice at full volume', async () => {
    const { instance, context, gains } = mount()

    codplay!.engine.advance(0)
    await instance.telco.play()
    await emit(instance, 'play-voice')
    await emit(instance, 'play-music')
    await emit(instance, 'duck')
    context.currentTime = 1
    codplay!.engine.advance(1000)

    const [voiceGain, musicGain] = gains
    expect(voiceGain!.gain.value).toBe(1)
    expect(musicGain!.gain.value).toBeCloseTo(0.3, 6)
  })

  it('lets two master voices play together on the audio clock, the second one at its initial volume', async () => {
    const { instance, context, sources, gains } = mount()

    codplay!.engine.advance(0)
    await instance.telco.play()
    await emit(instance, 'play-voice')
    context.currentTime = 2
    codplay!.engine.advance(16)
    await emit(instance, 'play-reply')
    context.currentTime = 3
    codplay!.engine.advance(32)

    expect(sources).toHaveLength(2)
    expect(sources[0]!.stopped).toBe(false)
    expect(instance.telco.getProgress().timelineMs).toBeCloseTo(3000, 0)
    expect(gains[2]!.gain.value).toBe(0.5)
  })

  it('keeps a sound whose source was not prepared silent, while the scene runs on its own clock', async () => {
    const { instance, sources } = mount([MUSIC, REPLY])

    codplay!.engine.advance(0)
    await instance.telco.play()
    await emit(instance, 'play-voice')
    codplay!.engine.advance(500)

    expect(sources).toHaveLength(0)
    expect(instance.telco.getProgress().timelineMs).toBeGreaterThan(0)
  })

  it('stops the source and detaches the gain of a sound when the player is destroyed', async () => {
    const { instance, sources, gains } = mount()

    codplay!.engine.advance(0)
    await instance.telco.play()
    await emit(instance, 'play-voice')
    codplay!.destroy()
    codplay = undefined

    expect(sources[0]!.stopped).toBe(true)
    expect(gains[0]!.disconnected).toBe(true)
  })

  it('frees a decoded sound when the cache of the facade drops its URL', async () => {
    mount([])
    const url = 'data:audio/wav;base64,UklGRg=='
    const manifest = { entries: [{ url, type: 'audio-buffer', policy: { cache: 'default' } }] } as const

    const result = await codplay!.preload.load({ manifest })
    expect(result.ok).toBe(true)
    expect(getAudioBuffer(url)).toBeDefined()

    codplay!.preload.release([url])
    expect(getAudioBuffer(url)).toBeUndefined()
  })

  it('waits for the audio output at the start, then runs on its own clock and says why when the browser blocks it, and the sound joins once it runs', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    const { instance, context, sources } = mount()
    context.state = 'suspended'

    codplay!.engine.advance(0)
    await instance.telco.play()
    await emit(instance, 'play-voice')
    codplay!.engine.advance(100)
    codplay!.engine.advance(700)
    expect(sources).toHaveLength(1)
    expect(sources[0]!.offset).toBe(0)
    expect(instance.telco.getProgress().timelineMs).toBe(0)

    vi.advanceTimersByTime(1000)
    codplay!.engine.advance(1200)
    codplay!.engine.advance(1500)
    const blocked = () => log.mock.calls.filter(([line]) => String(line).includes('RUNTIME_SOUND_OUTPUT_BLOCKED'))
    expect(instance.telco.getProgress().timelineMs).toBeGreaterThan(0)
    expect(blocked()).toHaveLength(1)
    expect(String(blocked()[0]![0])).toMatch(/^\[warning\] RUNTIME_SOUND_OUTPUT_BLOCKED/)

    context.state = 'running'
    codplay!.engine.advance(1600)
    expect(sources).toHaveLength(2)
    const joinedAtMs = sources[1]!.offset * 1000
    expect(joinedAtMs).toBeGreaterThan(0)
    context.currentTime = 0.016
    codplay!.engine.advance(1616)

    expect(instance.telco.getProgress().timelineMs).toBeCloseTo(joinedAtMs + 16, 0)
    expect(blocked()).toHaveLength(1)
  })
})

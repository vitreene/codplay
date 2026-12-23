/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodPlay, type CodPlayInstance } from '../../src'
import { releaseAudioBuffer, storeAudioBuffer, useAudioContext } from '../../src/runtime/audio'
import type { SceneDoc } from '../../src/scene/types'

const VOICE = '/owned-voice.mp3'
const MUSIC = '/owned-music.mp3'

/** An audio source probe that records how it was started. */
function fakeSource() {
  const source = {
    buffer: null as unknown,
    playbackRate: { value: 1 },
    onended: null as null | (() => void),
    offset: -1,
    connect: () => undefined,
    disconnect: () => undefined,
    start(_when: number, offset: number) { source.offset = offset },
    stop: () => undefined,
  }
  return source
}

/** An audio context whose clock the test moves; gains are recorded in creation order. */
function fakeAudio() {
  const sources: ReturnType<typeof fakeSource>[] = []
  const gains: { gain: { value: number } }[] = []
  const context = {
    currentTime: 0,
    destination: {},
    state: 'running' as AudioContextState,
    createGain: () => { const gain = { gain: { value: 1 }, connect: () => undefined, disconnect: () => undefined }; gains.push(gain); return gain },
    createBufferSource: () => { const source = fakeSource(); sources.push(source); return source },
    resume: () => Promise.resolve(),
  }
  return { context, sources, gains }
}

/** A voice that drives the clock, and a music at its side, declared by this test. */
function soundScene(): SceneDoc {
  return {
    id: 'sound-master',
    stories: {
      main: {
        id: 'main',
        listen: [{ on: 'play-voice' }, { on: 'play-music' }, { on: 'duck' }],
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
  })

  /** Mounts the scene with a fake audio output and the two sounds already decoded. */
  function mount() {
    const audio = fakeAudio()
    useAudioContext(audio.context as unknown as AudioContext)
    storeAudioBuffer(VOICE, { duration: 20 } as AudioBuffer)
    storeAudioBuffer(MUSIC, { duration: 60 } as AudioBuffer)
    codplay = new CodPlay({ frameScheduler: { request: () => 1, cancel: () => undefined }, pauseOnDocumentHidden: false, engine: { idle: false } })
    const build = codplay.build({ scene: soundScene() })
    if (!build.ok) throw new Error('Sound integration fixture did not compile')
    codplay.resources.register({
      loaded: [VOICE, MUSIC],
      skipped: [],
      metadata: { [VOICE]: { type: 'audio-buffer', durationMs: 20_000 }, [MUSIC]: { type: 'audio-buffer', durationMs: 60_000 } },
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

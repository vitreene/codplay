import { describe, expect, it } from 'vitest'

import { createMediaSyncModuleService } from '../../../src/runtime/capabilities/media-sync'
import type { CompiledRecord, CompiledScene } from '../../../src/scene/compiled'
import type { SolvedScene } from '../../../src/runtime/player/pipeline'
import type { MediaComponentSurface, RuntimeComponentSurfaceResolver } from '../../../src/runtime/components'

/** One perso of the fixture: its type, initial declaration and the broadcasts it receives. */
type FixturePerso = Readonly<{
  id: string
  type: 'media' | 'sound'
  initial: CompiledRecord
  broadcasts: readonly Readonly<{ startAt: number; broadcast: CompiledRecord }>[]
}>

/** Compiles the declarations of the fixture persos into one story. */
function compiledScene(persos: readonly FixturePerso[]): CompiledScene {
  return {
    schemaVersion: 'codplay.v2.scene.v1',
    createdAt: '2026-12-23T00:00:00.000Z',
    scene: {
      id: 'sound-masters',
      stories: {
        main: {
          id: 'main',
          persos: persos.map((perso) => ({ id: perso.id, type: perso.type, initial: perso.initial, actions: {} })),
          listen: [],
          tracks: {},
        },
      },
      listen: [],
      tracks: {},
    },
    resources: { entries: [] },
    rootNodeIds: [],
    requirements: { components: ['media', 'sound'], services: [], modules: ['media-sync'], resources: [] },
    actionTargetIndex: {},
  }
}

/** The solved scene at one time: each perso carries the broadcasts already reached. */
function solvedAt(timeMs: number, scene: CompiledScene, persos: readonly FixturePerso[]): SolvedScene {
  return {
    scene,
    timeMs,
    sceneState: {},
    storyStates: { main: {} },
    persos: Object.fromEntries(persos.map((perso) => [`main:${perso.id}`, {
      key: `main:${perso.id}`,
      storyId: 'main',
      persoId: perso.id,
      type: perso.type,
      state: perso.initial,
      actions: perso.broadcasts.filter((entry) => entry.startAt <= timeMs).map((entry, index) => ({
        name: `${perso.id}-${index}`,
        startAt: entry.startAt,
        elapsedMs: timeMs - entry.startAt,
        trackId: 'main',
        trackOrder: 0,
        declarationPath: [index],
        action: { broadcast: entry.broadcast },
      })),
      placement: { kind: 'unspecified', mounted: false },
      moveIssues: [],
    }])),
    graph: { revision: 'test', rootPersoKeys: [], targetByPerso: {}, parentByPerso: {}, childrenByTarget: {}, childrenByParent: {} },
    moveIssues: [],
  }
}

/** A playback surface whose position the test moves, recording the calls it receives and the volumes it is given. */
function playbackProbe() {
  const state = { currentMs: 0, paused: true }
  const calls: string[] = []
  const volumes: number[] = []
  const surface: MediaComponentSurface = {
    seekTo: (value) => { calls.push(`seek:${value}`); state.currentMs = value },
    play: () => { calls.push('play'); state.paused = false },
    pause: () => { calls.push('pause'); state.paused = true },
    stopAt: (value) => { calls.push(`stop:${value}`); state.currentMs = value; state.paused = true },
    getCurrentTimeMs: () => state.currentMs,
    getDurationMs: () => 10_000,
    isPaused: () => state.paused,
    applyTransition: (values) => { if (values.volume !== undefined) volumes.push(values.volume) },
  }
  return { state, calls, volumes, surface }
}

/** A media-sync service over one probe per perso, presented paused at zero, then playing. */
function serviceFor(persos: readonly FixturePerso[]) {
  const scene = compiledScene(persos)
  const probes = Object.fromEntries(persos.map((perso) => [perso.id, playbackProbe()]))
  const surfaces: RuntimeComponentSurfaceResolver = {
    getSurface: <SurfaceId extends 'media'>(runtimeItemId: string, _surfaceId: SurfaceId) => probes[runtimeItemId.replace('main:', '')]?.surface,
  }
  const service = createMediaSyncModuleService({ playerId: 'sound-masters', compiledScene: scene, componentSurfaces: surfaces })
  const solved = (timeMs: number) => solvedAt(timeMs, scene, persos)
  const present = (timeMs: number, playbackState: 'playing' | 'paused' = 'playing') =>
    service.onScenePresented?.(solved(timeMs), playbackState)
  service.initializeScene?.(solved(0))
  return { service, probes, present, solved }
}

const start = (startAt: number) => ({ startAt, broadcast: { type: 'START' } })

describe('sound masters read the clock of the audio context', () => {
  it('lets two sound masters play together, the clock read on the latest one, then on the previous one when it ends', () => {
    const { service, probes, present } = serviceFor([
      { id: 'voice-a', type: 'sound', initial: { src: '/a.mp3', sync: 'master' }, broadcasts: [start(0)] },
      { id: 'voice-b', type: 'sound', initial: { src: '/b.mp3', sync: 'master' }, broadcasts: [start(1_000)] },
    ])
    present(0)
    probes['voice-a']!.state.currentMs = 1_000
    present(1_000)

    expect(probes['voice-a']!.calls).not.toContain('pause')
    expect(probes['voice-b']!.calls).toContain('play')

    probes['voice-a']!.state.currentMs = 1_200
    probes['voice-b']!.state.currentMs = 200
    expect(service.resolveTimelineMs?.(0)).toBe(1_200)

    // The latest voice reached its end: the previous one, still playing, gives the time.
    probes['voice-b']!.state.paused = true
    probes['voice-a']!.state.currentMs = 1_500
    expect(service.resolveTimelineMs?.(0)).toBe(1_500)
  })

  it('does not mix a media master with a sound master: the master that starts pauses the other', () => {
    const { probes, present } = serviceFor([
      { id: 'voice', type: 'sound', initial: { src: '/a.mp3', sync: 'master' }, broadcasts: [start(0)] },
      { id: 'film', type: 'media', initial: { src: '/film.mp4', sync: 'master' }, broadcasts: [start(1_000)] },
      { id: 'reply', type: 'sound', initial: { src: '/b.mp3', sync: 'master' }, broadcasts: [start(2_000)] },
    ])
    present(0)
    probes.voice!.state.currentMs = 1_000
    present(1_000)
    expect(probes.voice!.calls).toContain('pause')

    probes.film!.state.currentMs = 1_000
    present(2_000)
    expect(probes.film!.calls).toContain('pause')
    expect(probes.reply!.calls).toContain('play')
  })
})

describe('initial volume of a sound', () => {
  const ducking = { volume: { to: 0.2, duration: 1_000 } }

  it('starts a transition without from at the initial volume, and gives it back on a seek before any transition', () => {
    const { service, probes, present, solved } = serviceFor([
      { id: 'music', type: 'sound', initial: { src: '/m.mp3', volume: 0.5 }, broadcasts: [start(0), { startAt: 1_000, broadcast: { transition: ducking } }] },
    ])
    present(0)
    present(1_500)
    expect(probes.music!.volumes.at(-1)).toBeCloseTo(0.35)

    service.prepareSeek?.(solved(500)).commit()
    present(500, 'paused')
    expect(probes.music!.volumes.at(-1)).toBe(0.5)
  })

  it('keeps the full volume as the starting value of a sound without an initial volume', () => {
    const { probes, present } = serviceFor([
      { id: 'music', type: 'sound', initial: { src: '/m.mp3' }, broadcasts: [start(0), { startAt: 1_000, broadcast: { transition: ducking } }] },
    ])
    present(0)
    present(1_500)
    expect(probes.music!.volumes.at(-1)).toBeCloseTo(0.6)
  })
})

/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler, type CodPlayInstance } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/** Keeps frame advancement under test control. */
const MANUAL_SCHEDULER: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }
const VIDEO_SOURCE = '/media/movie.mp4'
const INTRO_MS = 1000
const OUTRO_MS = 4000

/** A video item at the root, or in a sequential capsule that holds two videos; `visible` hides the first one. */
function sceneWithVideo(options: { inCapsule?: boolean; visible?: boolean } = {}): EditorScene {
  const video = (id: string, parentId: string | null, order: string, visible: boolean): Item => ({
    id, type: 'video', parentId, order, visible, contentId: 'video-content', initialDecorId: `${id}-decor`,
    keyframes: parentId === null
      ? [
        { id: `${id}-in`, timeMs: INTRO_MS, decorId: `${id}-decor`, channel: 'pose' },
        { id: `${id}-out`, timeMs: OUTRO_MS, decorId: `${id}-out-decor`, channel: 'pose' },
      ]
      : [
        { id: `${id}-in`, timeMs: 0, decorId: `${id}-decor`, channel: 'pose', autoBound: 'intro' },
        { id: `${id}-out`, timeMs: 0, decorId: `${id}-out-decor`, channel: 'pose', autoBound: 'outro' },
      ],
  })
  const parentId = options.inCapsule ? 'cap' : null
  const decor = (id: string) => ({ id, offset: { translate: { x: 10, y: 10 }, width: 40, height: 20 } })
  return {
    id: 'video-playback',
    meta: { title: 'Video playback', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    decors: {
      'root-decor': { id: 'root-decor' },
      'cap-decor': { id: 'cap-decor' },
      'first-decor': decor('first-decor'), 'first-out-decor': { id: 'first-out-decor' },
      'second-decor': decor('second-decor'), 'second-out-decor': { id: 'second-out-decor' },
    },
    contents: { 'video-content': { id: 'video-content', type: 'video', source: VIDEO_SOURCE } },
    items: [
      ...(options.inCapsule ? [{
        id: 'cap', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'cap-decor',
        capsule: { kind: 'grille', distribution: { mode: 'sequential' } },
        keyframes: [
          { id: 'cap-in', timeMs: 1000, decorId: 'cap-decor', channel: 'pose' },
          { id: 'cap-out', timeMs: 4000, decorId: 'cap-decor', channel: 'pose' },
        ],
      } satisfies Item] : []),
      video('first', parentId, 'a', options.visible ?? true),
      ...(options.inCapsule ? [video('second', parentId, 'b', true)] : []),
    ],
    zones: {},
    markerTracks: {},
  }
}

describe('playback of a video item', () => {
  let owner: CodPlay | undefined
  let play: ReturnType<typeof vi.spyOn>
  let pause: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    // jsdom does not play media: the native calls are observed on the real nodes' prototype.
    play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
    pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
  })

  afterEach(() => {
    owner?.destroy()
    owner = undefined
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })

  /** Builds and mounts the scene on a real instance. */
  async function mount(scene: EditorScene) {
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL_SCHEDULER, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    owner.resources.register({ loaded: [VIDEO_SOURCE], skipped: [], metadata: { [VIDEO_SOURCE]: { type: 'video', durationMs: 10_000 } } })
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
    await instance.telco.seek(0)
    return { result, instance, root }
  }

  /** Absolute time of the manual engine clock, which `engine.advance` takes. */
  let clockMs = 0

  /** Starts the playback; one position starts the engine clock, the next one starts this playback. */
  async function startPlaying(instance: CodPlayInstance): Promise<void> {
    clockMs = 0
    owner!.engine.advance(clockMs)
    await instance.telco.play()
    owner!.engine.advance(clockMs)
  }

  /** Lets `durationMs` of a started playback go by, checking that the time really advanced. */
  function advanceBy(instance: CodPlayInstance, durationMs: number): void {
    const from = instance.telco.getProgress().timelineMs
    clockMs += durationMs
    owner!.engine.advance(clockMs)
    expect(instance.telco.getProgress().timelineMs).toBe(from + durationMs)
  }

  /** Names of the broadcasts of the video persos with their start, in runtime time. */
  function broadcasts(result: Awaited<ReturnType<typeof mount>>['result'], persoId: string) {
    const story = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!
    const actions = story.persos.find((perso) => perso.id === persoId)!.actions as Record<string, { broadcast?: { type: string } }>
    return (story.eventimes ?? [])
      .filter((event) => actions[event.name]?.broadcast !== undefined)
      .map((event) => [actions[event.name]!.broadcast!.type, event.startAt] as const)
  }

  it('starts at its intro and stops at its outro, where the editor places them', async () => {
    const { result } = await mount(sceneWithVideo())
    expect(broadcasts(result, 'first')).toEqual([['START', INTRO_MS + result.preRollMs], ['STOP', OUTRO_MS + result.preRollMs]])
  })

  it('plays between its bounds only, from the first image', async () => {
    const { instance, root, result } = await mount(sceneWithVideo())
    const video = root.querySelector('video')!
    await instance.telco.seek(INTRO_MS + result.preRollMs - 500)
    await startPlaying(instance)
    advanceBy(instance, 400)
    expect(play).not.toHaveBeenCalled()
    advanceBy(instance, 400)
    expect(play).toHaveBeenCalled()
    expect(video.currentTime).toBeLessThan(0.5)

    pause.mockClear()
    advanceBy(instance, OUTRO_MS - INTRO_MS)
    expect(pause).toHaveBeenCalled()
    expect(video.currentTime).toBe(0)
  })

  it('shows the instant of the video that Seek lands on, and the first image again at 0', async () => {
    const { instance, root, result } = await mount(sceneWithVideo())
    const video = root.querySelector('video')!
    await instance.telco.seek(INTRO_MS + result.preRollMs + 2000)
    await startPlaying(instance)
    advanceBy(instance, 0)
    expect(video.currentTime).toBeCloseTo(2, 1)
    await instance.telco.seek(0)
    expect(video.currentTime).toBe(0)
  })

  it('uses the intro and the outro that its capsule distributes, not the stored ones', async () => {
    const { result } = await mount(sceneWithVideo({ inCapsule: true }))
    // The capsule shares 1000 → 4000 between two videos.
    expect(broadcasts(result, 'first')).toEqual([['START', 1000 + result.preRollMs], ['STOP', 2500 + result.preRollMs]])
    expect(broadcasts(result, 'second')).toEqual([['START', 2500 + result.preRollMs], ['STOP', 4000 + result.preRollMs]])
  })

  it('is absent, so silent, while the item is hidden', async () => {
    const { result, root } = await mount(sceneWithVideo({ inCapsule: true, visible: false }))
    expect(result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.some((perso) => perso.id === 'first')).toBe(false)
    expect(root.querySelectorAll('video')).toHaveLength(1)
    expect(broadcasts(result, 'second')).toEqual([['START', 1000 + result.preRollMs], ['STOP', 4000 + result.preRollMs]])
  })
})

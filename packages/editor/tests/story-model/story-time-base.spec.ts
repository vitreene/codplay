/** @vitest-environment jsdom */

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorCoordinationBridge } from '../../src/app/bridges/editor-coordination-bridge'
import { createScenePlayerBridge } from '../../src/app/bridges/scene-player-bridge'
import { EditorPlayerCommandFacade } from '../../src/app/commands/editor-player-command-facade'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { editedTimeBase } from '../../src/story-model/edited-story'
import { storyScene } from './story-scene-fixture'

/** The intro and the outro of an item, locked at the given times of its story. */
function bounds(id: string, introMs: number, outroMs: number): Item['keyframes'] {
  return [
    { id: `${id}-in`, timeMs: introMs, channel: 'pose', decorId: 'decor' },
    { id: `${id}-out`, timeMs: outroMs, channel: 'pose', decorId: 'decor' },
  ]
}

/** Story 1 from 1 s to 4 s of the scene; story 2, in a block of story 1, from 0.5 s to 1.5 s of story 1. */
function scene(): EditorScene {
  const base = storyScene()
  return {
    ...base,
    items: base.items.map((entry) => entry.id === 'block-1'
      ? { ...entry, keyframes: bounds('block-1', 1000, 4000) }
      : entry.id === 'block-2' ? { ...entry, keyframes: bounds('block-2', 500, 1500) } : entry),
  }
}

describe('the time base of the edited story', () => {
  it('is the scene time of the story\'s zero and its duration, null when no story is edited', () => {
    expect(editedTimeBase(scene(), 'scene-layout')).toEqual({ startMs: 0, durationMs: 5000 })
    expect(editedTimeBase(scene(), 'story-1')).toEqual({ startMs: 1000, durationMs: 3000 })
    expect(editedTimeBase(scene(), 'story-2')).toEqual({ startMs: 1500, durationMs: 1000 })
    expect(editedTimeBase(scene(), null)).toBeNull()
    expect(editedTimeBase(scene(), 'nowhere')).toBeNull()
    const { stories: _stories, ...before } = scene()
    expect(editedTimeBase(before, 'story-1')).toBeNull()
  })
})

describe('the player follows the time base of the edited story, through the real scene bridge', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let coordination: EditorCoordinationBridge | undefined
  let bridge: { destroy(): void } | undefined
  const originalResizeObserver = globalThis.ResizeObserver

  beforeAll(() => {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
  })
  afterEach(() => {
    bridge?.destroy()
    coordination?.destroy()
    actor?.stop()
    document.body.replaceChildren()
    bridge = coordination = actor = undefined
    globalThis.ResizeObserver = originalResizeObserver
  })

  /** A scene bridge on the fixture, once its instance is published. */
  async function mount() {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const root = document.createElement('div')
    root.style.width = '800px'
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
    document.body.append(root)
    bridge = createScenePlayerBridge(root, actor, coordination)
    await turns(32)
    return root
  }
  const turns = async (count: number): Promise<void> => {
    for (let index = 0; index < count; index += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }

  it('counts the author time from the zero of the story that is edited', async () => {
    await mount()
    expect(actor!.getSnapshot().context.editedStoryId).toBe('story-1')

    actor!.send({ type: 'SEEK', timelineMs: 200 })
    await turns(32)
    const inStory1 = coordination!.transport.getProgress()!
    expect(inStory1.timelineMs).toBeCloseTo(200, 0)
    // The player is past 1 s of the scene: the story starts there.
    expect(inStory1.playerTimeMs).toBeGreaterThan(1000)

    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    await turns(32)
    // The head went back to the zero of the new story, which starts 1.5 s into the scene.
    const atZero = coordination!.transport.getProgress()!
    expect(atZero.timelineMs).toBeCloseTo(0, 0)

    actor!.send({ type: 'SEEK', timelineMs: 200 })
    await turns(32)
    const inStory2 = coordination!.transport.getProgress()!
    expect(inStory2.timelineMs).toBeCloseTo(200, 0)
    expect(inStory2.playerTimeMs - inStory1.playerTimeMs).toBeCloseTo(500, -1)
  })

  it('shows the scene at the scene time that the author time of the edited story stands for', async () => {
    await mount()
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-1' })
    actor!.send({ type: 'SEEK', timelineMs: 0 })
    await turns(32)
    const atStart = coordination!.transport.getProgress()!
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'scene-layout' })
    await turns(32)
    actor!.send({ type: 'SEEK', timelineMs: 0 })
    await turns(32)
    const layoutStart = coordination!.transport.getProgress()!
    // The same author time 0 is the player time of the scene's zero in the layout, and 1 s later in story 1.
    expect(atStart.playerTimeMs - layoutStart.playerTimeMs).toBeCloseTo(1000, -1)
  })

  it('puts the class of the edited story on the scene host, for the veils of its context, and takes it off', async () => {
    const host = await mount()
    const editClasses = () => [...host.classList].filter((name) => name.startsWith('editor-edit-'))
    expect(editClasses()).toEqual(['editor-edit-story-1'])

    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    expect(editClasses()).toEqual(['editor-edit-story-2'])

    bridge!.destroy()
    bridge = undefined
    expect(editClasses()).toEqual([])
  })
})

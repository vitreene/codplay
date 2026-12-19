/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { CodPlay } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'
import { endReferenceOf, followTimeReferences } from '../../src/story-model/time-references'
import { validateStories } from '../../src/story-model/story-validation'
import { item, storyScene } from './story-scene-fixture'

/** The intro and the outro of an item, locked at the given times of its story. */
function bounds(id: string, introMs: number, outroMs: number): Item['keyframes'] {
  return [
    { id: `${id}-in`, timeMs: introMs, channel: 'pose', decorId: 'decor' },
    { id: `${id}-out`, timeMs: outroMs, channel: 'pose', decorId: 'decor' },
  ]
}

/** Two blocks of the layout: `block-a` shows Story 1 from 0 to 2 s, `block-b` shows Story 2 from 3 s to 5 s. */
function twoBlocksScene(): EditorScene {
  const base = storyScene()
  return {
    ...base,
    meta: { ...base.meta, durationMs: 8000 },
    items: [
      item({ id: 'block-a', type: 'story', storyId: 'scene-layout', order: 'a', storyBlock: { storyId: 'story-1' }, keyframes: bounds('block-a', 0, 2000) }),
      item({ id: 'block-b', type: 'story', storyId: 'scene-layout', order: 'b', storyBlock: { storyId: 'story-2' }, keyframes: [...bounds('block-b', 3000, 5000), { id: 'block-b-mid', timeMs: 4000, channel: 'decor', decorId: 'decor' }] }),
      item({ id: 'text-1', type: 'text', storyId: 'story-1', order: 'a', contentId: 'content' }),
      item({ id: 'text-2', type: 'text', storyId: 'story-2', order: 'a', contentId: 'content', keyframes: bounds('text-2', 500, 1500) }),
    ],
  }
}

describe('a story instance that starts at the end of another', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy(); actor?.stop(); actor = actions = undefined })

  function started(scene = twoBlocksScene()) {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene })
    actor.send({ type: 'EDITED_STORY_SET', storyId: 'scene-layout' })
    actions = new EditorActionsFacade(actor)
    return actions
  }
  const scene = () => actor!.getSnapshot().context.scene!
  const timesOf = (id: string) => scene().items.find((entry) => entry.id === id)!.keyframes.map((keyframe) => keyframe.timeMs).sort((left, right) => left - right)
  const link = (facade: EditorActionsFacade) => facade.runCommand({ name: 'attachReferenceToKeyframe', args: { itemId: 'block-b', keyframeId: 'block-b-in', referenceId: endReferenceOf('block-a') } })

  it('takes the end of the other as its intro and keeps its duration', () => {
    link(started())
    expect(actor!.getSnapshot().context.failure).toBeNull()
    expect(timesOf('block-b')).toEqual([2000, 3000, 4000])
    expect(validateStories(scene())).toEqual([])
  })

  it('follows the end when it moves, and the chain after it', () => {
    const facade = started()
    link(facade)
    facade.runCommand({ name: 'moveKeyframe', args: { itemId: 'block-a', keyframeId: 'block-a-out', timeMs: 2500 } })
    expect(timesOf('block-b')).toEqual([2500, 3500, 4500])
  })

  it('stays where it is once detached', () => {
    const facade = started()
    link(facade)
    facade.runCommand({ name: 'detachReferenceFromKeyframe', args: { itemId: 'block-b', keyframeId: 'block-b-in' } })
    facade.runCommand({ name: 'moveKeyframe', args: { itemId: 'block-a', keyframeId: 'block-a-out', timeMs: 2500 } })
    expect(timesOf('block-b')).toEqual([2000, 3000, 4000])
  })

  it('writes the start of the instance at the end of the other in the compiled scene', () => {
    link(started())
    const result = buildSceneDocV2(scene())
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const dates = Object.values(result.sceneDoc.stories).flatMap((story) => story.eventimes ?? []) as Array<{ name: string; startAt: number; events?: Array<{ name: string; startAt: number }> }>
    const rootOf = (name: string) => dates.find((event) => event.name === name)!
    const endOf = (name: string) => rootOf(name).startAt + rootOf(name).events!.find((event) => event.name === `${name.replace(':start', '')}:end`)!.startAt
    // The root of an instance is its player zero: the intro of its block less the lead of its own transition.
    const introOfBlockB = scene().items.find((entry) => entry.id === 'block-b')!.keyframes.find((keyframe) => keyframe.id === 'block-b-in')!.timeMs
    expect(introOfBlockB).toBe(endOf('story-1:start') - result.preRollMs)
    expect(rootOf('story-2:start').startAt).toBeLessThanOrEqual(endOf('story-1:start'))
  })

  it('refuses a chain that comes back to its own end', () => {
    const facade = started()
    link(facade)
    expect(actor!.getSnapshot().context.failure).toBeNull()
    facade.runCommand({ name: 'attachReferenceToKeyframe', args: { itemId: 'block-a', keyframeId: 'block-a-in', referenceId: endReferenceOf('block-b') } })
    expect(actor!.getSnapshot().context.failure?.message).toContain('propre fin')
  })

  it('refuses the end of a block that is not a story block', () => {
    const facade = started()
    facade.runCommand({ name: 'attachReferenceToKeyframe', args: { itemId: 'block-b', keyframeId: 'block-b-in', referenceId: endReferenceOf('text-1') } })
    expect(actor!.getSnapshot().context.failure?.message).toContain('absent')
  })

  it('starts a story at the end of another from the graph, and releases it', () => {
    const facade = started()
    facade.startStoryAtEndOf('story-2', 'story-1')
    expect(timesOf('block-b')).toEqual([2000, 3000, 4000])
    facade.releaseStoryStart('story-2')
    facade.runCommand({ name: 'moveKeyframe', args: { itemId: 'block-a', keyframeId: 'block-a-out', timeMs: 2500 } })
    expect(timesOf('block-b')).toEqual([2000, 3000, 4000])
  })

  it('does not send a link the document would refuse', () => {
    const facade = started()
    facade.startStoryAtEndOf('story-2', 'story-1')
    facade.startStoryAtEndOf('story-1', 'story-2')
    expect(actor!.getSnapshot().context.failure).toBeNull()
    expect(timesOf('block-a')).toEqual([0, 2000])
  })

  it('plays the linked story from the end of the other, in the real runtime, in play order and after a seek back', async () => {
    const base = twoBlocksScene()
    const linked = followTimeReferences({
      ...base,
      items: base.items.map((entry) => entry.id === 'block-b'
        ? { ...entry, keyframes: entry.keyframes.map((keyframe) => keyframe.id === 'block-b-in' ? { ...keyframe, referenceId: endReferenceOf('block-a') } : keyframe) }
        : entry),
    })
    const result = buildSceneDocV2(linked)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: linked.id, ...compiled, root })
    const opacityOf = (id: string) => {
      const node = root.querySelector<HTMLElement>(`[data-item-id="${EDITOR_V2_STORY_ID}:${id}"]`)
      return node === null ? null : Number(getComputedStyle(node).opacity || 1)
    }
    const at = async (sceneMs: number) => { await instance.telco.seek(sceneMs + result.preRollMs) }

    // Story 2 starts at 2 s, the end of story 1 (not at 3 s): its text (0.5 s to 1.5 s into it) shows from 2.5 s to 3.5 s.
    await at(1500)
    expect(opacityOf('block-b')).toBe(0)
    await at(2700)
    expect(opacityOf('block-b')).toBe(1)
    expect(opacityOf('text-2')).toBe(1)
    await at(3900)
    expect(opacityOf('text-2')).toBe(0)
    await at(2700)
    expect(opacityOf('text-2')).toBe(1)
    await at(4500)
    expect(opacityOf('block-b')).toBe(0)
    owner.destroy()
    document.body.replaceChildren()
  })

  it('keeps a story that is a child of a block from following another: it takes its start and end from that block', () => {
    const base = storyScene()
    const nested: EditorScene = {
      ...base,
      meta: { ...base.meta, durationMs: 8000 },
      stories: { ...base.stories, 'story-3': { id: 'story-3', label: 'Story 3' } },
      items: [
        item({ id: 'block-a', type: 'story', storyId: 'scene-layout', order: 'a', storyBlock: { storyId: 'story-3' }, keyframes: bounds('block-a', 0, 2000) }),
        item({ id: 'block-1', type: 'story', storyId: 'scene-layout', order: 'b', storyBlock: { storyId: 'story-1' }, keyframes: bounds('block-1', 3000, 6000) }),
        item({ id: 'block-2', type: 'story', storyId: 'story-1', order: 'a', storyBlock: { storyId: 'story-2' }, keyframes: bounds('block-2', 500, 1500) }),
      ],
    }
    const facade = started(nested)
    // The child follows nothing, and no story follows its end, from the graph; the command itself is refused as well.
    facade.startStoryAtEndOf('story-2', 'story-3')
    facade.startStoryAtEndOf('story-3', 'story-2')
    expect(actor!.getSnapshot().context.failure).toBeNull()
    expect(timesOf('block-2')).toEqual([500, 1500])
    facade.runCommand({ name: 'attachReferenceToKeyframe', args: { itemId: 'block-2', keyframeId: 'block-2-in', referenceId: endReferenceOf('block-a') } })
    expect(actor!.getSnapshot().context.failure?.message).toContain('seules les stories montrées par le layout se suivent')
  })
})

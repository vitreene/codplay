import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { buildSceneDocV2 } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import type { Command } from '../../src/app/controller/types'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { isKeyframeAvailable, resolveSceneBounds, withAvailableKeyframes } from '../../src/scene-bounds/scene-bounds'

/**
 * A grid capsule locked from 2 s to 4 s, and a root block locked from 0 to 6 s with three
 * intermediate keyframes: a free one at 1 s, one tied to a marker at 3 s, another at 5 s.
 */
function scene(): EditorScene {
  const capsule: Item = {
    id: 'cap', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'cap-decor',
    capsule: { kind: 'grille', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 } },
    keyframes: [
      { id: 'cap-in', timeMs: 2000, decorId: 'cap-decor', channel: 'pose' },
      { id: 'cap-out', timeMs: 4000, decorId: 'cap-out-decor', channel: 'pose' },
    ],
  }
  const block: Item = {
    id: 'block', type: 'bloc', parentId: null, order: 'b', visible: true, contentId: null, initialDecorId: 'block-decor',
    keyframes: [
      { id: 'in', timeMs: 0, decorId: 'block-decor', channel: 'pose' },
      { id: 'free', timeMs: 1000, decorId: 'free-decor', channel: 'pose' },
      { id: 'marked', timeMs: 3000, decorId: 'marked-decor', channel: 'pose', referenceId: 'm3' },
      { id: 'late', timeMs: 5000, decorId: 'late-decor', channel: 'decor', referenceId: 'm5' },
      { id: 'out', timeMs: 6000, decorId: 'out-decor', channel: 'pose' },
    ],
  }
  return {
    id: 'window-keyframes',
    meta: { title: 'Fenêtre', durationMs: 6000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    decors: Object.fromEntries(['root-decor', 'cap-decor', 'cap-out-decor', 'block-decor', 'free-decor', 'marked-decor', 'late-decor', 'out-decor']
      .map((id) => [id, { id, ...(id === 'late-decor' ? { style: { 'background-color': 'red' } } : {}) }])),
    contents: {},
    items: [capsule, block],
    zones: {},
    markerTracks: {
      track: { id: 'track', label: 'Repères', visible: true, markers: [{ id: 'm3', timeMs: 3000, label: 'trois' }, { id: 'm5', timeMs: 5000, label: 'cinq' }] },
    },
  }
}

/** Controller loaded with `document`. */
function actorWith(document: EditorScene) {
  const actor = createActor(controllerMachine).start()
  actor.send({ type: 'SCENE_LOADED', scene: document })
  return actor
}

/** Applies one document transaction through the controller and returns the new document. */
function run(actor: ReturnType<typeof actorWith>, commands: Command[]): EditorScene {
  actor.send({ type: 'RUN_TRANSACTION', commands })
  return actor.getSnapshot().context.scene!
}

/** Keyframe times of one item, by keyframe id. */
function timesOf(document: EditorScene, itemId: string): Record<string, number> {
  return Object.fromEntries(document.items.find((item) => item.id === itemId)!.keyframes.map((keyframe) => [keyframe.id, keyframe.timeMs]))
}

/** Position of an instant in an item's resolved window, from 0 (intro) to 1 (outro). */
function relativeIn(document: EditorScene, itemId: string, timeMs: number): number {
  const node = resolveSceneBounds(document).nodes.get(itemId)!
  return (timeMs - node.intro.timeMs) / (node.outro.timeMs - node.intro.timeMs)
}

describe('keyframes of a recomputed window (B-9)', () => {
  it('keeps the relative position of a free keyframe when the item enters a capsule', () => {
    const before = scene()
    const after = run(actorWith(before), [{ name: 'attachItem', args: { itemId: 'block', parentId: 'cap' } }])

    const times = timesOf(after, 'block')
    expect(relativeIn(after, 'block', times.free!)).toBeCloseTo(relativeIn(before, 'block', 1000), 9)
    expect(times.free).not.toBe(1000)
  })

  it('keeps the instant of a keyframe tied to a marker, unavailable once outside the window', () => {
    const after = run(actorWith(scene()), [{ name: 'attachItem', args: { itemId: 'block', parentId: 'cap' } }])
    const block = after.items.find((item) => item.id === 'block')!
    const keyframe = (id: string) => block.keyframes.find((candidate) => candidate.id === id)!

    expect(timesOf(after, 'block')).toMatchObject({ marked: 3000, late: 5000 })
    // The capsule window ends before 5 s: that keyframe stays in the document, outside the build.
    expect(isKeyframeAvailable(after, block, keyframe('marked'))).toBe(true)
    expect(isKeyframeAvailable(after, block, keyframe('late'))).toBe(false)
    expect(withAvailableKeyframes(after).items.find((item) => item.id === 'block')!.keyframes.map((candidate) => candidate.id))
      .not.toContain('late')
    expect(buildSceneDocV2(after).ok).toBe(true)
  })

  it('makes an unavailable keyframe available again once the window covers it', () => {
    const actor = actorWith(scene())
    run(actor, [{ name: 'attachItem', args: { itemId: 'block', parentId: 'cap' } }])
    // Moving the capsule's exit widens its window: its children are redistributed.
    const widened = run(actor, [{ name: 'moveKeyframe', args: { itemId: 'cap', keyframeId: 'cap-out', timeMs: 5500 } }])
    const block = widened.items.find((item) => item.id === 'block')!

    expect(isKeyframeAvailable(widened, block, block.keyframes.find((keyframe) => keyframe.id === 'late')!)).toBe(true)
  })

  it('moves the free keyframes of the children a capsule redistributes', () => {
    const actor = actorWith(scene())
    const inside = run(actor, [{ name: 'attachItem', args: { itemId: 'block', parentId: 'cap' } }])
    const relative = relativeIn(inside, 'block', timesOf(inside, 'block').free!)

    const moved = run(actor, [{ name: 'moveKeyframe', args: { itemId: 'cap', keyframeId: 'cap-out', timeMs: 5500 } }])

    expect(relativeIn(moved, 'block', timesOf(moved, 'block').free!)).toBeCloseTo(relative, 9)
    expect(timesOf(moved, 'block').marked).toBe(3000)
  })

  it('moves nothing else when the author moves a locked bound of the item', () => {
    const moved = run(actorWith(scene()), [{ name: 'moveKeyframe', args: { itemId: 'block', keyframeId: 'out', timeMs: 5800 } }])

    expect(timesOf(moved, 'block')).toMatchObject({ in: 0, free: 1000, marked: 3000, late: 5000, out: 5800 })
  })
})

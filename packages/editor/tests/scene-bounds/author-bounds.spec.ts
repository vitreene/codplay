import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { buildSceneDocV2 } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import type { CapsuleDef, EditorScene, Item, Keyframe } from '../../src/app/commands/types'
import { resolveSceneBounds } from '../../src/scene-bounds/scene-bounds'

/** Pose keyframe dressed by the shared decor. */
function pose(id: string, timeMs: number, autoBound?: Keyframe['autoBound']): Keyframe {
  return { id, timeMs, decorId: 'decor', channel: 'pose', ...(autoBound === undefined ? {} : { autoBound }) }
}

/** Block with the given keyframes. */
function block(id: string, parentId: string | null, order: string, keyframes: Keyframe[] = []): Item {
  return { id, type: 'bloc', parentId, order, visible: true, contentId: null, initialDecorId: 'decor', keyframes }
}

/** A grid capsule from `startMs` to `endMs`, with the given distribution and other items. */
function sceneWith(items: Item[], distribution: CapsuleDef['distribution'], [startMs, endMs] = [0, 5000]): EditorScene {
  return {
    id: 'author-bounds',
    meta: { title: 'Bounds', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    decors: { 'root-decor': { id: 'root-decor' }, decor: { id: 'decor' } },
    contents: {},
    items: [{ ...block('cap', null, 'a', [pose('cap-in', startMs!), pose('cap-out', endMs!)]), type: 'capsule', capsule: { kind: 'grille', distribution } }, ...items],
    zones: {},
    markerTracks: {},
  }
}

/** Intro and outro instants of one item. */
function boundsOf(scene: EditorScene, id: string): number[] {
  const node = resolveSceneBounds(scene).nodes.get(id)!
  return [node.intro.timeMs, node.outro.timeMs]
}

const TOGETHER = { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 } as const

describe('intro and outro — the only time references of the author', () => {
  it('keeps the children between the capsule bounds and divides its interval by its distribution', () => {
    const children = ['a', 'b'].map((id, index) => block(id, 'cap', `m${index}`))
    expect(['a', 'b'].map((id) => boundsOf(sceneWith(children, TOGETHER), id))).toEqual([[0, 5000], [0, 5000]])
    expect(['a', 'b'].map((id) => boundsOf(sceneWith(children, { mode: 'sequential' }), id))).toEqual([[0, 2500], [2500, 5000]])
    expect(['a', 'b'].map((id) => boundsOf(sceneWith(children, { mode: 'sequential' }, [1000, 4000]), id))).toEqual([[1000, 2500], [2500, 4000]])
    expect(['a', 'b'].map((id) => boundsOf(sceneWith(children, { mode: 'stagger', staggerInMs: 500, staggerOutMs: 400 }), id)))
      .toEqual([[0, 4600], [500, 5000]])
  })

  it('moves no keyframe when an item of the same span enters, leaves and enters again', () => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneWith([block('a', null, 'b', [pose('in', 0), pose('early', 100), pose('late', 1900), pose('out', 5000)])], TOGETHER) })
    for (const parentId of ['cap', null, 'cap']) {
      actor.send({ type: 'RUN_TRANSACTION', commands: [{ name: 'attachItem', args: { itemId: 'a', parentId } }] })
      const scene = actor.getSnapshot().context.scene!
      expect(scene.items.find((item) => item.id === 'a')!.keyframes.map((keyframe) => keyframe.timeMs)).toEqual([0, 100, 1900, 5000])
      expect(buildSceneDocV2(scene).ok).toBe(true)
    }
    actor.stop()
  })

  it('resolves the stored linked instants again on load, and in the Builder', () => {
    const stored = sceneWith([block('a', 'cap', 'm', [pose('in', -300, 'intro'), pose('out', 5300, 'outro')])], TOGETHER)
    expect(buildSceneDocV2(stored).ok).toBe(true)

    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: stored })
    expect(actor.getSnapshot().context.scene!.items[1]!.keyframes.map((keyframe) => keyframe.timeMs)).toEqual([0, 5000])
    actor.stop()
  })

  it('refuses a negative instant that is not a projection', () => {
    const result = buildSceneDocV2(sceneWith([block('a', null, 'b', [pose('in', -10), pose('out', 2000)])], TOGETHER))
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('EDITOR_V2_KEYFRAME_TIME_INVALID')
  })
})

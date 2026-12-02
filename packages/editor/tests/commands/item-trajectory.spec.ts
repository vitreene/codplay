import { describe, expect, it } from 'vitest'
import { itemHasTrajectory, removeTrajectoryCommands } from '../../src/app/commands/item-trajectory'
import { transaction } from '../../src/app/commands/facade'
import type { Decor, EditorScene, Item, Keyframe } from '../../src/app/commands/types'

/** A scene of its own: one item `mover` and, when asked, another item `other` that shares a decor with it. */
function sceneWith(decors: Record<string, Decor>, keyframes: Keyframe[], extraItems: Item[] = []): EditorScene {
  return {
    id: 'trajectory',
    meta: { title: 'Trajectory', durationMs: 4_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    decors: { root: { id: 'root' }, start: { id: 'start' }, ...decors },
    contents: {},
    items: [{ id: 'mover', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'start', keyframes }, ...extraItems],
    zones: {},
    markerTracks: {},
  }
}

const poseKf = (id: string, timeMs: number, decorId: string): Keyframe => ({ id, timeMs, decorId, channel: 'pose' })
const run = (scene: EditorScene, itemId = 'mover') => transaction(scene, removeTrajectoryCommands(scene, itemId))

describe('trajectory of an item', () => {
  it('is none for an item with one pose, or whose poses are at the same place', () => {
    const one = sceneWith({ a: { id: 'a', offset: { translate: { x: 10, y: 20 } } } }, [poseKf('k1', 0, 'a')])
    expect(itemHasTrajectory(one, one.items[0]!)).toBe(false)
    const still = sceneWith(
      { a: { id: 'a', offset: { translate: { x: 10, y: 20 }, width: 30 } }, b: { id: 'b', offset: { width: 50 } } },
      [poseKf('k1', 0, 'a'), poseKf('k2', 1_000, 'b')],
    )
    // The second pose sets no position: it keeps the first one, so only its size moves.
    expect(itemHasTrajectory(still, still.items[0]!)).toBe(false)
    expect(removeTrajectoryCommands(still, 'mover')).toEqual([])
  })

  it('is none for an item no pose places, as one the capsule places', () => {
    const placed = sceneWith({ a: { id: 'a', cell: { row: 1, col: 1 } }, b: { id: 'b', cell: { row: 1, col: 2 } } }, [poseKf('k1', 0, 'a'), poseKf('k2', 1_000, 'b')])
    expect(itemHasTrajectory(placed, placed.items[0]!)).toBe(false)
  })

  it('exists when two poses are at different places, even a tiny distance apart', () => {
    const tiny = sceneWith(
      { a: { id: 'a', offset: { translate: { x: 10, y: 20 } } }, b: { id: 'b', offset: { translate: { x: 10.2, y: 20 } } } },
      [poseKf('k1', 0, 'a'), poseKf('k2', 1_000, 'b')],
    )
    expect(itemHasTrajectory(tiny, tiny.items[0]!)).toBe(true)
  })

  it('exists when a segment follows a curve, even between the same places', () => {
    const curved = sceneWith(
      { a: { id: 'a', offset: { translate: { x: 10, y: 20 } } }, b: { id: 'b', offset: { translate: { x: 10, y: 20 } }, path: 'M 0 0 C 10 0 10 10 0 10' } },
      [poseKf('k1', 0, 'a'), poseKf('k2', 1_000, 'b')],
    )
    expect(itemHasTrajectory(curved, curved.items[0]!)).toBe(true)
  })
})

describe('removing the trajectory', () => {
  it('puts every later pose at the first position, keeps what is not a position, and drops the curves', () => {
    const scene = sceneWith(
      {
        a: { id: 'a', offset: { translate: { x: 10, y: 20 }, width: 30, rotate: 5 } },
        b: { id: 'b', offset: { translate: { x: 60, y: 70 }, width: 40, rotate: 45 }, path: 'M 0 0 C 10 0 10 10 0 10' },
        c: { id: 'c', offset: { translate: { x: 80, y: 10 } } },
      },
      [poseKf('k1', 0, 'a'), poseKf('k2', 1_000, 'b'), poseKf('k3', 2_000, 'c')],
    )
    const next = run(scene)
    const decorOf = (keyframeId: string) => next.decors[next.items[0]!.keyframes.find((keyframe) => keyframe.id === keyframeId)!.decorId]!
    expect(decorOf('k2').offset).toMatchObject({ translate: { x: 10, y: 20 }, width: 40, rotate: 45 })
    expect(decorOf('k3').offset?.translate).toEqual({ x: 10, y: 20 })
    expect(decorOf('k2').path).toBeUndefined()
    expect(itemHasTrajectory(next, next.items[0]!)).toBe(false)
  })

  it('leaves the document as it was for an item that does not move', () => {
    const scene = sceneWith({ a: { id: 'a', offset: { translate: { x: 1, y: 2 } } } }, [poseKf('k1', 0, 'a')])
    expect(run(scene)).toBe(scene)
  })

  it('never changes another item that shares the decor of a pose', () => {
    const other: Item = { id: 'other', type: 'bloc', parentId: null, order: 'b', visible: true, contentId: null, initialDecorId: 'start', keyframes: [poseKf('o1', 0, 'b')] }
    const scene = sceneWith(
      { a: { id: 'a', offset: { translate: { x: 10, y: 20 } } }, b: { id: 'b', offset: { translate: { x: 60, y: 70 } } } },
      [poseKf('k1', 0, 'a'), poseKf('k2', 1_000, 'b')],
      [other],
    )
    const next = run(scene)
    expect(next.decors[next.items[1]!.keyframes[0]!.decorId]!.offset?.translate).toEqual({ x: 60, y: 70 })
    expect(next.decors[next.items[0]!.keyframes[1]!.decorId]!.offset?.translate).toEqual({ x: 10, y: 20 })
  })
})

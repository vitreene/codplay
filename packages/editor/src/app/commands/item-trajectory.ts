import { resolveKeyframeChannel } from './types'
import type { Decor, EditorScene, Item, Keyframe } from './types'
import type { Command } from '../controller/types'
import { createId } from './ids'

/** Tolerance, in cqw, under which two positions are the same place. */
const SAME_PLACE_CQW = 1e-6

type Place = Readonly<{ x: number | undefined; y: number | undefined }>

/** The pose keyframes of an item, in time order. */
function poseKeyframesOf(item: Item): Keyframe[] {
  return item.keyframes.filter((keyframe) => resolveKeyframeChannel(keyframe) === 'pose').sort((left, right) => left.timeMs - right.timeMs)
}

/** What one decor says of the position: its `translate`, else its `x` and `y`; `null` clears what was inherited. */
function placeOf(decor: Decor | undefined, inherited: Place): Place {
  const offset = decor?.offset
  const field = (translated: number | null | undefined, direct: number | null | undefined, previous: number | undefined) => {
    if (translated === null || (translated === undefined && direct === null)) return undefined
    return translated ?? direct ?? previous
  }
  return { x: field(offset?.translate?.x, offset?.x, inherited.x), y: field(offset?.translate?.y, offset?.y, inherited.y) }
}

/** The position of each pose keyframe of an item, through the pose chain: what the keyframe sets, else what the previous one left. */
function placesOf(scene: EditorScene, item: Item): Array<Readonly<{ keyframe: Keyframe; place: Place }>> {
  let place = placeOf(scene.decors[item.initialDecorId], { x: undefined, y: undefined })
  return poseKeyframesOf(item).map((keyframe) => {
    place = placeOf(scene.decors[keyframe.decorId], place)
    return { keyframe, place }
  })
}

const samePlace = (left: Place, right: Place) => left.x !== undefined && right.x !== undefined && left.y !== undefined && right.y !== undefined
  && Math.abs(left.x - right.x) < SAME_PLACE_CQW && Math.abs(left.y - right.y) < SAME_PLACE_CQW

/**
 * Whether the item moves: two of its pose keyframes are at different places, or a segment follows a
 * curve. An item placed by a zone, a cell or its capsule, with no position of its own, does not.
 */
export function itemHasTrajectory(scene: EditorScene, item: Item): boolean {
  const places = placesOf(scene, item)
  const first = places[0]
  if (first === undefined) return false
  return places.slice(1).some(({ keyframe, place }) => {
    const path = scene.decors[keyframe.decorId]?.path
    return (typeof path === 'string' && path.trim() !== '') || (first.place.x !== undefined && !samePlace(first.place, place))
  })
}

/**
 * The commands that stop an item moving: each pose keyframe after the first takes the position of
 * the first, and the curves of its segments are removed. Sizes, rotations and scales are kept. Empty
 * when the item does not move. One transaction: one Undo step.
 */
export function removeTrajectoryCommands(scene: EditorScene, itemId: string): Command[] {
  const item = scene.items.find((candidate) => candidate.id === itemId)
  if (item === undefined || !itemHasTrajectory(scene, item)) return []
  const [first, ...later] = placesOf(scene, item)
  return later.flatMap(({ keyframe, place }): Command[] => {
    const path = scene.decors[keyframe.decorId]?.path
    const hasPath = typeof path === 'string' && path.trim() !== ''
    const moves = first!.place.x !== undefined && first!.place.y !== undefined && !samePlace(first!.place, place)
    if (!hasPath && !moves) return []
    return [{
      name: 'setItemDecor',
      args: {
        itemId,
        keyframeId: keyframe.id,
        forkDecorId: createId('decor'),
        patch: {
          ...(hasPath ? { path: undefined } : {}),
          ...(moves ? { offset: { translate: { x: first!.place.x, y: first!.place.y } } } : {}),
        },
      },
    }]
  })
}

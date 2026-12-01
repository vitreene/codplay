import type { Decor, EditorScene, FreePose, Item } from '../types'
import { capsulePlacesItem } from '../../../capsule-editor/capsule-placement'
import { boundKeyframesOf, childrenOf, resolveSceneBounds } from '../../../scene-bounds/scene-bounds'
import { rewriteItemDecors } from '../item-decor/rewrite-item-decors'
import { missingZoneFillStyle } from '../offset-placement'
import { writeFreePoses } from './free-poses'

/**
 * Applies a change of parent to the item's time and place (B-8). Entering a capsule links its
 * bounds (their decors kept): the capsule distributes them. Leaving for the root, whose placement
 * is free, freezes its linked bounds at their resolved instants and locks them. A capsule that
 * places its children owns the item's place, computed from its order: its position, size, rotation
 * and scale go, with its paths. The same parent (a reorder) writes nothing. `before` is the
 * scene before the move. `freePoses`, captured by the caller, keep the item's look at the root.
 */
export function enterParent(
  before: EditorScene,
  after: EditorScene,
  itemId: string,
  freePoses?: readonly FreePose[],
): EditorScene {
  const previousParentId = before.items.find((candidate) => candidate.id === itemId)!.parentId
  const item = after.items.find((candidate) => candidate.id === itemId)!
  if (previousParentId === item.parentId) return after
  const timed = item.parentId === null ? lockLinkedBounds(after, item, before) : linkBounds(after, item)
  const placed = placeInParent(timed, itemId)
  return item.parentId === null && freePoses !== undefined ? writeFreePoses(placed, itemId, freePoses) : placed
}

/** Marks the item's intro and outro keyframes as linked bounds. */
function linkBounds(scene: EditorScene, item: Item): EditorScene {
  const { intro, outro } = boundKeyframesOf(item)
  const keyframes = item.keyframes.map((keyframe) => keyframe.id === intro?.id
    ? { ...keyframe, autoBound: 'intro' as const }
    : keyframe.id === outro?.id ? { ...keyframe, autoBound: 'outro' as const } : keyframe)
  return { ...scene, items: scene.items.map((candidate) => candidate.id === item.id ? { ...item, keyframes } : candidate) }
}

/** Locks every linked bound of the item at the instant `before` resolved for it. */
function lockLinkedBounds(scene: EditorScene, item: Item, before: EditorScene): EditorScene {
  const node = resolveSceneBounds(before).nodes.get(item.id)
  if (node === undefined) return scene
  const keyframes = item.keyframes.map((keyframe) => {
    if (keyframe.autoBound === undefined) return keyframe
    const { autoBound, ...locked } = keyframe
    return { ...locked, timeMs: node[autoBound].timeMs }
  })
  return { ...scene, items: scene.items.map((candidate) => candidate.id === item.id ? { ...item, keyframes } : candidate) }
}

/**
 * Drops the cells of the previous parent. In a capsule that places its children, the whole offset
 * and the path of every decor go, with the item's tangent rotation: an exit writes the rotation and
 * scale of the capsule too, so keeping them would add them again at each return. No cell is stored:
 * the capsule computes it. The initial decor receives the dimensions that fill it.
 */
function placeInParent(scene: EditorScene, itemId: string): EditorScene {
  const item = scene.items.find((candidate) => candidate.id === itemId)!
  const placedByCapsule = capsulePlacesItem(scene, item)
  const oriented = placedByCapsule ? withoutTangentRotation(scene, item) : scene
  return rewriteItemDecors(oriented, itemId, (decor, isInitial) => {
    const { cell: _previousCell, ...withoutCell } = decor
    const released = Object.hasOwn(decor, 'cell') ? withoutCell : decor
    if (!placedByCapsule) return released
    const placed = withoutPath(withoutOffset(released))
    return isInitial ? { ...placed, style: { ...placed.style, ...missingZoneFillStyle(placed.style, placed.custom) } } : placed
  })
}

/** Removes one decor's offset; same decor when it has none. */
function withoutOffset(decor: Decor): Decor {
  if (decor.offset === undefined) return decor
  const { offset: _offset, ...placed } = decor
  return placed
}

/** Removes the path of one decor's incoming segment; same decor when it has none. */
function withoutPath(decor: Decor): Decor {
  if (decor.path === undefined) return decor
  const { path: _path, ...straight } = decor
  return straight
}

/**
 * Gives every child of a capsule back its automatic place: the cells chosen for them are removed.
 * A declared zone is kept. Returns the same scene when no child had a cell.
 */
export function placeChildrenAutomatically(scene: EditorScene, args: { itemId: string }): EditorScene {
  return childrenOf(scene.items, args.itemId).reduce((current, child) => rewriteItemDecors(current, child.id, (decor) => {
    if (decor.cell == null) return decor
    const { cell: _cell, ...automatic } = decor
    return automatic
  }), scene)
}

/** Returns the item to manual rotation, the default; same scene when it already is. */
function withoutTangentRotation(scene: EditorScene, item: Item): EditorScene {
  if (item.rotationMode !== 'tangent') return scene
  const { rotationMode: _rotationMode, ...manual } = item
  return { ...scene, items: scene.items.map((candidate) => candidate.id === item.id ? manual : candidate) }
}

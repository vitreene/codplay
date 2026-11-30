import type { Decor, EditorScene, Item, OffsetData } from '../types'
import { capsuleGridForScene } from '../../../capsule-editor/capsule-grid'
import { capsulePlacesItem } from '../../../capsule-editor/capsule-placement'
import { boundKeyframesOf, childrenOf, resolveSceneBounds } from '../../../scene-bounds/scene-bounds'
import { rewriteItemDecors } from '../item-decor/rewrite-item-decors'
import { missingZoneFillStyle } from '../offset-placement'

/**
 * Applies a change of parent to the item's time and place (B-8). Entering a capsule links its
 * bounds (their decors kept): the capsule distributes them. Leaving for the root, whose placement
 * is free, freezes its linked bounds at their resolved instants and locks them. A capsule that
 * places its children gives the item the cell of its rank and removes its direct position. The
 * same parent (a reorder) changes nothing. `before` is the scene before the move.
 */
export function enterParent(before: EditorScene, after: EditorScene, itemId: string): EditorScene {
  const previousParentId = before.items.find((candidate) => candidate.id === itemId)!.parentId
  const item = after.items.find((candidate) => candidate.id === itemId)!
  if (previousParentId === item.parentId) return after
  const timed = item.parentId === null ? lockLinkedBounds(after, item, before) : linkBounds(after, item)
  return placeInParent(timed, itemId)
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
 * Drops the cells of the previous parent. In a capsule that places its children, the direct
 * position (absolute translate and size) of every decor goes; rotation and scale stay as its offset
 * from the zone. The initial decor receives the cell of the item's rank among its visible siblings,
 * cycling past the last cell, and the dimensions that fill it.
 */
function placeInParent(scene: EditorScene, itemId: string): EditorScene {
  const item = scene.items.find((candidate) => candidate.id === itemId)!
  const cell = capsulePlacesItem(scene, item) ? rankCell(scene, item) : null
  return rewriteItemDecors(scene, itemId, (decor, isInitial) => {
    const { cell: _previousCell, ...withoutCell } = decor
    const released = Object.hasOwn(decor, 'cell') ? withoutCell : decor
    if (cell === null) return released
    const placed = withoutDirectPosition(released)
    if (!isInitial) return placed
    const style = { ...placed.style, ...missingZoneFillStyle(placed.style, placed.custom) }
    return { ...placed, cell, style }
  })
}

/** Removes the absolute position and size from one decor's offset; same decor when it has none. */
function withoutDirectPosition(decor: Decor): Decor {
  if (decor.offset === undefined) return decor
  const { x, y, width, height, translate, ...rest }: OffsetData = decor.offset
  if ([x, y, width, height, translate].every((value) => value === undefined)) return decor
  const { offset: _offset, ...withoutOffset } = decor
  return Object.keys(rest).length === 0 ? withoutOffset : { ...withoutOffset, offset: rest }
}

/** Cell of the item's rank among its parent's visible children, row after row, cycling. */
function rankCell(scene: EditorScene, item: Item): { row: number; col: number } {
  const grid = capsuleGridForScene(scene, item.parentId)!
  const rank = childrenOf(scene.items, item.parentId)
    .filter((sibling) => sibling.visible || sibling.id === item.id)
    .findIndex((sibling) => sibling.id === item.id)
  const index = rank % (grid.rows * grid.cols)
  return { row: Math.floor(index / grid.cols) + 1, col: (index % grid.cols) + 1 }
}

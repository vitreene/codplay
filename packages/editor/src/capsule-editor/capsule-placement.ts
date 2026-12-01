import { resolveKeyframeChannel } from '../app/commands/types'
import type { Decor, EditorScene, Item } from '../app/commands/types'
import { childrenOf } from '../scene-bounds/scene-bounds'
import { capsuleGridForScene } from './capsule-grid'
import { capsuleKindDefinesImplicitZones, capsuleKindPlacesByRank } from './capsule-kinds'

/**
 * Placement of an item by its capsule. The capsule's grid defines implicit zones, one per cell;
 * declared zones are explicit ones. At each pose, an item references a declared zone
 * (`Decor.zoneId`), an implicit zone (`Decor.cell`) or none: the capsule then places it by rank,
 * cycling past its last cell. The Builder and the Decor bridge both read this single resolution.
 */
export type PlacementReference =
  | Readonly<{ kind: 'zone'; zoneId: string }>
  | Readonly<{ kind: 'cell'; row: number; col: number }>
  | Readonly<{ kind: 'auto' }>

const AUTOMATIC: PlacementReference = { kind: 'auto' }

/** Reports whether the item's parent capsule places it: a capsule whose grid defines implicit zones. */
export function capsulePlacesItem(scene: EditorScene, item: Item): boolean {
  if (item.parentId === null) return false
  const parent = scene.items.find((candidate) => candidate.id === item.parentId)
  return parent?.capsule !== undefined && capsuleKindDefinesImplicitZones(parent.capsule.kind)
}

/**
 * Cell where Capsule Automation places a child that references none: its rank among the visible
 * children, row after row, cycling past the last cell. It is computed, never stored, so every change
 * of the children or of their order moves them. Null when the capsule does not place it by rank.
 */
export function automaticCell(scene: EditorScene, item: Item): { row: number; col: number } | null {
  const kind = scene.items.find((candidate) => candidate.id === item.parentId)?.capsule?.kind
  const grid = capsuleGridForScene(scene, item.parentId)
  if (item.parentId === null || kind === undefined || grid === null || !capsuleKindPlacesByRank(kind)) return null
  const rank = childrenOf(scene.items, item.parentId)
    .filter((sibling) => sibling.visible || sibling.id === item.id)
    .findIndex((sibling) => sibling.id === item.id) % (grid.rows * grid.cols)
  return { row: Math.floor(rank / grid.cols) + 1, col: (rank % grid.cols) + 1 }
}

/** Placement written by one decor, if any: a cell, a declared zone, or both cleared (automatic). */
function decorPlacement(decor: Decor | undefined): PlacementReference | undefined {
  if (decor === undefined) return undefined
  if (decor.cell != null) return { kind: 'cell', row: decor.cell.row, col: decor.cell.col }
  if (decor.zoneId != null) return { kind: 'zone', zoneId: decor.zoneId }
  return Object.hasOwn(decor, 'cell') || Object.hasOwn(decor, 'zoneId') ? AUTOMATIC : undefined
}

/**
 * Placement of an item at one pose keyframe (`null`: its initial state): the last reference written
 * by its initial decor and its pose keyframes up to that one, in time order. A cell is kept inside
 * the parent capsule's current grid.
 */
export function placementReferenceAt(scene: EditorScene, item: Item, keyframeId: string | null): PlacementReference {
  const poses = item.keyframes
    .filter((keyframe) => resolveKeyframeChannel(keyframe) === 'pose')
    .sort((left, right) => left.timeMs - right.timeMs)
  const index = keyframeId === null ? -1 : poses.findIndex((keyframe) => keyframe.id === keyframeId)
  const decors = [scene.decors[item.initialDecorId], ...poses.slice(0, index + 1).map((keyframe) => scene.decors[keyframe.decorId])]
  const reference = decors.reduce<PlacementReference>((current, decor) => decorPlacement(decor) ?? current, AUTOMATIC)
  return reference.kind === 'cell' ? clampCellToCapsuleGrid(scene, item.parentId, reference) : reference
}

/** Placement of an item at one author time: the one of its last pose keyframe at or before it. */
export function placementReferenceAtTime(scene: EditorScene, item: Item, timeMs: number): PlacementReference {
  const keyframe = item.keyframes
    .filter((candidate) => resolveKeyframeChannel(candidate) === 'pose' && candidate.timeMs <= timeMs)
    .sort((left, right) => left.timeMs - right.timeMs)
    .at(-1)
  return placementReferenceAt(scene, item, keyframe?.id ?? null)
}

/** Keeps one cell inside a capsule's current grid, as declared zones are kept on a grid change. */
export function clampCellToCapsuleGrid(
  scene: EditorScene,
  capsuleId: string | null,
  cell: Readonly<{ row: number; col: number }>,
): Readonly<{ kind: 'cell'; row: number; col: number }> {
  const grid = capsuleGridForScene(scene, capsuleId)
  if (grid === null) return { kind: 'cell', row: cell.row, col: cell.col }
  return {
    kind: 'cell',
    row: Math.min(Math.max(1, Math.floor(cell.row)), grid.rows),
    col: Math.min(Math.max(1, Math.floor(cell.col)), grid.cols),
  }
}

/** Reports whether two placements designate the same zone. */
export function samePlacement(left: PlacementReference, right: PlacementReference): boolean {
  if (left.kind === 'zone' && right.kind === 'zone') return left.zoneId === right.zoneId
  if (left.kind === 'cell' && right.kind === 'cell') return left.row === right.row && left.col === right.col
  return left.kind === right.kind
}

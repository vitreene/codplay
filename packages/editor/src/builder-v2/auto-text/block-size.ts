import type { Decor, EditorScene, Item, Keyframe } from '../../app/commands/types'
import { resolveKeyframeChannel } from '../../app/commands/types'
import { hasExplicitPlacementGeometry } from '../../app/commands/offset-placement'
import { capsuleGridForScene } from '../../capsule-editor/capsule-grid'
import { automaticCell, placementReferenceAtTime } from '../../capsule-editor/capsule-placement'
import { SCENE_ASPECT_RATIO } from '../../app/config/scene-aspect-ratio'
import { resolveKeyframeOffset } from '../decor-resolution'
import { resolveSegmentProgress, resolveSegmentTiming } from '../keyframe-transition'

/** The box an item fills, in cqw (one cqw is 1 % of the width of the scene frame). */
export type BlockSize = Readonly<{ widthCqw: number; heightCqw: number }>

/** The scene frame itself: 100 cqw wide, as high as its aspect ratio makes it. */
const ROOT_BLOCK: BlockSize = { widthCqw: 100, heightCqw: 100 / SCENE_ASPECT_RATIO }

type CellArea = Readonly<{ capsuleId: string | null; row: number; col: number; rowSpan: number; colSpan: number }>

/**
 * Size of the box an item fills at one author time: its own pose when it sets a free geometry,
 * otherwise the zone or the cell of its capsule that places it. Null when it cannot be known (a
 * free geometry missing its width or height, an item no capsule places).
 */
export function resolveBlockSizeAtTime(scene: EditorScene, item: Item, timeMs: number): BlockSize | null {
  const pose = poseGeometryAtTime(scene, item, timeMs)
  if (pose.explicit) return pose.widthCqw === undefined || pose.heightCqw === undefined ? null : { widthCqw: pose.widthCqw, heightCqw: pose.heightCqw }
  const area = placementAreaAtTime(scene, item, timeMs)
  if (area === null) return null
  const parent = area.capsuleId === null ? ROOT_BLOCK : capsuleBlockAtTime(scene, area.capsuleId, timeMs)
  const grid = capsuleGridForScene(scene, area.capsuleId)
  return parent === null || grid === null ? null : cellsBlock(parent, grid, area)
}

/** The block of a capsule item, which a cell of its grid divides. */
function capsuleBlockAtTime(scene: EditorScene, capsuleId: string, timeMs: number): BlockSize | null {
  const capsule = scene.items.find((candidate) => candidate.id === capsuleId)
  return capsule === undefined ? null : resolveBlockSizeAtTime(scene, capsule, timeMs)
}

/** The zone, or the cell by choice or by rank, where a capsule places the item at one time. */
function placementAreaAtTime(scene: EditorScene, item: Item, timeMs: number): CellArea | null {
  const reference = placementReferenceAtTime(scene, item, timeMs)
  if (reference.kind === 'zone') {
    const zone = scene.zones[reference.zoneId]
    return zone === undefined ? null : { capsuleId: zone.capsuleId, ...zone.surfaces.landscape }
  }
  const cell = reference.kind === 'cell' ? reference : automaticCell(scene, item)
  return cell === null ? null : { capsuleId: item.parentId, row: cell.row, col: cell.col, rowSpan: 1, colSpan: 1 }
}

/** Equal tracks and the gutters of the grid: the area is its tracks and the gutters between them. */
function cellsBlock(parent: BlockSize, grid: Readonly<{ rows: number; cols: number; gap?: { row: number; col: number } }>, area: CellArea): BlockSize {
  const gapRow = grid.gap?.row ?? 0
  const gapCol = grid.gap?.col ?? 0
  const track = (total: number, count: number, gap: number) => (total - (count - 1) * gap) / count
  return {
    widthCqw: area.colSpan * track(parent.widthCqw, grid.cols, gapCol) + (area.colSpan - 1) * gapCol,
    heightCqw: area.rowSpan * track(parent.heightCqw, grid.rows, gapRow) + (area.rowSpan - 1) * gapRow,
  }
}

type PoseGeometry = Readonly<{ explicit: boolean; widthCqw: number | undefined; heightCqw: number | undefined }>

/** Width and height of the pose in force at one time, eased between two pose keyframes as the pose is. */
function poseGeometryAtTime(scene: EditorScene, item: Item, timeMs: number): PoseGeometry {
  const poses = item.keyframes.filter((keyframe) => resolveKeyframeChannel(keyframe) === 'pose').sort((left, right) => left.timeMs - right.timeMs)
  const targetIndex = poses.findIndex((keyframe) => keyframe.timeMs > timeMs)
  const source: Keyframe | undefined = targetIndex < 0 ? poses.at(-1) : poses[targetIndex - 1] ?? poses[0]
  if (source === undefined) return geometryOf(scene.decors[item.initialDecorId]?.offset)
  const from = geometryOf(resolveKeyframeOffset(scene, item, source))
  const destination = targetIndex < 0 ? undefined : poses[targetIndex]
  if (destination === undefined || timeMs <= source.timeMs) return from
  const to = geometryOf(resolveKeyframeOffset(scene, item, destination))
  const progress = resolveSegmentProgress(resolveSegmentTiming(scene, item, source, destination), timeMs)
  const ease = (start: number | undefined, end: number | undefined) => start === undefined || end === undefined ? start : start + (end - start) * progress
  return { explicit: from.explicit, widthCqw: ease(from.widthCqw, to.widthCqw), heightCqw: ease(from.heightCqw, to.heightCqw) }
}

/** The geometry of one offset: whether it sets a free placement, and its width and height when it has them. */
function geometryOf(offset: Decor['offset']): PoseGeometry {
  return { explicit: hasExplicitPlacementGeometry(offset), widthCqw: offset?.width ?? undefined, heightCqw: offset?.height ?? undefined }
}

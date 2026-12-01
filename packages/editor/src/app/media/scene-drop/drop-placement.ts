import type { EditorScene, OffsetData, ZoneRect } from '../../commands/types'
import { creationPlace } from '../../commands/item-creation/creation-place'
import { ROOT_PLACEMENT_GRID, rootPlacementModeForScene } from '../../commands/root-placement-commands'
import { MEDIA_DROP_MAX_SIZE, MEDIA_DROP_UNKNOWN_SIZE } from '../../config/media-defaults'
import { capsuleKindDefinesImplicitZones } from '../../../capsule-editor/capsule-kinds'
import type { StoredMedia } from '../media-types'

/** Where a media dropped on the scene is placed: a free geometry, or a zone to trace on the root grid. */
export type MediaDropPlacement = Readonly<{ geometry: OffsetData; area?: ZoneRect }>

type MediaDropInput = Readonly<{
  scene: EditorScene
  selectedItemIds: readonly string[]
  media: Pick<StoredMedia, 'width' | 'height'>
  /** Drop point in cqw from the top-left corner of the scene. */
  point: Readonly<{ x: number; y: number }>
  /** Height of the scene in cqw: 56.25 for a 16:9 scene. */
  sceneHeightCqw: number
}>

/**
 * Placement of a media dropped on the scene. The parent comes from the selection, like any new item
 * (`creationPlace`): the drop point only places what the root places freely. In a capsule that
 * places its children, the capsule decides; in a list, the media keeps its size; at the root, it is
 * centered on the drop point, or, on the fine grid, a zone of the same proportions is traced there.
 */
export function mediaDropPlacement({ scene, selectedItemIds, media, point, sceneHeightCqw }: MediaDropInput): MediaDropPlacement {
  const parentId = creationPlace(scene, selectedItemIds)?.parentId ?? null
  const size = fittedSize(media)
  if (parentId !== null) {
    const kind = scene.items.find((item) => item.id === parentId)?.capsule?.kind
    return kind !== undefined && capsuleKindDefinesImplicitZones(kind) ? { geometry: {} } : { geometry: { width: round(size.width), height: round(size.height) } }
  }

  if (rootPlacementModeForScene(scene) === 'fine-grid') {
    const { rows, cols } = ROOT_PLACEMENT_GRID['fine-grid']
    const columns = span(point.x, size.width, 100 / cols, cols)
    const lines = span(point.y, size.height, sceneHeightCqw / rows, rows)
    return { geometry: {}, area: { row: lines.start, col: columns.start, rowSpan: lines.size, colSpan: columns.size } }
  }

  const x = clamp(point.x - size.width / 2, 0, 100 - size.width)
  const y = clamp(point.y - size.height / 2, 0, sceneHeightCqw - size.height)
  return { geometry: { translate: { x: round(x), y: round(y) }, width: round(size.width), height: round(size.height) } }
}

/** Largest size, in cqw, that keeps the proportions of the media inside the drop box. */
function fittedSize({ width, height }: Pick<StoredMedia, 'width' | 'height'>): Readonly<{ width: number; height: number }> {
  if (width === null || height === null) return MEDIA_DROP_UNKNOWN_SIZE
  const scale = Math.min(MEDIA_DROP_MAX_SIZE.width / width, MEDIA_DROP_MAX_SIZE.height / height)
  return { width: width * scale, height: height * scale }
}

/** Tracks, from 1, that cover `sizeCqw` centered on `centerCqw`, kept inside `count` tracks of `trackCqw`. */
function span(centerCqw: number, sizeCqw: number, trackCqw: number, count: number): Readonly<{ start: number; size: number }> {
  const size = clamp(Math.round(sizeCqw / trackCqw), 1, count)
  return { start: clamp(Math.round(centerCqw / trackCqw - size / 2), 0, count - size) + 1, size }
}

/** Keeps a value between two bounds. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Rounds a length to the hundredth of a cqw. */
function round(value: number): number {
  return Math.round(value * 100) / 100
}

import { gridBackgroundImage, uniformTrackGeometry } from '@codplay/selection-frame/v2'
import { GRID_PREVIEW_COLORS, GRID_PREVIEW_DEFAULT_SIZE } from '../app/config/capsule-defaults'
import type { CapsuleGrid } from './capsule-grid'

/** Size of a rendered capsule, in cqw: the unit of its gutters. */
export type CapsuleSize = Readonly<{ width: number; height: number }>

/**
 * Preview of a capsule's grid in the proportions of the capsule on stage, drawn like the grid of the
 * Selection Frame. A capsule that is not rendered is previewed in the default proportions.
 */
export function capsuleGridPreview(
  grid: CapsuleGrid,
  size: CapsuleSize | undefined,
): Readonly<{ aspectRatio: string; layers: string[] }> {
  const { width, height } = size ?? GRID_PREVIEW_DEFAULT_SIZE
  const geometry = uniformTrackGeometry({
    rows: grid.rows,
    cols: grid.cols,
    localWidth: width,
    localHeight: height,
    columnGap: grid.gap?.col ?? 0,
    rowGap: grid.gap?.row ?? 0,
  })
  return { aspectRatio: `${width} / ${height}`, layers: gridBackgroundImage(geometry, GRID_PREVIEW_COLORS) }
}

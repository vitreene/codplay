import { CAPSULE_TYPE, DEFAULT_AUTO_CAPSULE_CONFIG, GRID_MODE } from '@codplay/capsule-automation'
import type { CapsuleDef, CapsuleKind, EditorScene, ZoneRect } from '../app/commands/types'
import { GRID_CAPSULE_DEFAULT_SIZE, LINE_CAPSULE_DEFAULT_CELLS } from '../app/config/capsule-defaults'
import { isLineCapsuleKind, layoutCapsuleType } from './capsule-kinds'

export type CapsuleGrid = NonNullable<CapsuleDef['grid']>

/**
 * Grid of an authored capsule as Capsule Automation lays it out: a row keeps one line of `cols`
 * cells, a column one column of `rows` cells; a grid defaults to the editor's configured size,
 * other kinds to their Capsule Automation type defaults.
 */
export function effectiveCapsuleGrid(kind: CapsuleKind, grid?: CapsuleGrid): CapsuleGrid {
  const typeDefaults = DEFAULT_AUTO_CAPSULE_CONFIG.types[layoutCapsuleType(kind)]
  const defaults = kind === CAPSULE_TYPE.grille
    ? GRID_CAPSULE_DEFAULT_SIZE
    : { rows: typeDefaults.defaultRows, cols: typeDefaults.defaultCols }
  const gap = grid?.gap === undefined ? {} : { gap: { ...grid.gap } }
  if (kind === CAPSULE_TYPE.rangee) return { rows: 1, cols: grid?.cols ?? LINE_CAPSULE_DEFAULT_CELLS, ...gap }
  if (isLineCapsuleKind(kind)) return { rows: grid?.rows ?? LINE_CAPSULE_DEFAULT_CELLS, cols: 1, ...gap }
  return { rows: grid?.rows ?? defaults.rows, cols: grid?.cols ?? defaults.cols, ...gap }
}

/** Reports whether the author sets this capsule's grid dimensions (a line counts its cells). */
export function isManualCapsuleType(kind: CapsuleKind): boolean {
  return DEFAULT_AUTO_CAPSULE_CONFIG.types[layoutCapsuleType(kind)].gridMode === GRID_MODE.manual
}

/** Resolves the authored grid dimensions for the implicit root or one explicit capsule. */
export function capsuleGridForScene(scene: EditorScene, capsuleId: string | null): CapsuleGrid | null {
  if (capsuleId === null) return scene.rootCapsule?.grid ?? null
  const item = scene.items.find((candidate) => candidate.id === capsuleId)
  if (item?.type !== 'capsule' || item.capsule === undefined) return null
  return effectiveCapsuleGrid(item.capsule.kind, item.capsule.grid)
}

/** Keeps one zone surface inside a changed capsule grid while preserving its identity. */
export function clampZoneRectToGrid(area: ZoneRect, grid: Pick<CapsuleGrid, 'rows' | 'cols'>): ZoneRect {
  const row = Math.min(Math.max(1, Math.floor(area.row)), grid.rows)
  const col = Math.min(Math.max(1, Math.floor(area.col)), grid.cols)
  return {
    row,
    col,
    rowSpan: Math.min(Math.max(1, Math.floor(area.rowSpan)), grid.rows - row + 1),
    colSpan: Math.min(Math.max(1, Math.floor(area.colSpan)), grid.cols - col + 1),
  }
}

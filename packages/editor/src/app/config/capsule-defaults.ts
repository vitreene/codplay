import type { CapsuleDef, CapsuleKind } from '../commands/types'

/** Kind of a capsule the author creates; the author changes it in the Capsule tab. */
export const NEW_CAPSULE_DEFAULT_KIND: CapsuleKind = 'grille'

/** Default dimensions of a grid capsule; the author changes them in the Capsule tab. */
export const GRID_CAPSULE_DEFAULT_SIZE = { rows: 2, cols: 3 } as const

/** Default number of cells of a row or column capsule; the author changes it in the Capsule tab. */
export const LINE_CAPSULE_DEFAULT_CELLS = 3

/** Time division of a new capsule: equal shares, the original default of every capsule type. */
export const NEW_CAPSULE_DEFAULT_DISTRIBUTION: CapsuleDef['distribution'] = { mode: 'sequential' }

/** First value of a fixed child duration, the original default of Capsule Automation. */
export const FIXED_CHILD_DURATION_DEFAULT_MS = 2000

/** Step of the duration and stagger fields of the Capsule tab. */
export const CAPSULE_TIME_FIELD_STEP_MS = 100

/** Step of the gutter fields of the Capsule tab, in cqw. */
export const CAPSULE_GUTTER_STEP = 1

/**
 * Whether the Capsule tab draws its grid preview. Hidden: the grid shows on the capsule in the scene, so the
 * panel need not repeat it. To remove, with `capsule-grid-preview.ts` and its colors, once no case needs it.
 */
export const CAPSULE_GRID_PREVIEW_VISIBLE = false

/** Proportions of the grid preview for a capsule that is not rendered, in cqw (a full-width scene). */
export const GRID_PREVIEW_DEFAULT_SIZE = { width: 100, height: 56.25 } as const

/** Colors of the grid preview of the Capsule tab. */
export const GRID_PREVIEW_COLORS = { line: '#64748b', majorLine: '#94a3b8', gutter: 'rgba(59, 130, 246, 0.45)' } as const

import type { CapsuleKind } from '../commands/types'

/** Kind of a capsule the author creates; the author changes it in the Capsule tab. */
export const NEW_CAPSULE_DEFAULT_KIND: CapsuleKind = 'grille'

/** Default dimensions of a grid capsule; the author changes them in the Capsule tab. */
export const GRID_CAPSULE_DEFAULT_SIZE = { rows: 2, cols: 3 } as const

/** Default number of cells of a row or column capsule; the author changes it in the Capsule tab. */
export const LINE_CAPSULE_DEFAULT_CELLS = 3

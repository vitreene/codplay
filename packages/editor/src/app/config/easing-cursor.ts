/** Strength of an easing: the power of the ACE curve, 1 being linear. */
export type EasingStrength = 1 | 2 | 3 | 4

/** Side of the inflexion point a position is on: the first half eases the entry, the second the exit. */
export type EasingSide = 'in' | 'out'

export type EasingCursorStop = Readonly<{
  /** Where the cursor sits along the segment, from its start (0) to its arrival (1), by arc length. */
  progress: number
  side: EasingSide
  strength: EasingStrength
}>

/**
 * The eight positions of the easing cursor. The strongest are near the ends and the linear ones
 * towards the middle; none is on the inflexion point (0.5), where the path control lies.
 */
export const EASING_CURSOR_STOPS: readonly EasingCursorStop[] = [
  { progress: 0.1, side: 'in', strength: 4 },
  { progress: 0.2, side: 'in', strength: 3 },
  { progress: 0.3, side: 'in', strength: 2 },
  { progress: 0.4, side: 'in', strength: 1 },
  { progress: 0.6, side: 'out', strength: 1 },
  { progress: 0.7, side: 'out', strength: 2 },
  { progress: 0.8, side: 'out', strength: 3 },
  { progress: 0.9, side: 'out', strength: 4 },
]

/** Position the cursor takes while the segment keeps its default curve, which no position stands for. */
export const EASING_CURSOR_DEFAULT_STOP = 2

/** Diameter of the cursor, in scene pixels. */
export const EASING_CURSOR_SIZE_PX = 14

/** Samples used to find the progress of a pointer along a path. */
export const EASING_CURSOR_PROJECTION_SAMPLES = 200

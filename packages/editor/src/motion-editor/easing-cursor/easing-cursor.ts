import { EASING_CURSOR_PROJECTION_SAMPLES, EASING_CURSOR_STOPS } from '../../app/config/easing-cursor'
import { DEFAULT_EASING } from '../../sequence-editor/constants'
import type { MotionPoint } from '../geometry'

/** The ACE string a position stands for, given to CodPlay as it is: `in(n)` or `out(n)`. */
export function easingForStop(index: number): string {
  const stop = EASING_CURSOR_STOPS[index]!
  return `${stop.side}(${stop.strength})`
}

/** The position the default curve of a segment stands for: shown, hollow, until the author moves the cursor. */
export function defaultStopIndex(): number {
  const index = stopIndexOfEasing(DEFAULT_EASING)
  if (index === null) throw new Error(`The default easing '${DEFAULT_EASING}' has no easing cursor position.`)
  return index
}

/** The position a segment's easing stands for, or null for any other curve. */
export function stopIndexOfEasing(easing: string | undefined): number | null {
  const match = easing?.match(/^(in|out)\(([1-4])\)$/)
  if (match === null || match === undefined) return null
  const index = EASING_CURSOR_STOPS.findIndex((stop) => stop.side === match[1] && stop.strength === Number(match[2]))
  return index < 0 ? null : index
}

/** The position nearest to a progress along the segment. */
export function nearestStopIndex(progress: number): number {
  let nearest = 0
  EASING_CURSOR_STOPS.forEach((stop, index) => {
    if (Math.abs(stop.progress - progress) < Math.abs(EASING_CURSOR_STOPS[nearest]!.progress - progress)) nearest = index
  })
  return nearest
}

/** The progress, from 0 to 1, of the point of a path closest to `point`. */
export function progressOfPoint(pointAt: (progress: number) => MotionPoint, point: MotionPoint): number {
  let best = { progress: 0, distance: Number.POSITIVE_INFINITY }
  for (let step = 0; step <= EASING_CURSOR_PROJECTION_SAMPLES; step += 1) {
    const progress = step / EASING_CURSOR_PROJECTION_SAMPLES
    const candidate = pointAt(progress)
    const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y)
    if (distance < best.distance) best = { progress, distance }
  }
  return best.progress
}

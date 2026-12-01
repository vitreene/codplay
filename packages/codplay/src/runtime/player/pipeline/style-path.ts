import {
  isPreparedPath,
  prepareTween,
  resolvePathFrame,
  resolveTween,
  resolveTweenProgress,
  type Path,
  type Point,
  type Tween,
} from 'ace'
import { isPlainRecord } from '../../../shared'
import { isCompiledLengthValue, type CompiledRecord, type CompiledValue } from '../../../scene/compiled'
import { resolveStyleTweenTiming } from './style-timing'

/**
 * Trajectory of an `x`/`y` animation, outside `move`. An axis declaration carries the
 * `move.transition` path fields (`path`, `orientToPath`, `rotateOffset`). Its normalized path joins
 * the start point to the end point of the `(x, y)` pair; each axis keeps its own path and timing and
 * takes its coordinate on that path. An axis not animated by the action holds its value, so the
 * pair's start and end share it.
 */

type PositionAxis = 'x' | 'y'

const AXIS_INDEX: Readonly<Record<PositionAxis, 0 | 1>> = { x: 0, y: 1 }

/** Reports whether one style entry is an x/y animation that follows a prepared path. */
export function isPathAxisTween(property: string, value: CompiledValue): value is CompiledRecord {
  return (property === 'x' || property === 'y')
    && isPlainRecord(value)
    && 'to' in value
    && isPreparedPath(value.path)
}

/** Resolves one axis of a path animation at the elapsed time of its action. */
export function resolvePathAxisValue(
  axis: PositionAxis,
  previousStyle: CompiledRecord,
  actionStyle: CompiledRecord,
  elapsedMs: number,
): CompiledValue {
  const declaration = actionStyle[axis] as CompiledRecord
  const point = resolveTween(preparePathTween(declaration, previousStyle, actionStyle), elapsedMs) as Point
  const value = point[AXIS_INDEX[axis]]
  const to = declaration.to
  return isCompiledLengthValue(to) ? { kind: 'length', unit: to.unit, value } : value
}

/**
 * Rotation in degrees set by the last path animation of the action with `orientToPath`: the
 * heading of the path's forward tangent plus `rotateOffset`, interpolated on the eased progress,
 * as for `move`. Undefined when no axis orients, or when the tangent is undefined.
 */
export function resolvePathOrientation(
  previousStyle: CompiledRecord,
  actionStyle: CompiledRecord,
  elapsedMs: number,
): number | undefined {
  const declaration = Object.entries(actionStyle)
    .flatMap(([property, value]) => isPathAxisTween(property, value) && (value as CompiledRecord).orientToPath === true
      ? [value as CompiledRecord]
      : [])
    .at(-1)
  if (declaration === undefined) return undefined
  const tween = preparePathTween(declaration, previousStyle, actionStyle)
  const progress = resolveTweenProgress(tween, elapsedMs)
  const { tangent } = resolvePathFrame(tween.path as Path, tween.fromPoint!, tween.toPoint!, progress)
  if (tangent === null) return undefined
  const offset = isPlainRecord(declaration.rotateOffset) ? declaration.rotateOffset as { from: number; to: number } : { from: 0, to: 0 }
  return Math.atan2(tangent[1], tangent[0]) * 180 / Math.PI + offset.from + (offset.to - offset.from) * progress
}

/** Prepares the point tween of one axis declaration between the pair's start and end points. */
function preparePathTween(declaration: CompiledRecord, previousStyle: CompiledRecord, actionStyle: CompiledRecord): Tween {
  const x = axisEndpoints('x', previousStyle, actionStyle)
  const y = axisEndpoints('y', previousStyle, actionStyle)
  const timing = resolveStyleTweenTiming(declaration)
  if (timing === undefined) throw new Error('Resolve requires a style tween declaration.')
  return prepareTween({
    from: [x.from, y.from],
    to: [x.to, y.to],
    path: declaration.path as Path,
    ...timing,
  })
}

/** Start and end of one axis in this action: its animation bounds, its direct value, or its held value. */
function axisEndpoints(axis: PositionAxis, previousStyle: CompiledRecord, actionStyle: CompiledRecord): { from: number; to: number } {
  const declaration = actionStyle[axis]
  if (isPlainRecord(declaration) && 'to' in declaration) {
    return {
      from: axisNumber(axis, declaration.from ?? previousStyle[axis]),
      to: axisNumber(axis, declaration.to),
    }
  }
  const held = axisNumber(axis, declaration ?? previousStyle[axis])
  return { from: held, to: held }
}

/** Reads one axis value as a number: a logical length or a scalar; an absent value is 0 (identity). */
function axisNumber(axis: PositionAxis, value: CompiledValue | undefined): number {
  if (value === undefined) return 0
  if (isCompiledLengthValue(value)) return value.value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  throw new Error(`A path animation requires numeric ${axis} bounds.`)
}

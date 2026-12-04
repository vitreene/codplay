import {
  prepareTween,
  resolvePathPose,
  resolveTweenProgress,
  type PathPose,
  type Point,
} from 'ace'
import {
  isCompiledLengthValue,
  type CompiledGeometryMove,
  type CompiledMoveTransition,
  type CompiledRecord,
  type CompiledValue,
  type MoveGeometry,
} from '../../../scene/compiled'
import { SCENE_BUILD_CONFIG } from '../../../scene/config/scene-build'
import type { ResolvedTransformCarrier } from './types'

/**
 * Geometric `move`: the item reaches a declared geometry `to` (`x`, `y`, `w`, `h`, logical lengths
 * in its parent) from `from` or its resolved geometry, without a target. The trajectory follows the
 * model of `interpolateMotionPose` (`motion-pose.ts`) without capture: the visual center follows the
 * path between the start and end centers, the size is interpolated, `orientToPath` turns the item
 * around its center to the tangent heading plus `rotateOffset`, and `x`/`y` are solved so the
 * center stays on the path whatever the `transform-origin` pivot.
 */

type Geometry = Readonly<{ x: number; y: number; w: number; h: number }>

/** Resolves a geometric move at the elapsed time of its action, as a style patch. */
export function resolveGeometricMove(
  move: CompiledGeometryMove,
  previousStyle: CompiledRecord,
  elapsedMs: number,
): Record<string, CompiledValue> {
  const pose = geometricMovePose(move, previousStyle, elapsedMs)
  return {
    x: logicalLength(pose.corner[0]),
    y: logicalLength(pose.corner[1]),
    width: logicalLength(pose.w),
    height: logicalLength(pose.h),
    ...(pose.oriented ? { rotate: pose.angle } : {}),
  }
}

/**
 * Carrier of a geometric move during its segment, or undefined once it is complete (the final
 * geometry is then written into the state by `resolveGeometricMove`). The centre, size and heading
 * follow the same model as `resolveGeometricMove`, relative to the untransformed layout box. The
 * rotation excludes a channel imposed by a simultaneous action: the transform writer applies it.
 *
 * - `moveStyle`: the style when the move action applied (its start geometry and pivot);
 * - `finalStyle`: the resolved style after every active action (rotation and scale held by the item);
 * - `segmentId`: name of the action that declares the move, published with its progress.
 */
export function resolveGeometricMoveCarrier(
  move: CompiledGeometryMove,
  moveStyle: CompiledRecord,
  finalStyle: CompiledRecord,
  imposed: readonly string[],
  elapsedMs: number,
  segmentId?: string,
): ResolvedTransformCarrier | undefined {
  const progress = transitionProgress(move.transition ?? {}, elapsedMs)
  if (progress >= 1) return undefined
  const pose = geometricMovePose(move, moveStyle, elapsedMs)
  return {
    center: pose.center,
    rotate: pose.oriented ? pose.angle : imposed.includes('rotate') ? 0 : readAngle(finalStyle.rotate),
    width: pose.w,
    height: pose.h,
    ...(pose.heading === undefined ? {} : { heading: pose.heading }),
    progress,
    ...(segmentId === undefined ? {} : { segmentId }),
  }
}

/** Pose of a geometric move at the elapsed time of its action, by the shared ACE calculation. */
function geometricMovePose(move: CompiledGeometryMove, style: CompiledRecord, elapsedMs: number): PathPose {
  const transition: CompiledMoveTransition = move.transition ?? {}
  const from = withGeometry(currentGeometry(style), move.from)
  return resolvePathPose({
    from,
    to: withGeometry(from, move.to),
    ...(transition.path === undefined ? {} : { path: transition.path }),
    progress: transitionProgress(transition, elapsedMs),
    pivot: readPivot(style['transform-origin']),
    angle: readAngle(style.rotate),
    ...(transition.orientToPath === undefined ? {} : { orientToPath: transition.orientToPath }),
    ...(transition.rotateOffset === undefined ? {} : { rotateOffset: transition.rotateOffset }),
  })
}

/** Eased progress of the move transition; without a duration the move is immediate, as `move`. */
function transitionProgress(transition: CompiledMoveTransition, elapsedMs: number): number {
  if (transition.duration === undefined) return 1
  return resolveTweenProgress(prepareTween({
    from: 0,
    to: 1,
    duration: transition.duration,
    ...(transition.delay === undefined ? {} : { delay: transition.delay }),
    ease: transition.ease ?? 'out(2)',
  }), elapsedMs)
}

/** Resolved geometry of the item: its style `x`, `y`, `width`, `height`. */
function currentGeometry(style: CompiledRecord): Partial<Geometry> {
  return {
    x: readLength(style.x) ?? 0,
    y: readLength(style.y) ?? 0,
    ...(readLength(style.width) === undefined ? {} : { w: readLength(style.width) }),
    ...(readLength(style.height) === undefined ? {} : { h: readLength(style.height) }),
  }
}

/** Overrides a geometry with the declared `x`, `y`, `w`, `h`. */
function withGeometry(base: Partial<Geometry>, declared: MoveGeometry | undefined): Geometry {
  const geometry = { ...base, ...declared }
  if (geometry.x === undefined || geometry.y === undefined || geometry.w === undefined || geometry.h === undefined) {
    throw new Error('A geometric move requires numeric x, y, w and h, declared or resolved.')
  }
  return geometry as Geometry
}

/** Reads one logical length or scalar. */
function readLength(value: CompiledValue | undefined): number | undefined {
  if (isCompiledLengthValue(value)) return value.value
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** Reads the current rotation in degrees: a number or a `deg` string; absent means 0. */
function readAngle(value: CompiledValue | undefined): number {
  if (value === undefined) return 0
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const match = typeof value === 'string' ? value.trim().match(/^(-?(?:\d+\.?\d*|\.\d+))deg$/) : null
  if (match === null) throw new Error('A geometric move requires a numeric rotation.')
  return Number(match[1])
}

/** Reads `transform-origin` as box fractions (percentages or keywords); absent means the center. */
function readPivot(value: CompiledValue | undefined): Point {
  if (typeof value !== 'string') return [0.5, 0.5]
  const parts = value.trim().split(/\s+/)
  const fraction = (part: string | undefined, axis: 'x' | 'y'): number => {
    if (part === undefined || part === 'center') return 0.5
    if (part === (axis === 'x' ? 'left' : 'top')) return 0
    if (part === (axis === 'x' ? 'right' : 'bottom')) return 1
    if (part.endsWith('%') && Number.isFinite(Number.parseFloat(part))) return Number.parseFloat(part) / 100
    throw new Error('A geometric move requires a transform-origin in percentages or keywords.')
  }
  return [fraction(parts[0], 'x'), fraction(parts[1], 'y')]
}

/** Logical length in the configured unit. */
function logicalLength(value: number): CompiledValue {
  return { kind: 'length', unit: SCENE_BUILD_CONFIG.logicalLengthUnit, value }
}

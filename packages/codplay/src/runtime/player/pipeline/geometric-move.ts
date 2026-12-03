import {
  prepareTween,
  resolvePathFrame,
  resolveTweenProgress,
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
  const current = currentGeometry(previousStyle)
  const from = withGeometry(current, move.from)
  const to = withGeometry(from, move.to)
  const transition: CompiledMoveTransition = move.transition ?? {}
  const progress = transitionProgress(transition, elapsedMs)
  const pivot = readPivot(previousStyle['transform-origin'])
  const baseAngle = readAngle(previousStyle.rotate)
  const w = lerp(from.w, to.w, progress)
  const h = lerp(from.h, to.h, progress)
  const startCenter = add([from.x, from.y], centerOffset(from.w, from.h, pivot, baseAngle))
  const endCenter = add([to.x, to.y], centerOffset(to.w, to.h, pivot, baseAngle))
  const frame = transition.path === undefined ? undefined : resolvePathFrame(transition.path, startCenter, endCenter, progress)
  const center: Point = frame?.point ?? [lerp(startCenter[0], endCenter[0], progress), lerp(startCenter[1], endCenter[1], progress)]
  const tangent = transition.orientToPath === true ? frame?.tangent ?? null : null
  const offset = transition.rotateOffset ?? { from: 0, to: 0 }
  const angle = tangent === null
    ? baseAngle
    : Math.atan2(tangent[1], tangent[0]) * 180 / Math.PI + lerp(offset.from, offset.to, progress)
  const corner = subtract(center, centerOffset(w, h, pivot, angle))
  return {
    x: logicalLength(corner[0]),
    y: logicalLength(corner[1]),
    width: logicalLength(w),
    height: logicalLength(h),
    ...(tangent === null ? {} : { rotate: angle }),
  }
}

/**
 * Carrier of a geometric move during its segment, or undefined once it is complete (the final
 * geometry is then written into the state by `resolveGeometricMove`). The centre, size and heading
 * follow the same model as `resolveGeometricMove`, relative to the untransformed layout box. The
 * rotation excludes a channel imposed by a simultaneous action: the transform writer applies it.
 *
 * - `moveStyle`: the style when the move action applied (its start geometry and pivot);
 * - `finalStyle`: the resolved style after every active action (rotation and scale held by the item).
 */
export function resolveGeometricMoveCarrier(
  move: CompiledGeometryMove,
  moveStyle: CompiledRecord,
  finalStyle: CompiledRecord,
  imposed: readonly string[],
  elapsedMs: number,
): ResolvedTransformCarrier | undefined {
  const transition: CompiledMoveTransition = move.transition ?? {}
  const progress = transitionProgress(transition, elapsedMs)
  if (progress >= 1) return undefined
  const from = withGeometry(currentGeometry(moveStyle), move.from)
  const to = withGeometry(from, move.to)
  const pivot = readPivot(moveStyle['transform-origin'])
  const baseAngle = readAngle(moveStyle.rotate)
  const startCenter = add([from.x, from.y], centerOffset(from.w, from.h, pivot, baseAngle))
  const endCenter = add([to.x, to.y], centerOffset(to.w, to.h, pivot, baseAngle))
  const frame = transition.path === undefined ? undefined : resolvePathFrame(transition.path, startCenter, endCenter, progress)
  const center: Point = frame?.point ?? [lerp(startCenter[0], endCenter[0], progress), lerp(startCenter[1], endCenter[1], progress)]
  const direction = frame?.tangent ?? subtract(endCenter, startCenter)
  const heading = direction[0] === 0 && direction[1] === 0
    ? undefined
    : Math.atan2(direction[1], direction[0]) * 180 / Math.PI
  const offset = transition.rotateOffset ?? { from: 0, to: 0 }
  const oriented = transition.orientToPath === true && frame?.tangent !== undefined && frame.tangent !== null
  const rotate = oriented
    ? heading! + lerp(offset.from, offset.to, progress)
    : imposed.includes('rotate') ? 0 : readAngle(finalStyle.rotate)
  return {
    center,
    rotate,
    width: lerp(from.w, to.w, progress),
    height: lerp(from.h, to.h, progress),
    ...(heading === undefined ? {} : { heading }),
  }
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

/** Offset from the box corner to its visual center, the box being rotated by `angle` around `pivot`. */
function centerOffset(w: number, h: number, pivot: Point, angle: number): Point {
  const origin: Point = [pivot[0] * w, pivot[1] * h]
  const radians = angle * Math.PI / 180
  const dx = w / 2 - origin[0]
  const dy = h / 2 - origin[1]
  return [
    origin[0] + Math.cos(radians) * dx - Math.sin(radians) * dy,
    origin[1] + Math.sin(radians) * dx + Math.cos(radians) * dy,
  ]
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

/** Linear interpolation. */
function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress
}

/** Adds two points. */
function add(left: Point, right: Point): Point {
  return [left[0] + right[0], left[1] + right[1]]
}

/** Subtracts two points. */
function subtract(left: Point, right: Point): Point {
  return [left[0] - right[0], left[1] - right[1]]
}

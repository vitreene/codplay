import { resolvePathFrame, type Path, type Point } from './path'

/** A box in logical lengths: its untransformed corner, its width and its height. */
export type PathPoseGeometry = Readonly<{ x: number; y: number; w: number; h: number }>

/** A box travelling from one geometry to another, at one eased progress of its trajectory. */
export type PathPoseInput = Readonly<{
  from: PathPoseGeometry
  to: PathPoseGeometry
  /** Prepared path of the trajectory between the two visual centres; absent means a straight line. */
  path?: Path
  /** Eased progress of the trajectory, in [0, 1]. */
  progress: number
  /** Pivot of the box (`transform-origin`), in box fractions. */
  pivot: Point
  /** Rotation of the box, in degrees, when it does not follow the path. */
  angle: number
  orientToPath?: boolean
  /** Offset added to the tangent heading, interpolated over the trajectory, in degrees. */
  rotateOffset?: Readonly<{ from: number; to: number }>
}>

/** Pose of a box on its trajectory. */
export type PathPose = Readonly<{
  /** Visual centre of the box, on the path. */
  center: Point
  /** Untransformed corner that puts the visual centre there, whatever the pivot. */
  corner: Point
  w: number
  h: number
  /** Rotation of the box: the tangent heading plus the offset when oriented, else the given angle. */
  angle: number
  /** Whether the rotation follows the path tangent. */
  oriented: boolean
  /** Heading of the trajectory in degrees (path tangent, else chord), when it is defined. */
  heading?: number
}>

/**
 * Places a box on its trajectory: its visual centre follows the path between the centres of the two
 * geometries, its size is interpolated, `orientToPath` turns it to the tangent heading plus the
 * interpolated `rotateOffset`, and its corner is solved so that the centre stays on the path whatever
 * the pivot. Pure: the same input gives the same pose, in Play as in Seek.
 */
export function resolvePathPose(input: PathPoseInput): PathPose {
  const { from, to, path, progress, pivot, angle } = input
  const startCenter = add([from.x, from.y], centerOffset(from.w, from.h, pivot, angle))
  const endCenter = add([to.x, to.y], centerOffset(to.w, to.h, pivot, angle))
  const frame = path === undefined ? undefined : resolvePathFrame(path, startCenter, endCenter, progress)
  const center: Point = frame?.point ?? [lerp(startCenter[0], endCenter[0], progress), lerp(startCenter[1], endCenter[1], progress)]
  const direction = frame?.tangent ?? subtract(endCenter, startCenter)
  const heading = direction[0] === 0 && direction[1] === 0 ? undefined : Math.atan2(direction[1], direction[0]) * 180 / Math.PI
  const oriented = input.orientToPath === true && frame?.tangent !== undefined && frame.tangent !== null
  const offset = input.rotateOffset ?? { from: 0, to: 0 }
  const poseAngle = oriented ? heading! + lerp(offset.from, offset.to, progress) : angle
  const w = lerp(from.w, to.w, progress)
  const h = lerp(from.h, to.h, progress)
  return {
    center,
    corner: subtract(center, centerOffset(w, h, pivot, poseAngle)),
    w,
    h,
    angle: poseAngle,
    oriented,
    ...(heading === undefined ? {} : { heading }),
  }
}

/** Offset from the box corner to its visual centre, the box being rotated by `angle` around `pivot`. */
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

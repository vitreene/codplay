import { invertMatrix, multiplyMatrix, resolvePath, resolvePathFrame, type Point } from 'ace'
import type { HtmlMatrix, HtmlPose } from './html-types'
import type { RelativeMotionPose } from './types'

/** Converts one world pose into the local coordinates of its parent pose. */
export function deriveRelativeMotionPose(parent: HtmlPose, child: HtmlPose): RelativeMotionPose {
  const inverse = invertMatrix(toAffine(parent))
  if (inverse === null) throw new Error('Motion graph cannot derive a pose from a singular parent.')
  const local = multiplyMatrix(inverse, toAffine(child))
  const childLayoutOrigin = child.layoutOrigin ?? child.origin
  const layoutOrigin = multiplyMatrix(inverse, {
    a: 1,
    b: 0,
    c: 0,
    d: 1,
    e: childLayoutOrigin.x,
    f: childLayoutOrigin.y,
  })
  return {
    origin: [local.e, local.f],
    layoutOrigin: [layoutOrigin.e, layoutOrigin.f],
    matrix: linear(local),
    width: child.localWidth,
    height: child.localHeight,
  }
}

/** Converts one root-relative HTML pose into a reusable attachment pose. */
export function decomposeRootMotionPose(pose: HtmlPose): RelativeMotionPose {
  return {
    origin: [pose.origin.x, pose.origin.y],
    layoutOrigin: [pose.layoutOrigin?.x ?? pose.origin.x, pose.layoutOrigin?.y ?? pose.origin.y],
    matrix: linear(pose.matrix),
    width: pose.localWidth,
    height: pose.localHeight,
  }
}

/** Composes one local attachment with a resolved parent world pose. */
export function composeMotionPose(parent: HtmlPose, local: RelativeMotionPose): HtmlPose {
  const parentAffine = toAffine(parent)
  const localAffine: HtmlMatrix = { ...local.matrix, e: local.origin[0], f: local.origin[1] }
  return poseFromAffine(multiplyMatrix(parentAffine, localAffine), parent.matrix, local.width, local.height)
}

/** Interpolates two resolved poses, including an optional authored path. */
export function interpolateMotionPose(
  from: HtmlPose,
  to: HtmlPose,
  progress: number,
  path?: Parameters<typeof resolvePath>[0],
  orientation?: Readonly<{ rotateOffset?: Readonly<{ from: number; to: number }> }>,
): HtmlPose {
  const matrix = interpolateLinearMatrix(from.matrix, to.matrix, progress)
  const width = lerp(from.localWidth, to.localWidth, progress)
  const height = lerp(from.localHeight, to.localHeight, progress)
  const fromAnchor = visualCenter(from)
  const toAnchor = visualCenter(to)
  const pathFrame = path === undefined || orientation === undefined
    ? undefined
    : resolvePathFrame(path, fromAnchor, toAnchor, progress)
  const pathPoint = path === undefined
    ? undefined
    : pathFrame?.point ?? resolvePath(path, fromAnchor, toAnchor, progress)
  const origin: Point = pathPoint === undefined
    ? [lerp(from.origin.x, to.origin.x, progress), lerp(from.origin.y, to.origin.y, progress)]
    : originFromVisualCenter(pathPoint, matrix, width, height)
  const heading = resolveMotionHeading(fromAnchor, toAnchor, progress, path, pathFrame)
  const pose = withHeading(
    poseFromAffine({ ...matrix, e: origin[0], f: origin[1] }, to.parentMatrix, width, height),
    heading,
  )
  if (pathFrame?.tangent === null || pathFrame?.tangent === undefined) return pose

  const rotateOffset = orientation?.rotateOffset
  const offset = lerp(rotateOffset?.from ?? 0, rotateOffset?.to ?? 0, progress) * Math.PI / 180
  return withHeading(alignMotionPoseToTangent(pose, pathFrame.tangent, offset), heading)
}

/**
 * Heading of a trajectory at `progress`, in degrees: the path tangent, or the straight direction
 * between the two centres. Undefined when the direction is null.
 */
function resolveMotionHeading(
  fromAnchor: Point,
  toAnchor: Point,
  progress: number,
  path: Parameters<typeof resolvePath>[0] | undefined,
  pathFrame: ReturnType<typeof resolvePathFrame> | undefined,
): number | undefined {
  const tangent = path === undefined
    ? undefined
    : (pathFrame ?? resolvePathFrame(path, fromAnchor, toAnchor, progress)).tangent
  const direction: Point = tangent ?? [toAnchor[0] - fromAnchor[0], toAnchor[1] - fromAnchor[1]]
  if (direction[0] === 0 && direction[1] === 0) return undefined
  return Math.atan2(direction[1], direction[0]) * 180 / Math.PI
}

/** Attaches a trajectory heading to one pose. */
export function withHeading(pose: HtmlPose, heading: number | undefined): HtmlPose {
  return heading === undefined ? pose : { ...pose, heading }
}

/** Rebuilds one pose around its visual center after an explicit size policy. */
export function resizeMotionPose(pose: HtmlPose, width: number, height: number): HtmlPose {
  if (pose.localWidth === width && pose.localHeight === height) return pose
  const center = visualCenter(pose)
  const origin = originFromVisualCenter(center, pose.matrix, width, height)
  return withHeading(
    poseFromAffine({ ...pose.matrix, e: origin[0], f: origin[1] }, pose.parentMatrix, width, height),
    pose.heading,
  )
}

/** Derives a virtual source pose so a retarget keeps its phase and authored path. */
export function extrapolateMotionPoseAtProgress(
  current: HtmlPose,
  destination: HtmlPose,
  progress: number,
  path?: Parameters<typeof resolvePath>[0],
): HtmlPose {
  const clamped = Math.min(1 - 1e-6, Math.max(1e-6, progress))
  const inverseRemaining = 1 / (1 - clamped)
  const currentParts = decomposeLinearMatrix(current.matrix)
  const destinationParts = decomposeLinearMatrix(destination.matrix)
  // Inverse of `interpolateLinearMatrix`: replaying the segment from this source at `progress`
  // yields the current pose, provided the remaining turn stays within π·(1 − progress).
  const matrix = composeLinearMatrix({
    angle: destinationParts.angle - wrapAngle(destinationParts.angle - currentParts.angle) * inverseRemaining,
    scaleX: (currentParts.scaleX - destinationParts.scaleX * clamped) * inverseRemaining,
    scaleY: (currentParts.scaleY - destinationParts.scaleY * clamped) * inverseRemaining,
    shear: (currentParts.shear - destinationParts.shear * clamped) * inverseRemaining,
  })
  const width = (current.localWidth - destination.localWidth * clamped) * inverseRemaining
  const height = (current.localHeight - destination.localHeight * clamped) * inverseRemaining
  const currentAnchor = visualCenter(current)
  const destinationAnchor = visualCenter(destination)
  const sourceAnchor = path === undefined
    ? [
        (current.origin.x - destination.origin.x * clamped) * inverseRemaining,
        (current.origin.y - destination.origin.y * clamped) * inverseRemaining,
      ] as Point
    : solvePathSourceAnchor(path, currentAnchor[0], currentAnchor[1], destinationAnchor[0], destinationAnchor[1], clamped)
  const origin = path === undefined
    ? sourceAnchor
    : originFromVisualCenter(sourceAnchor, matrix, width, height)
  return poseFromAffine({ ...matrix, e: origin[0], f: origin[1] }, current.parentMatrix, width, height)
}

/** Creates the identity root pose used while resolving root-relative snapshots. */
export function createMotionRootPose(): HtmlPose {
  const matrix = identityMatrix()
  return {
    rect: { left: 0, top: 0, width: 0, height: 0 },
    origin: { x: 0, y: 0 },
    matrix,
    parentMatrix: matrix,
    rotationMatrix: matrix,
    scaleX: 1,
    scaleY: 1,
    localWidth: 0,
    localHeight: 0,
    frameWidth: 0,
    frameHeight: 0,
  }
}

/** Reports whether two local attachments differ geometrically. */
export function sameRelativeMotionPose(left: RelativeMotionPose, right: RelativeMotionPose, epsilon = 0.001): boolean {
  return nearly(left.origin[0], right.origin[0], epsilon)
    && nearly(left.origin[1], right.origin[1], epsilon)
    && nearly(left.matrix.a, right.matrix.a, epsilon)
    && nearly(left.matrix.b, right.matrix.b, epsilon)
    && nearly(left.matrix.c, right.matrix.c, epsilon)
    && nearly(left.matrix.d, right.matrix.d, epsilon)
    && nearly(left.width, right.width, epsilon)
    && nearly(left.height, right.height, epsilon)
}

/** Converts one HTML pose to its complete affine matrix. */
function toAffine(pose: HtmlPose): HtmlMatrix {
  return { ...pose.matrix, e: pose.origin.x, f: pose.origin.y }
}

/** Rebuilds all derived HTML pose fields from one affine matrix. */
function poseFromAffine(affine: HtmlMatrix, parentMatrix: HtmlMatrix, width: number, height: number): HtmlPose {
  const matrix = linear(affine)
  const bounds = transformedBounds(matrix, width, height)
  const scaleX = Math.max(1e-6, Math.hypot(matrix.a, matrix.b))
  const scaleY = Math.max(1e-6, Math.hypot(matrix.c, matrix.d))
  return {
    rect: {
      left: affine.e + bounds.left,
      top: affine.f + bounds.top,
      width: bounds.width,
      height: bounds.height,
    },
    origin: { x: affine.e, y: affine.f },
    matrix,
    parentMatrix: linear(parentMatrix),
    rotationMatrix: {
      a: matrix.a / scaleX,
      b: matrix.b / scaleX,
      c: matrix.c / scaleY,
      d: matrix.d / scaleY,
      e: 0,
      f: 0,
    },
    scaleX,
    scaleY,
    localWidth: width,
    localHeight: height,
    frameWidth: width * scaleX,
    frameHeight: height * scaleY,
  }
}

/** Reads the affine visual center without measuring or deriving an AABB. */
function visualCenter(pose: HtmlPose): Point {
  return [
    pose.origin.x + pose.matrix.a * pose.localWidth / 2 + pose.matrix.c * pose.localHeight / 2,
    pose.origin.y + pose.matrix.b * pose.localWidth / 2 + pose.matrix.d * pose.localHeight / 2,
  ]
}

/** Converts an affine visual center back to the local-box origin. */
function originFromVisualCenter(center: Point, matrix: HtmlMatrix, width: number, height: number): Point {
  return [
    center[0] - matrix.a * width / 2 - matrix.c * height / 2,
    center[1] - matrix.b * width / 2 - matrix.d * height / 2,
  ]
}

/** Rotates the world-space linear transform to the path heading while preserving its center. */
function alignMotionPoseToTangent(pose: HtmlPose, tangent: Point, offsetRadians: number): HtmlPose {
  const currentAngle = Math.atan2(pose.matrix.b, pose.matrix.a)
  const targetAngle = Math.atan2(tangent[1], tangent[0]) + offsetRadians
  const rotation = targetAngle - currentAngle
  const cosine = Math.cos(rotation)
  const sine = Math.sin(rotation)
  const matrix: HtmlMatrix = {
    a: cosine * pose.matrix.a - sine * pose.matrix.b,
    b: sine * pose.matrix.a + cosine * pose.matrix.b,
    c: cosine * pose.matrix.c - sine * pose.matrix.d,
    d: sine * pose.matrix.c + cosine * pose.matrix.d,
    e: 0,
    f: 0,
  }
  const center = visualCenter(pose)
  const origin = originFromVisualCenter(center, matrix, pose.localWidth, pose.localHeight)
  return poseFromAffine({ ...matrix, e: origin[0], f: origin[1] }, pose.parentMatrix, pose.localWidth, pose.localHeight)
}

/** Solves the virtual source AABB required to preserve a curved path phase. */
function solvePathSourceAnchor(
  path: Parameters<typeof resolvePath>[0],
  currentX: number,
  currentY: number,
  destinationX: number,
  destinationY: number,
  progress: number,
): Point {
  const [pathX, pathY] = resolvePath(path, [0, 0], [1, 0], progress)
  const remaining = 1 - pathX
  const determinant = remaining * remaining + pathY * pathY
  if (determinant < 1e-9) return [currentX, currentY]

  const rightX = currentX - pathX * destinationX + pathY * destinationY
  const rightY = currentY - pathY * destinationX - pathX * destinationY
  return [
    (remaining * rightX - pathY * rightY) / determinant,
    (pathY * rightX + remaining * rightY) / determinant,
  ]
}

/** Computes transformed bounds for one local rectangle. */
function transformedBounds(matrix: HtmlMatrix, width: number, height: number): { left: number; top: number; width: number; height: number } {
  const points: readonly Point[] = [
    [0, 0],
    [matrix.a * width, matrix.b * width],
    [matrix.c * height, matrix.d * height],
    [matrix.a * width + matrix.c * height, matrix.b * width + matrix.d * height],
  ]
  const left = Math.min(...points.map((point) => point[0]))
  const right = Math.max(...points.map((point) => point[0]))
  const top = Math.min(...points.map((point) => point[1]))
  const bottom = Math.max(...points.map((point) => point[1]))
  return { left, top, width: right - left, height: bottom - top }
}

/** Removes translation from one affine matrix. */
function linear(matrix: HtmlMatrix): HtmlMatrix {
  return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, e: 0, f: 0 }
}

/** Creates one affine identity. */
function identityMatrix(): HtmlMatrix {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }
}

/** Linear part of a pose split as `R(angle) · [[scaleX, shear], [0, scaleY]]`. */
type LinearMatrixParts = Readonly<{ angle: number; scaleX: number; scaleY: number; shear: number }>

/**
 * Interpolates two linear matrices through their rotation, scales and shear: the rotation turns by
 * the shortest arc and never shrinks the pose, unlike a component-wise blend of two rotations.
 * The endpoints are returned unchanged.
 */
function interpolateLinearMatrix(from: HtmlMatrix, to: HtmlMatrix, progress: number): HtmlMatrix {
  if (progress === 0) return linear(from)
  if (progress === 1) return linear(to)
  const start = decomposeLinearMatrix(from)
  const end = decomposeLinearMatrix(to)
  return composeLinearMatrix({
    angle: start.angle + wrapAngle(end.angle - start.angle) * progress,
    scaleX: lerp(start.scaleX, end.scaleX, progress),
    scaleY: lerp(start.scaleY, end.scaleY, progress),
    shear: lerp(start.shear, end.shear, progress),
  })
}

/** Splits a linear matrix into rotation, scales and shear; a reflection keeps a negative `scaleY`. */
function decomposeLinearMatrix(matrix: HtmlMatrix): LinearMatrixParts {
  const scaleX = Math.hypot(matrix.a, matrix.b)
  if (scaleX < 1e-12) return { angle: 0, scaleX: 0, scaleY: matrix.d, shear: matrix.c }
  return {
    angle: Math.atan2(matrix.b, matrix.a),
    scaleX,
    scaleY: (matrix.a * matrix.d - matrix.b * matrix.c) / scaleX,
    shear: (matrix.a * matrix.c + matrix.b * matrix.d) / scaleX,
  }
}

/** Recomposes `R(angle) · [[scaleX, shear], [0, scaleY]]` as a linear matrix. */
function composeLinearMatrix(parts: LinearMatrixParts): HtmlMatrix {
  const cosine = Math.cos(parts.angle)
  const sine = Math.sin(parts.angle)
  return {
    a: cosine * parts.scaleX,
    b: sine * parts.scaleX,
    c: cosine * parts.shear - sine * parts.scaleY,
    d: sine * parts.shear + cosine * parts.scaleY,
    e: 0,
    f: 0,
  }
}

/** Brings an angle difference into ]−π, π], the shortest arc. */
function wrapAngle(radians: number): number {
  return radians - 2 * Math.PI * Math.ceil((radians - Math.PI) / (2 * Math.PI))
}

/** Interpolates one scalar component. */
function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress
}

/** Compares one scalar with a host-measurement tolerance. */
function nearly(left: number, right: number, epsilon: number): boolean {
  return Math.abs(left - right) <= epsilon
}

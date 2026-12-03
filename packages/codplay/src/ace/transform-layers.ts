import {
  createRotateMatrix,
  createScaleMatrix,
  createTranslateMatrix,
  invertMatrix,
  multiplyMatrix,
  transformPoint,
  type Matrix2D,
  type MatrixPoint,
} from './matrix-2d'

/**
 * Composition of transform layers over a carrier pose.
 *
 * All values are logical lengths in the parent coordinate system; angles are degrees. The carrier is
 * the affine pose of the item's local box (local point → parent point), produced by `move` or by the
 * item's own state channels. Each layer adds a linear part around the item's pivot and a translation,
 * expressed on axes turned by `axisAngle` (0: parent axes; the path heading with `orientToPath`).
 *
 * ```
 * q = P · pivot
 * M = T(Σ R(α)·d) · T(q) · Πₖ R(αₖ)·Lₖ·R(−αₖ) · T(−q) · P
 * ```
 *
 * The pivot follows the carrier: `M · pivot = q + Σ R(α)·d`, whatever the layers' linear parts.
 */

/** One additive transform layer, resolved at one instant. */
export type TransformLayer = Readonly<{
  /** Linear part (rotation, scale) applied around the pivot; translation fields are ignored. */
  linear: Matrix2D
  /** Translation of the layer, on its own axes. */
  translate: MatrixPoint
  /** Rotation of the layer axes relative to the parent axes, in degrees. */
  axisAngle: number
}>

/** Channels of one linear transform, in the CSS application order `rotate` then `scale`. */
export type TransformLinearChannels = Readonly<{
  rotate?: number
  scaleX?: number
  scaleY?: number
}>

/** Builds the linear part `R(rotate) · S(scaleX, scaleY)` of one set of channels. */
export function createTransformLinear(channels: TransformLinearChannels): Matrix2D {
  const rotation = createRotateMatrix(((channels.rotate ?? 0) * Math.PI) / 180)
  const scale = createScaleMatrix(channels.scaleX ?? 1, channels.scaleY ?? 1)
  return multiplyMatrix(rotation, scale)
}

/**
 * Builds the carrier pose of an item placed by its own channels, as CSS projects them: the box sits at
 * `layoutOrigin`, then `translate(x, y)` and the linear part apply around `pivot`.
 *
 * `P = T(layoutOrigin + pivot + translate) · linear · T(−pivot)`
 */
export function createChannelCarrier(
  layoutOrigin: MatrixPoint,
  pivot: MatrixPoint,
  translate: MatrixPoint,
  linear: Matrix2D,
): Matrix2D {
  return multiplyMatrix(
    createTranslateMatrix(
      layoutOrigin[0] + pivot[0] + translate[0],
      layoutOrigin[1] + pivot[1] + translate[1],
    ),
    multiplyMatrix(linearOnly(linear), createTranslateMatrix(-pivot[0], -pivot[1])),
  )
}

/**
 * Composes the layers over the carrier pose and returns the presented pose `M` of the local box.
 * Layers are applied in their array order (the order of the active actions); without layers `M = P`.
 */
export function composeTransformLayers(
  carrier: Matrix2D,
  pivot: MatrixPoint,
  layers: readonly TransformLayer[],
): Matrix2D {
  if (layers.length === 0) return carrier
  const anchor = transformPoint(carrier, pivot)
  let linear: Matrix2D = createTranslateMatrix(0, 0)
  let offsetX = 0
  let offsetY = 0
  for (const layer of layers) {
    const axes = createRotateMatrix((layer.axisAngle * Math.PI) / 180)
    const axesInverse = createRotateMatrix((-layer.axisAngle * Math.PI) / 180)
    linear = multiplyMatrix(multiplyMatrix(axes, multiplyMatrix(linearOnly(layer.linear), axesInverse)), linear)
    const [dx, dy] = transformPoint(axes, layer.translate)
    offsetX += dx
    offsetY += dy
  }
  const aroundAnchor = multiplyMatrix(
    createTranslateMatrix(anchor[0] + offsetX, anchor[1] + offsetY),
    multiplyMatrix(linear, createTranslateMatrix(-anchor[0], -anchor[1])),
  )
  return multiplyMatrix(aroundAnchor, carrier)
}

/**
 * Expresses a presented pose as the matrix written on the element, whose CSS `transform-origin` is
 * `origin` and whose untransformed box sits at `layoutOrigin`:
 *
 * `X = T(−origin) · T(−layoutOrigin) · M · T(origin)`
 *
 * For an item placed by its channels alone, `X` equals `translate(x, y)` followed by its linear part.
 */
export function projectTransformAroundOrigin(
  pose: Matrix2D,
  layoutOrigin: MatrixPoint,
  origin: MatrixPoint,
): Matrix2D {
  return multiplyMatrix(
    createTranslateMatrix(-origin[0] - layoutOrigin[0], -origin[1] - layoutOrigin[1]),
    multiplyMatrix(pose, createTranslateMatrix(origin[0], origin[1])),
  )
}

/**
 * Returns the part of a measured matrix that does not come from a known one: `measured · known⁻¹`.
 * Used by the capture to isolate the contribution of a CSS rule; null when `known` is singular.
 */
export function isolateTransformContribution(measured: Matrix2D, known: Matrix2D): Matrix2D | null {
  const inverse = invertMatrix(known)
  return inverse === null ? null : multiplyMatrix(measured, inverse)
}

/** Drops the translation of a matrix. */
function linearOnly(matrix: Matrix2D): Matrix2D {
  return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, e: 0, f: 0 }
}

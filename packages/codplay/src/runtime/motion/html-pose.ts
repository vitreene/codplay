import { createTranslateMatrix, isolateTransformContribution, multiplyMatrix } from 'ace'
import type { HtmlMatrix, HtmlPose } from './html-types'

const IDENTITY_MATRIX: HtmlMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

type HtmlWorldGeometry = Readonly<{
  origin: { x: number; y: number }
  layoutOrigin: { x: number; y: number }
  matrix: HtmlMatrix
}>

type HtmlLocalBox = Readonly<{ width: number | null; height: number | null }>

/**
 * Matrices of the `transform` CodPlay writes on one perso root at the captured instant, applied around
 * the CSS `transform-origin`, translations in CSS pixels: `written` is the matrix on the element;
 * `base` the same composition without layers nor imposed channels (plan
 * `transform-layer-composition-plan.md`, action 7).
 */
export type HtmlOwnTransformMatrices = Readonly<{ written: HtmlMatrix; base: HtmlMatrix }>

/**
 * Gives the matrices of one node whose `transform` CodPlay writes. Undefined keeps the measured
 * transform: an internal part of a component, or a perso whose base equals what was written.
 */
export type HtmlOwnTransformSource = (node: Element) => HtmlOwnTransformMatrices | undefined

/** Shared read context for one explicit HTML geometry transaction. */
export type HtmlPoseCaptureContext = Readonly<{
  /** Stops world-geometry traversal at the local motion container. */
  boundaryRoot?: Element
  /** Written matrices of perso roots: their captured transform is `K · base` instead of the measure. */
  ownTransforms?: HtmlOwnTransformSource
  geometries: Map<Element, HtmlWorldGeometry>
  poses: Map<Element, HtmlPose>
  localBoxes: Map<Element, HtmlLocalBox>
  computedStyles: Map<Element, CSSStyleDeclaration | undefined>
}>

/**
 * Creates one cache shared by all poses captured in one boundary transaction. With `ownTransforms`,
 * the transform of a perso root comes from its written matrices (`captureBoundOwnTransform`).
 */
export function createHtmlPoseCaptureContext(
  boundaryRoot?: Element,
  ownTransforms?: HtmlOwnTransformSource,
): HtmlPoseCaptureContext {
  return {
    ...(boundaryRoot === undefined ? {} : { boundaryRoot }),
    ...(ownTransforms === undefined ? {} : { ownTransforms }),
    geometries: new Map(),
    poses: new Map(),
    localBoxes: new Map(),
    computedStyles: new Map(),
  }
}

/** Parses one computed rotate value to radians. */
function parseRotateToRadians(value: string): number {
  if (!value || value === 'none') return 0
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) return 0
  if (value.endsWith('rad')) return parsed
  if (value.endsWith('grad')) return (parsed * Math.PI) / 200
  if (value.endsWith('turn')) return parsed * 2 * Math.PI
  return (parsed * Math.PI) / 180
}

/** Parses one computed scale value to x/y factors. */
function parseScaleFactors(value: string): { sx: number; sy: number } {
  if (!value || value === 'none') return { sx: 1, sy: 1 }
  const parts = value.split(/\s+/).map((part) => Number.parseFloat(part))
  const sx = Number.isFinite(parts[0]) ? parts[0]! : 1
  const sy = Number.isFinite(parts[1]) ? parts[1]! : sx
  return { sx, sy }
}

/** Converts a viewport delta into the local coordinate system of a parent. */
export function worldDeltaToLocalDelta(
  matrix: HtmlMatrix,
  worldDeltaX: number,
  worldDeltaY: number,
): { x: number; y: number } {
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c
  if (Math.abs(determinant) < 1e-8) return { x: worldDeltaX, y: worldDeltaY }

  return {
    x: (matrix.d * worldDeltaX - matrix.c * worldDeltaY) / determinant,
    y: (-matrix.b * worldDeltaX + matrix.a * worldDeltaY) / determinant,
  }
}

/** Parses the browser 2D matrix formats needed by the standalone HTML host. */
function parseCssMatrix(transform: string): HtmlMatrix {
  if (transform === '' || transform === 'none') return { ...IDENTITY_MATRIX }

  const matrix2d = transform.match(/^matrix\(([^)]+)\)$/)
  if (matrix2d !== null) {
    const values = matrix2d[1].split(',').map((value) => Number(value.trim()))
    if (values.length === 6 && values.every((value) => Number.isFinite(value))) {
      return { a: values[0]!, b: values[1]!, c: values[2]!, d: values[3]!, e: values[4]!, f: values[5]! }
    }
  }

  const matrix3d = transform.match(/^matrix3d\(([^)]+)\)$/)
  if (matrix3d !== null) {
    const values = matrix3d[1].split(',').map((value) => Number(value.trim()))
    if (values.length === 16 && values.every((value) => Number.isFinite(value))) {
      return { a: values[0]!, b: values[1]!, c: values[4]!, d: values[5]!, e: values[12]!, f: values[13]! }
    }
  }

  return { ...IDENTITY_MATRIX }
}

/** Reads the own matrix including individual CSS rotate and scale properties. */
function captureNodeOwnMatrix(computed: CSSStyleDeclaration | undefined): HtmlMatrix {
  if (computed === undefined) return { ...IDENTITY_MATRIX }
  const transform = parseCssMatrix(computed.transform && computed.transform.length > 0 ? computed.transform : 'none')
  const { sx, sy } = parseScaleFactors(computed.scale)
  const theta = parseRotateToRadians(computed.rotate)
  const scale: HtmlMatrix = { a: sx, b: 0, c: 0, d: sy, e: 0, f: 0 }
  const cosine = Math.cos(theta)
  const sine = Math.sin(theta)
  const rotate: HtmlMatrix = { a: cosine, b: sine, c: -sine, d: cosine, e: 0, f: 0 }
  return multiplyMatrix(rotate, multiplyMatrix(scale, transform))
}

/** Measures local box dimensions without deriving them from the transformed AABB. */
function measureLocalBox(node: Element, context: HtmlPoseCaptureContext): HtmlLocalBox {
  const cached = context.localBoxes.get(node)
  if (cached !== undefined) return cached
  const computed = readComputedStyle(node, context)
  const computedWidth = Number.parseFloat(computed?.width ?? '')
  const computedHeight = Number.parseFloat(computed?.height ?? '')
  const width = Number.isFinite(computedWidth) && computedWidth > 0 ? computedWidth : null
  const height = Number.isFinite(computedHeight) && computedHeight > 0 ? computedHeight : null

  const box = node instanceof HTMLElement
    ? {
      width: width
        ?? (node.offsetWidth > 0 ? node.offsetWidth : null)
        ?? (node.clientWidth > 0 ? node.clientWidth : null),
      height: height
        ?? (node.offsetHeight > 0 ? node.offsetHeight : null)
        ?? (node.clientHeight > 0 ? node.clientHeight : null),
    }
    : {
      width,
      height,
    }

  context.localBoxes.set(node, box)
  return box
}

/** Reads one CSS length used by an individual transform property. */
function parseLengthPx(value: string | undefined, reference: number): number {
  if (value === undefined) return 0
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed)) return 0
  return value.endsWith('%') ? (parsed / 100) * reference : parsed
}

/**
 * Reads the layout offset of one node from the border-box origin of its immediate parent. Layout
 * offsets (`offsetLeft`/`offsetTop`) start at the padding edge of the offset parent: when the parent
 * is the offset parent, its border (`clientLeft`/`clientTop`) is added; when the parent lies between
 * the node and the offset parent, the difference of both offsets already starts at the parent's
 * border-box origin, border included.
 */
function captureLayoutOffset(
  node: Element,
  parent: Element | null,
  context: HtmlPoseCaptureContext,
): { x: number; y: number } {
  if (!(node instanceof HTMLElement)) return { x: 0, y: 0 }
  const scrollingParent = parent instanceof HTMLElement
    && parent !== node.ownerDocument.scrollingElement
    && readComputedStyle(node, context)?.position !== 'fixed'
    ? parent
    : null
  const scrollX = scrollingParent?.scrollLeft ?? 0
  const scrollY = scrollingParent?.scrollTop ?? 0
  const offsetParent = node.offsetParent instanceof HTMLElement ? node.offsetParent : null
  const nodePosition = captureOffsetToOffsetParent(node, offsetParent)
  if (!(parent instanceof HTMLElement) || offsetParent === parent) {
    return {
      x: nodePosition.x + (offsetParent === parent && parent instanceof HTMLElement ? parent.clientLeft : 0) - scrollX,
      y: nodePosition.y + (offsetParent === parent && parent instanceof HTMLElement ? parent.clientTop : 0) - scrollY,
    }
  }

  const parentPosition = captureOffsetToOffsetParent(parent, offsetParent)
  return {
    x: nodePosition.x - parentPosition.x - scrollX,
    y: nodePosition.y - parentPosition.y - scrollY,
  }
}

/** Sums layout offsets until one shared offset parent is reached. */
function captureOffsetToOffsetParent(node: HTMLElement, target: HTMLElement | null): { x: number; y: number } {
  let x = node.offsetLeft
  let y = node.offsetTop
  let current = node.offsetParent instanceof HTMLElement ? node.offsetParent : null
  while (current !== null && current !== target) {
    x += current.offsetLeft
    y += current.offsetTop
    current = current.offsetParent instanceof HTMLElement ? current.offsetParent : null
  }
  return { x, y }
}

/** Captures the linear matrix and visual displacement of one node in parent space. */
function captureOwnTransform(
  computed: CSSStyleDeclaration | undefined,
  localWidth: number,
  localHeight: number,
): {
  matrix: HtmlMatrix
  displacement: { x: number; y: number }
} {
  const matrix = captureNodeOwnMatrix(computed)
  const linearMatrix: HtmlMatrix = { ...matrix, e: 0, f: 0 }
  const translate = computed?.translate ?? 'none'
  const translateParts = translate === 'none' ? [] : translate.split(/\s+/).filter(Boolean)
  const { x: originX, y: originY } = readTransformOrigin(computed, localWidth, localHeight)
  const translateX = parseLengthPx(translateParts[0], localWidth)
  const translateY = parseLengthPx(translateParts[1], localHeight)

  return {
    matrix: linearMatrix,
    displacement: {
      x: matrix.e + translateX + originX - (linearMatrix.a * originX + linearMatrix.c * originY),
      y: matrix.f + translateY + originY - (linearMatrix.b * originX + linearMatrix.d * originY),
    },
  }
}

/** Reads the computed `transform-origin` of one node, in pixels of its local box. */
function readTransformOrigin(
  computed: CSSStyleDeclaration | undefined,
  localWidth: number,
  localHeight: number,
): { x: number; y: number } {
  const originParts = (computed?.transformOrigin ?? '').split(/\s+/).filter(Boolean)
  return {
    x: parseLengthPx(originParts[0], localWidth / 2),
    y: parseLengthPx(originParts[1], localHeight / 2),
  }
}

/**
 * Own transform of one node at a captured bound (plan `transform-layer-composition-plan.md`, action 7).
 *
 * For a perso root whose writer gives its matrices, the measured transform `A` holds the written
 * matrix and what CSS rules add to it (a class applied with `move`). With `o` the CSS pivot:
 *
 * ```
 * W = T(o) · written · T(−o)     B = T(o) · base · T(−o)
 * K = A · W⁻¹                    own = K · B
 * ```
 *
 * The bound then holds the class contribution and the base of the state, without layers nor imposed
 * channels. Other nodes, and a singular written matrix, keep the measurement.
 */
function captureBoundOwnTransform(
  node: Element,
  computed: CSSStyleDeclaration | undefined,
  measured: Readonly<{ matrix: HtmlMatrix; displacement: { x: number; y: number } }>,
  localWidth: number,
  localHeight: number,
  context: HtmlPoseCaptureContext,
): { matrix: HtmlMatrix; displacement: { x: number; y: number } } {
  const matrices = context.ownTransforms?.(node)
  if (matrices === undefined) return measured
  const origin = readTransformOrigin(computed, localWidth, localHeight)
  const contribution = isolateTransformContribution(
    { ...measured.matrix, e: measured.displacement.x, f: measured.displacement.y },
    aroundOrigin(matrices.written, origin),
  )
  if (contribution === null) return measured
  const own = multiplyMatrix(contribution, aroundOrigin(matrices.base, origin))
  return {
    matrix: { a: own.a, b: own.b, c: own.c, d: own.d, e: 0, f: 0 },
    displacement: { x: own.e, y: own.f },
  }
}

/** Applies a matrix around a pivot, as CSS applies `transform` around `transform-origin`. */
function aroundOrigin(matrix: HtmlMatrix, origin: { x: number; y: number }): HtmlMatrix {
  return multiplyMatrix(
    createTranslateMatrix(origin.x, origin.y),
    multiplyMatrix(matrix, createTranslateMatrix(-origin.x, -origin.y)),
  )
}

/** Composes layout offsets, authored pivots and ancestor matrices without measuring item AABBs. */
function captureWorldGeometry(node: Element, context: HtmlPoseCaptureContext): HtmlWorldGeometry {
  const existing = context.geometries.get(node)
  if (existing !== undefined) return existing

  const parent = resolveCaptureParent(node, context)
  const parentGeometry: HtmlWorldGeometry = parent === null
    ? { origin: { x: 0, y: 0 }, layoutOrigin: { x: 0, y: 0 }, matrix: { ...IDENTITY_MATRIX } }
    : captureWorldGeometry(parent, context)
  const localBox = measureLocalBox(node, context)
  const localWidth = localBox.width ?? 0
  const localHeight = localBox.height ?? 0
  const layoutOffset = captureLayoutOffset(node, parent, context)
  const computed = readComputedStyle(node, context)
  const measuredTransform = captureOwnTransform(computed, localWidth, localHeight)
  const ownTransform = captureBoundOwnTransform(node, computed, measuredTransform, localWidth, localHeight, context)
  const matrix = multiplyMatrix(parentGeometry.matrix, ownTransform.matrix)
  const localOrigin = {
    x: layoutOffset.x + ownTransform.displacement.x,
    y: layoutOffset.y + ownTransform.displacement.y,
  }
  const affineOrigin = {
    x: parentGeometry.origin.x + parentGeometry.matrix.a * localOrigin.x + parentGeometry.matrix.c * localOrigin.y,
    y: parentGeometry.origin.y + parentGeometry.matrix.b * localOrigin.x + parentGeometry.matrix.d * localOrigin.y,
  }
  const layoutOrigin = {
    x: parentGeometry.origin.x + parentGeometry.matrix.a * layoutOffset.x + parentGeometry.matrix.c * layoutOffset.y,
    y: parentGeometry.origin.y + parentGeometry.matrix.b * layoutOffset.x + parentGeometry.matrix.d * layoutOffset.y,
  }
  const origin = parent === null
    ? captureBoundRootOrigin(node, measuredTransform, ownTransform, layoutOffset, localWidth, localHeight, context)
    : affineOrigin
  const geometry: HtmlWorldGeometry = { origin, layoutOrigin, matrix }
  context.geometries.set(node, geometry)
  return geometry
}

/**
 * Anchors the capture root on its rendered rectangle, which carries the measured transform; a bound
 * transform that differs from it moves the anchored origin by the difference of the displacements
 * (the root has no parent matrix).
 */
function captureBoundRootOrigin(
  node: Element,
  measured: Readonly<{ matrix: HtmlMatrix; displacement: { x: number; y: number } }>,
  own: Readonly<{ matrix: HtmlMatrix; displacement: { x: number; y: number } }>,
  layoutOffset: { x: number; y: number },
  localWidth: number,
  localHeight: number,
  context: HtmlPoseCaptureContext,
): { x: number; y: number } {
  const anchored = captureRootWorldOrigin(node, measured.matrix, localWidth, localHeight, {
    x: layoutOffset.x + measured.displacement.x,
    y: layoutOffset.y + measured.displacement.y,
  }, context)
  return {
    x: anchored.x + own.displacement.x - measured.displacement.x,
    y: anchored.y + own.displacement.y - measured.displacement.y,
  }
}

/** Anchors the capture root once in world space; descendant geometry stays entirely affine. */
function captureRootWorldOrigin(
  node: Element,
  matrix: HtmlMatrix,
  localWidth: number,
  localHeight: number,
  fallback: { x: number; y: number },
  context: HtmlPoseCaptureContext,
): { x: number; y: number } {
  const rect = node.getBoundingClientRect()
  const hasUsableRect = Number.isFinite(rect.left)
    && Number.isFinite(rect.top)
    && !(localWidth > 0 && rect.width === 0)
    && !(localHeight > 0 && rect.height === 0)
  if (!hasUsableRect) return fallback

  const computed = readComputedStyle(node, context)
  const contentBox = computed?.boxSizing !== 'border-box'
  const widthInsets = contentBox && Number.parseFloat(computed?.width ?? '') > 0
    ? ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'] as const
    : []
  const heightInsets = contentBox && Number.parseFloat(computed?.height ?? '') > 0
    ? ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'] as const
    : []
  const width = widthInsets.reduce((size, property) => size + (Number.parseFloat(computed?.[property] ?? '') || 0), localWidth)
  const height = heightInsets.reduce((size, property) => size + (Number.parseFloat(computed?.[property] ?? '') || 0), localHeight)
  const bounds = transformedBounds(matrix, width, height)
  const scrollX = node.ownerDocument.defaultView?.scrollX ?? 0
  const scrollY = node.ownerDocument.defaultView?.scrollY ?? 0
  return {
    x: rect.left + scrollX - bounds.left,
    y: rect.top + scrollY - bounds.top,
  }
}

/** Computes transformed local-box bounds from a linear matrix. */
function transformedBounds(matrix: HtmlMatrix, width: number, height: number): { left: number; top: number; width: number; height: number } {
  const points = [
    [0, 0],
    [matrix.a * width, matrix.b * width],
    [matrix.c * height, matrix.d * height],
    [matrix.a * width + matrix.c * height, matrix.b * width + matrix.d * height],
  ]
  const left = Math.min(...points.map((point) => point[0]!))
  const right = Math.max(...points.map((point) => point[0]!))
  const top = Math.min(...points.map((point) => point[1]!))
  const bottom = Math.max(...points.map((point) => point[1]!))
  return { left, top, width: right - left, height: bottom - top }
}

/** Extracts the rotation-only matrix used by the overlay presentation. */
function extractRotationMatrix(matrix: HtmlMatrix): HtmlMatrix {
  const scaleX = Math.max(1e-8, Math.hypot(matrix.a, matrix.b))
  const scaleY = Math.max(1e-8, Math.hypot(matrix.c, matrix.d))
  return { a: matrix.a / scaleX, b: matrix.b / scaleX, c: matrix.c / scaleY, d: matrix.d / scaleY, e: 0, f: 0 }
}

/** Captures a numeric pose for one HTML target without retaining the DOM handle. */
export function captureHtmlPose(node: Element, context = createHtmlPoseCaptureContext()): HtmlPose {
  const existing = context.poses.get(node)
  if (existing !== undefined) return existing
  const geometry = captureWorldGeometry(node, context)
  const parent = resolveCaptureParent(node, context)
  const parentMatrix = parent === null
    ? { ...IDENTITY_MATRIX }
    : captureWorldGeometry(parent, context).matrix
  const scaleX = Math.max(1e-6, Math.hypot(geometry.matrix.a, geometry.matrix.b))
  const scaleY = Math.max(1e-6, Math.hypot(geometry.matrix.c, geometry.matrix.d))
  const localBox = measureLocalBox(node, context)
  const localWidth = localBox.width ?? 0
  const localHeight = localBox.height ?? 0
  const bounds = transformedBounds(geometry.matrix, localWidth, localHeight)
  const scrollX = node.ownerDocument.defaultView?.scrollX ?? 0
  const scrollY = node.ownerDocument.defaultView?.scrollY ?? 0
  const rect = {
    left: geometry.origin.x + bounds.left - scrollX,
    top: geometry.origin.y + bounds.top - scrollY,
    width: bounds.width,
    height: bounds.height,
  }

  const pose = {
    rect,
    origin: { x: geometry.origin.x - scrollX, y: geometry.origin.y - scrollY },
    layoutOrigin: { x: geometry.layoutOrigin.x - scrollX, y: geometry.layoutOrigin.y - scrollY },
    matrix: geometry.matrix,
    parentMatrix,
    rotationMatrix: extractRotationMatrix(geometry.matrix),
    scaleX,
    scaleY,
    localWidth,
    localHeight,
    frameWidth: localWidth * scaleX,
    frameHeight: localHeight * scaleY,
  }
  context.poses.set(node, pose)
  return pose
}

/** Resolves one pose parent without crossing an explicit local capture root. */
function resolveCaptureParent(node: Element, context: HtmlPoseCaptureContext): Element | null {
  if (context.boundaryRoot === node) return null
  return node.parentElement
}

/** Reads one computed style at most once during an explicit geometry transaction. */
function readComputedStyle(node: Element, context: HtmlPoseCaptureContext): CSSStyleDeclaration | undefined {
  if (context.computedStyles.has(node)) return context.computedStyles.get(node)
  const computed = node.ownerDocument.defaultView?.getComputedStyle(node)
  context.computedStyles.set(node, computed)
  return computed
}

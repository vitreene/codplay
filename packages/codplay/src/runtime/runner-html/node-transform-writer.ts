import {
  composeTransformLayers,
  createChannelCarrier,
  createRotateMatrix,
  createTransformLinear,
  createTranslateMatrix,
  invertMatrix,
  multiplyMatrix,
  projectTransformAroundOrigin,
  resolveScalarTransformProperty,
  transformPoint,
  type Matrix2D,
  type MatrixPoint,
  type TransformLayer,
} from 'ace'
import { isCompiledLengthValue } from '../../scene/compiled'
import {
  applyHtmlTransformStyleProperty,
  commitHtmlTransformStyle,
  createHtmlTransformStyleState,
  hasHtmlTransformStyleOutput,
} from '../../services/style/html-transform-service'
import {
  projectHtmlLogicalLength,
  setHtmlStyleProperty,
  type HtmlElementNode,
  type HtmlMaterializerRuntimeContext,
  type HtmlRootGeometryOwner,
} from '../../services/html-materializer-service-types'
import type { ResolvedTransform, ResolvedTransformCarrier, ResolvedTransformLayer } from '../player/pipeline/types'

/**
 * Single writer of the geometry of a perso's root node: `transform`, `width`, `height` and
 * `transform-origin` (plan `transform-layer-composition-plan.md`, action 5).
 *
 * The writer composes three inputs:
 *
 * - the state channels staged by the component's style service (`stage`);
 * - the transform data of the resolved perso (`register`): layers, imposed channels, geometric
 *   carrier, active captured `move` segment;
 * - the carrier of a captured `move`, handed by the motion presentation (`present`), which knows it
 *   only after the component updates.
 *
 * Without layer nor carrier, it writes the current serialization of the state channels, at once.
 * With layers or a carrier, it writes `transform: matrix(X)` where `X` is the presented pose expressed
 * around the pivot (`projectTransformAroundOrigin`), the presented size, and the author pivot as
 * `transform-origin` (nothing when the author declares none: the CSS initial value `50% 50%`). It never
 * writes `translate`, `rotate` nor `scale` properties, nor any CSS formula.
 *
 * A node in an active captured `move` segment is written once per frame: its staged state waits until
 * the motion presentation hands the carrier, then `flush` writes it.
 */

/** Carrier of a captured `move`, handed by the motion presentation for one root node. */
export type HtmlNodeCarrier = Readonly<{
  /**
   * Affine pose of the local box (local point → parent point), relative to the node's untransformed
   * layout origin, in logical lengths. It is the pose `move` presents, without layers. Absent for a
   * container that reflows in place: only its size is presented, its channels keep their projection.
   */
  matrix?: Matrix2D
  /** Presented size of the local box, in logical lengths. */
  width: number
  height: number
  /** Heading of the trajectory in degrees, on the parent axes, when it is defined. */
  heading?: number
}>

/**
 * Matrices of the `transform` of one root node, for the geometry capture of `move` bounds (plan
 * `transform-layer-composition-plan.md`, action 7): `written` is the matrix the writer composed;
 * `base` is the same composition without layers and without the channels imposed by an action
 * simultaneous to a `move` segment. Both are expressed as written, applied around the CSS
 * `transform-origin`, translations in CSS pixels.
 */
export type HtmlNodeTransformMatrices = Readonly<{ written: Matrix2D; base: Matrix2D }>

/**
 * One case the composition leaves open (plan `transform-layer-composition-plan.md`, « Cas non
 * tranchés », and Q5): the current behaviour is kept and the case is reported, so it can be understood
 * and settled when it occurs. The runner publishes it once per code and perso as an instance warning.
 */
export type HtmlTransformWarning = Readonly<{
  code: string
  message: string
  /** Key of the perso concerned, when known. */
  persoKey?: string
  context?: Readonly<Record<string, unknown>>
}>

/** Options of the root geometry writer. */
export type HtmlNodeTransformWriterOptions = Readonly<{
  /** Receives the cases the composition leaves open; nothing is reported without it. */
  onWarning?: (warning: HtmlTransformWarning) => void
}>

/** Phase of one flush: a presented frame, or a geometry capture that writes the natural state. */
export type HtmlNodeTransformFlushPhase = 'present' | 'capture'

/** Properties managed by the writer on one node, to clear those it wrote and no longer owns. */
type WrittenProperties = {
  transform: boolean
  width: boolean
  height: boolean
  origin: boolean
}

/** Everything the writer knows about one root node. */
type NodeEntry = {
  node: HtmlElementNode
  /** Key of the perso rooted at this node, for the warnings. */
  persoKey: string | undefined
  transform: ResolvedTransform | undefined
  geometry: Readonly<Record<string, unknown>>
  carrier: HtmlNodeCarrier | undefined
  /**
   * What the last write composed: the capture recomputes the matrix the DOM holds from it, even when
   * the transform data or the state of a newer frame are already registered and not yet written.
   */
  lastWrite: LastWrite | undefined
  written: WrittenProperties
}

/** State, transform data and carrier composed by one write. */
type LastWrite = Readonly<{
  geometry: Readonly<Record<string, unknown>>
  transform: ResolvedTransform | undefined
  carrier: HtmlNodeCarrier | undefined
}>

/** Pivot of an item, as box fractions and logical offsets: `p = fraction · size + offset`. */
type Pivot = Readonly<{ fraction: MatrixPoint; offset: MatrixPoint }>

const CENTER_PIVOT: Pivot = { fraction: [0.5, 0.5], offset: [0, 0] }

/** Composes and writes the geometry of the root nodes of one HTML materialization. */
export class HtmlNodeTransformWriter implements HtmlRootGeometryOwner {
  private readonly context: HtmlMaterializerRuntimeContext
  private readonly onWarning: ((warning: HtmlTransformWarning) => void) | undefined
  private readonly entries = new WeakMap<object, NodeEntry>()
  /** Nodes whose write waits for the end of the current presentation. */
  private readonly pending = new Set<HtmlElementNode>()
  /** Nodes holding a carrier handed by the motion presentation. */
  private readonly carried = new Set<HtmlElementNode>()
  /** Registered roots whose perso has active layers. */
  private readonly layered = new Set<HtmlElementNode>()
  /** Registered roots a geometric `move` carries during its segment. */
  private readonly geometricallyCarried = new Set<HtmlElementNode>()

  /**
   * Creates the writer of one materializer context, read for its numeric length scale. `onWarning`
   * receives the cases the composition leaves open.
   */
  constructor(context: HtmlMaterializerRuntimeContext, options: HtmlNodeTransformWriterOptions = {}) {
    this.context = context
    this.onWarning = options.onWarning
  }

  /**
   * Registers one root node and the transform data of its perso (key `persoKey`), before the component
   * update. A node registered here routes its geometry through `stage`. Transform data, present now or
   * at the previous registration, change the written matrix even when the state does not change: the
   * node waits for the `flush` of the frame, unless `stage` writes it first. A translation declared by
   * an action simultaneous to a `move` segment is reported: the composition leaves it open.
   */
  register(node: HtmlElementNode, transform: ResolvedTransform | undefined, persoKey?: string): void {
    if ((transform?.layers.length ?? 0) > 0) this.layered.add(node)
    else this.layered.delete(node)
    if (transform?.carrier !== undefined) this.geometricallyCarried.add(node)
    else this.geometricallyCarried.delete(node)
    const simultaneous = transform?.simultaneousTranslation ?? []
    if (simultaneous.length > 0) {
      this.report(persoKey, {
        code: 'RUNTIME_MOVE_SIMULTANEOUS_TRANSLATION',
        message: `${simultaneous.join(', ')} declared by an action simultaneous to a move segment, other than the`
          + ' action of the move, is not composed with the move carrier: it keeps its current effect.',
        context: { axes: simultaneous },
      })
    }
    const entry = this.entries.get(node)
    if (entry === undefined) {
      this.entries.set(node, {
        node,
        persoKey,
        transform,
        geometry: {},
        carrier: undefined,
        lastWrite: undefined,
        written: { transform: false, width: false, height: false, origin: false },
      })
      if (transform !== undefined) this.pending.add(node)
      return
    }
    if (transform !== undefined || entry.transform !== undefined) this.pending.add(node)
    entry.transform = transform
    if (persoKey !== undefined) entry.persoKey = persoKey
  }

  /**
   * Roots a geometric `move` carries now, with their perso key and the carrier of the segment: the
   * presentation publishes their pose, as it does for a captured `move`.
   */
  geometricCarriers(): readonly Readonly<{ node: HtmlElementNode; persoKey: string; carrier: ResolvedTransformCarrier }>[] {
    return [...this.geometricallyCarried].flatMap((node) => {
      const entry = this.entries.get(node)
      const carrier = entry?.transform?.carrier
      return entry?.persoKey === undefined || carrier === undefined ? [] : [{ node, persoKey: entry.persoKey, carrier }]
    })
  }

  /** Properties routed to the writer by the style service of a registered root. */
  readonly isGeometryProperty = isRootGeometryProperty

  /** Reports whether `node` is a registered root whose geometry this writer owns. */
  owns(node: unknown): boolean {
    return typeof node === 'object' && node !== null && this.entries.has(node)
  }

  /**
   * Receives the geometry properties of the state (`transform` channels, raw `transform`, `width`,
   * `height`, `transform-origin`), complete at each update. Writes at once, unless a captured `move`
   * segment is active: the write then waits for the carrier and `flush`.
   */
  stage(node: HtmlElementNode, geometry: Readonly<Record<string, unknown>>): void {
    const entry = this.entries.get(node)
    if (entry === undefined) return
    entry.geometry = geometry
    if (entry.transform?.moveSegment === true) {
      this.pending.add(node)
      return
    }
    this.pending.delete(node)
    this.write(node, entry, entry.carrier)
  }

  /**
   * Hands the carrier of a captured `move` for one root node; written at the next `flush`. Returns
   * false when the node is not a registered root (an overlay clone, for instance): its presenter then
   * stays its writer.
   */
  present(node: unknown, carrier: HtmlNodeCarrier): boolean {
    const entry = this.entryOf(node)
    if (entry === undefined) return false
    entry.carrier = carrier
    this.carried.add(entry.node)
    this.pending.add(entry.node)
    return true
  }

  /** Withdraws the carrier of one root node once its motion presentation ends; written at `flush`. */
  release(node: unknown): void {
    const entry = this.entryOf(node)
    if (entry === undefined || entry.carrier === undefined) return
    entry.carrier = undefined
    this.carried.delete(entry.node)
    this.pending.add(entry.node)
  }

  /**
   * Composes the layers and imposed channels of the perso rooted at `source` over a carrier presented
   * on another node: an overlay clone, whose `transform-origin` is `0 0`. Returns the presented pose `M`
   * of the local box and its size, in logical lengths; the carrier itself when the perso has no layer
   * nor imposed channel.
   */
  composeCarrier(
    source: unknown,
    carrier: HtmlNodeCarrier & Readonly<{ matrix: Matrix2D }>,
  ): Readonly<{ matrix: Matrix2D; width: number; height: number }> {
    const entry = this.entryOf(source)
    const transform = entry?.transform
    if (entry === undefined || transform === undefined) {
      return { matrix: carrier.matrix, width: carrier.width, height: carrier.height }
    }
    return composeCarrierLayers(entry.geometry, transform, carrier, 'pose')
  }

  /** Registered roots whose perso has active layers, for the clones that mirror them. */
  layeredNodes(): ReadonlySet<HtmlElementNode> {
    return this.layered
  }

  /**
   * Matrices of the `transform` last written on one root node, for the capture of a `move` bound: the
   * capture isolates what CSS rules add to the written matrix, and keeps only the base of the state
   * (plan action 7). Recomputed from what the last write composed (state, transform data, carrier), the
   * matrix the DOM holds; nothing is read back from the DOM.
   *
   * Undefined, and the capture keeps its measurement, when:
   * - the node is not a registered root (an internal part of a component, an overlay clone), or the
   *   writer has not written it yet: the DOM then holds no layer;
   * - the perso has no layer nor imposed transform channel: both matrices are then equal, and the
   *   measurement is already the pose `K · base`;
   * - a channel of the state cannot be composed (a unit other than logical lengths, degrees and
   *   factors).
   */
  captureMatrices(node: unknown): HtmlNodeTransformMatrices | undefined {
    const entry = this.entryOf(node)
    const last = entry?.lastWrite
    const transform = last?.transform
    if (entry === undefined || last === undefined || transform === undefined) return undefined
    if (transform.layers.length === 0 && resolveImposedTransformChannels(transform.imposed).size === 0) {
      return undefined
    }
    const geometry = last.geometry
    const carrier = last.carrier
    const captured = carrier !== undefined && carrier.matrix !== undefined
      ? carrier as HtmlNodeCarrier & Readonly<{ matrix: Matrix2D }>
      : undefined
    if (transform.layers.length === 0 && captured === undefined && transform.carrier === undefined) {
      // Without layer nor carrier, the current serialization writes what the composition does not read.
      const uncomposed = listUncomposedTransformProperties(geometry)
      if (uncomposed.length > 0) {
        this.report(entry.persoKey, {
          code: 'RUNTIME_CAPTURE_UNCOMPOSED_TRANSFORM',
          message: `Transform declarations outside the 2D channels (${uncomposed.join(', ')}) on a perso with`
            + ' imposed channels enter the class contribution of the captured move bound.',
          context: { properties: uncomposed, imposed: transform.imposed },
        })
      }
    }
    try {
      const matrices = captured === undefined && transform.carrier === undefined
        ? {
            written: composeChannelLayers(geometry, transform.layers),
            base: composeChannelLayers(withoutImposedChannels(geometry, transform.imposed), []),
          }
        : {
            written: composeCarrierLayers(geometry, transform, captured, 'written').matrix,
            base: composeCarrierLayers(geometry, transform, captured, 'written', 'base').matrix,
          }
      if (invertMatrix(matrices.written) === null) {
        this.report(entry.persoKey, {
          code: 'RUNTIME_CAPTURE_SINGULAR_TRANSFORM',
          message: 'The written transform is singular (zero scale): the captured move bound keeps the measured'
            + ' transform, layers and imposed channels included.',
        })
        return undefined
      }
      const scale = this.lengthScale()
      return { written: toCssPixels(matrices.written, scale), base: toCssPixels(matrices.base, scale) }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('RUNTIME_LAYER_UNIT')) {
        this.report(entry.persoKey, {
          code: 'RUNTIME_CAPTURE_UNCOMPOSABLE_CHANNEL',
          message: `${error.message} The captured move bound keeps the measured transform, imposed channels`
            + ' included.',
          context: { imposed: transform.imposed },
        })
        return undefined
      }
      throw error
    }
  }

  /** Hands one warning to the runner, with the perso concerned. */
  private report(persoKey: string | undefined, warning: Omit<HtmlTransformWarning, 'persoKey'>): void {
    this.onWarning?.(persoKey === undefined ? warning : { ...warning, persoKey })
  }

  /** Entry of a registered root node. */
  private entryOf(node: unknown): NodeEntry | undefined {
    return typeof node === 'object' && node !== null ? this.entries.get(node) : undefined
  }

  /** Pixel scale of logical lengths at the HTML boundary. */
  lengthScale(): number {
    return Number.isFinite(this.context.numericLengthScale) ? this.context.numericLengthScale : 1
  }

  /**
   * Writes every waiting node. A presented frame composes the carriers handed by the motion
   * presentation; a geometry capture writes the natural state (without carrier) and keeps the nodes
   * that hold a carrier waiting, so the next presented frame restores them.
   */
  flush(phase: HtmlNodeTransformFlushPhase): void {
    const nodes = phase === 'present' ? [...this.pending] : [...new Set([...this.pending, ...this.carried])]
    this.pending.clear()
    for (const node of nodes) {
      const entry = this.entries.get(node)
      if (entry === undefined) continue
      this.write(node, entry, phase === 'present' ? entry.carrier : undefined)
      if (phase === 'capture' && entry.carrier !== undefined) this.pending.add(node)
    }
  }

  /** Forgets the waiting writes and the carriers, at the final teardown of the materialization. */
  clear(): void {
    this.pending.clear()
    this.carried.clear()
    this.layered.clear()
  }

  /** Writes one node from its staged state, its transform data and an optional captured carrier. */
  private write(node: HtmlElementNode, entry: NodeEntry, carrier: HtmlNodeCarrier | undefined): void {
    entry.lastWrite = { geometry: entry.geometry, transform: entry.transform, carrier }
    const transform = entry.transform
    const layers = transform?.layers ?? []
    if (layers.length > 0 && entry.geometry.transform !== null && entry.geometry.transform !== undefined) {
      // Q5: an opaque transform string cannot enter the composition; the matrix replaces it.
      this.report(entry.persoKey, {
        code: 'RUNTIME_LAYER_TRANSFORM_STRING',
        message: 'A style.transform string on a perso with transform layers does not enter the composition and is'
          + ' not written while the layers are active.',
        context: { transform: String(entry.geometry.transform) },
      })
    }
    const geometric = transform?.carrier
    const reflowSize = carrier !== undefined && carrier.matrix === undefined ? carrier : undefined
    const captured = reflowSize === undefined ? carrier : undefined
    if (layers.length > 0 || captured !== undefined || geometric !== undefined) {
      // The composed matrix is 2D: the 3D channels are not written while the writer composes it.
      const channels3d = listThreeDimensionalChannels(entry.geometry)
      if (channels3d.length > 0) {
        this.report(entry.persoKey, {
          code: 'RUNTIME_TRANSFORM_3D_UNCOMPOSED',
          message: `3D transform channels (${channels3d.join(', ')}) do not enter the 2D composition: they are not`
            + ' written while the item has layers or a move carrier.',
          context: { properties: channels3d },
        })
      }
    }
    if (captured === undefined && geometric === undefined) {
      if (layers.length === 0) this.writeChannels(node, entry)
      else this.writeMatrix(node, entry, composeChannelLayers(entry.geometry, layers))
      if (reflowSize === undefined) this.writeSize(node, entry)
      else {
        this.writeLength(node, entry, 'width', reflowSize.width)
        this.writeLength(node, entry, 'height', reflowSize.height)
      }
      this.writeOrigin(node, entry)
      return
    }
    const presented = composeCarrierLayers(
      entry.geometry,
      transform ?? { layers: [], imposed: [] },
      captured as (HtmlNodeCarrier & Readonly<{ matrix: Matrix2D }>) | undefined,
      'written',
    )
    this.writeMatrix(node, entry, presented.matrix)
    this.writeLength(node, entry, 'width', presented.width)
    this.writeLength(node, entry, 'height', presented.height)
    this.writeOrigin(node, entry)
  }

  /** Current serialization of the state channels: the transform functions, in the V2 order. */
  private writeChannels(node: HtmlElementNode, entry: NodeEntry): void {
    const state = createHtmlTransformStyleState()
    for (const [property, value] of Object.entries(entry.geometry)) {
      if (value === null || value === undefined || !isTransformGeometryProperty(property)) continue
      applyHtmlTransformStyleProperty(state, node, property, value, this.context)
    }
    const hasOutput = hasHtmlTransformStyleOutput(state)
    if (entry.written.transform || hasOutput) commitHtmlTransformStyle(node, state)
    entry.written.transform = hasOutput
  }

  /** Writes one composed matrix, translations converted at the HTML boundary. */
  private writeMatrix(node: HtmlElementNode, entry: NodeEntry, matrix: Matrix2D): void {
    const scale = this.lengthScale()
    setHtmlStyleProperty(
      node,
      'transform',
      `matrix(${matrix.a}, ${matrix.b}, ${matrix.c}, ${matrix.d}, ${matrix.e * scale}, ${matrix.f * scale})`,
    )
    entry.written.transform = true
  }

  /** Writes the state size, as the style service would; clears a size the writer no longer holds. */
  private writeSize(node: HtmlElementNode, entry: NodeEntry): void {
    for (const property of ['width', 'height'] as const) {
      const value = entry.geometry[property]
      if (value === null || value === undefined) {
        if (entry.written[property]) setHtmlStyleProperty(node, property, '')
        entry.written[property] = false
        continue
      }
      setHtmlStyleProperty(node, property, projectHtmlLogicalLength(value, this.context) ?? String(value))
      entry.written[property] = true
    }
  }

  /** Writes one presented logical length. */
  private writeLength(node: HtmlElementNode, entry: NodeEntry, property: 'width' | 'height', value: number): void {
    setHtmlStyleProperty(node, property, `${value * this.lengthScale()}px`)
    entry.written[property] = true
  }

  /** Writes the author pivot, unitless lengths converted at the HTML boundary; nothing when absent. */
  private writeOrigin(node: HtmlElementNode, entry: NodeEntry): void {
    const value = readOriginValue(entry.geometry)
    if (value === undefined) {
      if (entry.written.origin) setHtmlStyleProperty(node, 'transform-origin', '')
      entry.written.origin = false
      return
    }
    const scale = this.lengthScale()
    const css = typeof value === 'number'
      ? `${value * scale}px`
      : String(value).trim().split(/\s+/).map((token) => (
        NUMBER_PATTERN.test(token) ? `${Number(token) * scale}px` : token
      )).join(' ')
    setHtmlStyleProperty(node, 'transform-origin', css)
    entry.written.origin = true
  }

}

/** Number token of a CSS value list. */
const NUMBER_PATTERN = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/

/** Properties routed to the writer by the style service of a registered root. */
export function isRootGeometryProperty(property: string): boolean {
  return property === 'width'
    || property === 'height'
    || property === 'transform-origin'
    || property === 'transformOrigin'
    || isTransformGeometryProperty(property)
}

/** Transform channels and the raw `transform` declaration. */
function isTransformGeometryProperty(property: string): boolean {
  return property === 'transform' || resolveScalarTransformProperty(property) !== undefined
}

/** Reads the author pivot declaration. */
function readOriginValue(geometry: Readonly<Record<string, unknown>>): unknown {
  const value = geometry['transform-origin'] ?? geometry.transformOrigin
  return value === null ? undefined : value
}

/**
 * 2D channels of the state, in logical lengths, degrees and factors. In the order of the CSS
 * serialization, their projection is `T(translate) · R(rotate) · S(scaleX, scaleY) · skew`.
 */
type StateChannels = Readonly<{
  translate: MatrixPoint
  rotate: number
  scaleX: number
  scaleY: number
  /** Linear part of `skew`, `skewX`, `skewY`, in this order. */
  skew: Matrix2D
}>

/**
 * Reads the 2D channels of the staged state: every transform channel the 2D composition takes. The
 * 3D channels (`perspective`, `translateZ`, `rotateX`, `rotateY`, `scaleZ`) are not read.
 */
function readStateChannels(geometry: Readonly<Record<string, unknown>>): StateChannels {
  let translateX = 0
  let translateY = 0
  let rotate = 0
  let scaleX = 1
  let scaleY = 1
  let skew: readonly [number, number] = [0, 0]
  let skewX = 0
  let skewY = 0
  for (const [property, value] of Object.entries(geometry)) {
    if (value === null || value === undefined) continue
    const channel = resolveScalarTransformProperty(property)
    if (channel === 'translateX') translateX = readLogicalLength(property, value)
    else if (channel === 'translateY') translateY = readLogicalLength(property, value)
    else if (channel === 'rotate' || channel === 'rotateZ') rotate += readAngle(property, value)
    else if (channel === 'scale') {
      const factor = readFactor(property, value)
      scaleX *= factor
      scaleY *= factor
    } else if (channel === 'scaleX') scaleX *= readFactor(property, value)
    else if (channel === 'scaleY') scaleY *= readFactor(property, value)
    else if (channel === 'skew') skew = readSkewAngles(property, value)
    else if (channel === 'skewX') skewX = readAngle(property, value)
    else if (channel === 'skewY') skewY = readAngle(property, value)
  }
  const skewLinear = multiplyMatrix(
    createSkewMatrix(skew[0], skew[1]),
    multiplyMatrix(createSkewMatrix(skewX, 0), createSkewMatrix(0, skewY)),
  )
  return { translate: [translateX, translateY], rotate, scaleX, scaleY, skew: skewLinear }
}

/** Linear part of CSS `skew(ax, ay)`, angles in degrees: `matrix(1, tan(ay), tan(ax), 1, 0, 0)`. */
function createSkewMatrix(angleX: number, angleY: number): Matrix2D {
  return {
    a: 1,
    b: Math.tan((angleY * Math.PI) / 180),
    c: Math.tan((angleX * Math.PI) / 180),
    d: 1,
    e: 0,
    f: 0,
  }
}

/** Reads the one or two angles of `skew`: a number, a `deg` string, or two of them separated by a comma. */
function readSkewAngles(property: string, value: unknown): readonly [number, number] {
  if (typeof value === 'number') return [readAngle(property, value), 0]
  const parts = String(value).split(',').map((part) => part.trim()).filter(Boolean)
  if (parts.length === 0 || parts.length > 2) {
    throw new Error(`RUNTIME_LAYER_UNIT: ${property} requires one or two angles in degrees to be composed.`)
  }
  return [readAngle(property, parts[0]), parts[1] === undefined ? 0 : readAngle(property, parts[1])]
}

/**
 * Layers over the item's own channels, without `move`. The pivot is the CSS `transform-origin` of the
 * written matrix, so the matrix does not depend on its value: `X = T(D + t) · G · L` (calculation
 * document, case E with layers). The layer axes are the parent's: there is no trajectory.
 */
function composeChannelLayers(
  geometry: Readonly<Record<string, unknown>>,
  layers: readonly ResolvedTransformLayer[],
): Matrix2D {
  const channels = readStateChannels(geometry)
  const linear = multiplyMatrix(createTransformLinear(channels), channels.skew)
  const carrier = createChannelCarrier([0, 0], [0, 0], channels.translate, linear)
  return composeTransformLayers(carrier, [0, 0], layers.map((layer) => toTransformLayer(layer, undefined)))
}

/**
 * Layers over the carrier of a `move` (captured or geometric), imposed channels applied:
 *
 * ```
 * P = T(c) · L_move · R(rotate_a) · S(scale_a) · Sk · T(−(w, h)/2)       c: centre of the carrier
 * X = T(−p_o) · composeTransformLayers(P, p_o, layers) · T(p_o)
 * ```
 *
 * The size is the carrier's, unless an action simultaneous to the segment imposes it (state value).
 * A geometric carrier holds neither scale nor skew: the state scale applies to it as an imposed
 * channel, and `Sk` is the state skew. A captured carrier holds both from its measured bounds: `Sk` is
 * the identity.
 *
 * `output`: `'written'` returns `X` (matrix written around the CSS pivot); `'pose'` returns `M`, for a
 * node whose `transform-origin` is `0 0`.
 *
 * `part`: `'presented'` composes everything; `'base'` composes the base of the state that the capture
 * of a bound keeps (plan action 7): no layer, no imposed rotation or scale, the state scale and skew a
 * geometric carrier applies when no action imposes the scale. The size stays the presented one, which the measured box
 * has.
 */
function composeCarrierLayers(
  geometry: Readonly<Record<string, unknown>>,
  transform: ResolvedTransform,
  captured: (HtmlNodeCarrier & Readonly<{ matrix: Matrix2D }>) | undefined,
  output: 'written' | 'pose',
  part: 'presented' | 'base' = 'presented',
): Readonly<{ matrix: Matrix2D; width: number; height: number }> {
  const geometric = captured === undefined ? transform.carrier : undefined
  const base = captured ?? geometricCarrier(transform.carrier!)
  const imposed = new Set<string>(transform.imposed)
  const width = imposed.has('width') ? readLogicalLength('width', geometry.width) : base.width
  const height = imposed.has('height') ? readLogicalLength('height', geometry.height) : base.height
  const state = readStateChannels(part === 'base' ? withoutImposedChannels(geometry, transform.imposed) : geometry)
  const imposedChannels = part === 'base'
    ? createTransformLinear({
        scaleX: geometric !== undefined ? state.scaleX : 1,
        scaleY: geometric !== undefined ? state.scaleY : 1,
      })
    : createTransformLinear({
        rotate: imposed.has('rotate') ? state.rotate : 0,
        scaleX: geometric !== undefined || imposed.has('scale') || imposed.has('scaleX') ? state.scaleX : 1,
        scaleY: geometric !== undefined || imposed.has('scale') || imposed.has('scaleY') ? state.scaleY : 1,
      })
  // A geometric carrier holds neither scale nor skew: the state ones apply to it. A captured carrier
  // holds them already, from its measured bounds.
  const imposedLinear = geometric !== undefined ? multiplyMatrix(imposedChannels, state.skew) : imposedChannels
  const center = transformPoint(base.matrix, [base.width / 2, base.height / 2])
  const linear = multiplyMatrix(linearOnly(base.matrix), imposedLinear)
  const carrier = multiplyMatrix(
    createTranslateMatrix(center[0], center[1]),
    multiplyMatrix(linear, createTranslateMatrix(-width / 2, -height / 2)),
  )
  const pivot = resolvePivotPoint(readPivot(readOriginValue(geometry)), width, height)
  const presented = composeTransformLayers(
    carrier,
    pivot,
    part === 'base' ? [] : transform.layers.map((layer) => toTransformLayer(layer, base.heading)),
  )
  const matrix = output === 'pose' ? presented : projectTransformAroundOrigin(presented, [0, 0], pivot)
  return { matrix, width, height }
}

/** Expresses a geometric carrier (centre, rotation, size) as a captured one. */
function geometricCarrier(
  carrier: NonNullable<ResolvedTransform['carrier']>,
): HtmlNodeCarrier & Readonly<{ matrix: Matrix2D }> {
  const matrix = multiplyMatrix(
    createTranslateMatrix(carrier.center[0], carrier.center[1]),
    multiplyMatrix(
      createRotateMatrix((carrier.rotate * Math.PI) / 180),
      createTranslateMatrix(-carrier.width / 2, -carrier.height / 2),
    ),
  )
  return {
    matrix,
    width: carrier.width,
    height: carrier.height,
    ...(carrier.heading === undefined ? {} : { heading: carrier.heading }),
  }
}

/** Converts one resolved layer for ACE; its axes follow the heading with `orientToPath`. */
function toTransformLayer(layer: ResolvedTransformLayer, heading: number | undefined): TransformLayer {
  return {
    linear: createTransformLinear(layer),
    translate: layer.translate,
    axisAngle: layer.orientToPath ? heading ?? 0 : 0,
  }
}

/**
 * Reads `transform-origin` as box fractions and logical offsets: keywords, percentages and unitless
 * lengths; absent means the centre. Another unit cannot be composed and throws.
 */
function readPivot(value: unknown): Pivot {
  if (value === undefined) return CENTER_PIVOT
  const tokens = typeof value === 'number' ? [String(value)] : String(value).trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return CENTER_PIVOT
  let [first, second] = tokens
  // CSS accepts the vertical keyword first, or alone.
  if (first === 'top' || first === 'bottom' || second === 'left' || second === 'right') [first, second] = [second, first]
  const x = readPivotAxis(first, 'x')
  const y = readPivotAxis(second, 'y')
  return { fraction: [x.fraction, y.fraction], offset: [x.offset, y.offset] }
}

/** Reads one pivot coordinate. */
function readPivotAxis(token: string | undefined, axis: 'x' | 'y'): Readonly<{ fraction: number; offset: number }> {
  if (token === undefined || token === 'center') return { fraction: 0.5, offset: 0 }
  if (token === (axis === 'x' ? 'left' : 'top')) return { fraction: 0, offset: 0 }
  if (token === (axis === 'x' ? 'right' : 'bottom')) return { fraction: 1, offset: 0 }
  if (token.endsWith('%') && NUMBER_PATTERN.test(token.slice(0, -1))) {
    return { fraction: Number(token.slice(0, -1)) / 100, offset: 0 }
  }
  if (NUMBER_PATTERN.test(token)) return { fraction: 0, offset: Number(token) }
  throw new Error(`RUNTIME_LAYER_UNIT: transform-origin "${token}" requires keywords, percentages or unitless lengths.`)
}

/** Resolves a pivot in a box of the given size. */
function resolvePivotPoint(pivot: Pivot, width: number, height: number): MatrixPoint {
  return [
    pivot.fraction[0] * width + pivot.offset[0],
    pivot.fraction[1] * height + pivot.offset[1],
  ]
}

/** Reads one logical length or unitless number of the state. */
function readLogicalLength(property: string, value: unknown): number {
  if (isCompiledLengthValue(value)) return value.value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  throw new Error(`RUNTIME_LAYER_UNIT: ${property} requires a logical length or a number to be composed.`)
}

/** Reads one rotation in degrees: a number or a `deg` string. */
function readAngle(property: string, value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const match = typeof value === 'string' ? value.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+))deg$/) : null
  if (match !== null) return Number(match[1])
  throw new Error(`RUNTIME_LAYER_UNIT: ${property} requires degrees to be composed.`)
}

/** Reads one scale factor. */
function readFactor(property: string, value: unknown): number {
  const factor = typeof value === 'string' ? Number(value) : value
  if (typeof factor === 'number' && Number.isFinite(factor)) return factor
  throw new Error(`RUNTIME_LAYER_UNIT: ${property} requires a number to be composed.`)
}

/** Transform channels that `readStateChannels` composes: every 2D channel. */
const COMPOSED_TRANSFORM_CHANNELS: ReadonlySet<string> = new Set([
  'translateX',
  'translateY',
  'rotate',
  'rotateZ',
  'scale',
  'scaleX',
  'scaleY',
  'skew',
  'skewX',
  'skewY',
])

/** 3D transform channels of the state, outside the 2D composition. */
function listThreeDimensionalChannels(geometry: Readonly<Record<string, unknown>>): readonly string[] {
  return Object.entries(geometry).flatMap(([property, value]) => {
    if (value === null || value === undefined) return []
    const channel = resolveScalarTransformProperty(property)
    return channel !== undefined && !COMPOSED_TRANSFORM_CHANNELS.has(channel) ? [property] : []
  })
}

/** Transform declarations of the state that the composition does not read: a raw string, 3D channels. */
function listUncomposedTransformProperties(geometry: Readonly<Record<string, unknown>>): readonly string[] {
  const raw = geometry.transform === null || geometry.transform === undefined ? [] : ['transform']
  return [...raw, ...listThreeDimensionalChannels(geometry)]
}

/** Transform channels (`rotate`, `scale`, `scaleX`, `scaleY`) among the imposed channels of a perso. */
function resolveImposedTransformChannels(imposed: readonly string[]): ReadonlySet<string> {
  const channels = new Set<string>()
  for (const name of imposed) {
    const channel = resolveScalarTransformProperty(name)
    if (channel !== undefined) channels.add(channel)
  }
  return channels
}

/**
 * The staged state without the transform channels an action simultaneous to the `move` segment
 * imposes: those apply directly during the segment, the bound does not hold them.
 */
function withoutImposedChannels(
  geometry: Readonly<Record<string, unknown>>,
  imposed: readonly string[],
): Readonly<Record<string, unknown>> {
  const channels = resolveImposedTransformChannels(imposed)
  if (channels.size === 0) return geometry
  return Object.fromEntries(Object.entries(geometry).filter(([property]) => {
    const channel = resolveScalarTransformProperty(property)
    return channel === undefined || !channels.has(channel)
  }))
}

/** Converts the translation of a composed matrix to CSS pixels, as `writeMatrix` writes it. */
function toCssPixels(matrix: Matrix2D, scale: number): Matrix2D {
  return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, e: matrix.e * scale, f: matrix.f * scale }
}

/** Drops the translation of a matrix. */
function linearOnly(matrix: Matrix2D): Matrix2D {
  return { a: matrix.a, b: matrix.b, c: matrix.c, d: matrix.d, e: 0, f: 0 }
}

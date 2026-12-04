import { describe, expect, it } from 'vitest'

import {
  HtmlNodeTransformWriter,
  type HtmlTransformWarning,
} from '../../../src/runtime/runner-html/node-transform-writer'
import type { ResolvedTransform } from '../../../src/runtime/player/pipeline/types'
import type { HtmlElementNode, HtmlMaterializerRuntimeContext } from '../../../src/services/html-materializer-service-types'
import { createHtmlStyleService } from '../../../src/services/style/html-style-service'

/**
 * Single writer of a perso's root geometry (plan `transform-layer-composition-plan.md`, action 5).
 * Expected values come from the calculation document (cases A, D, E).
 */

/** Logical length in the configured unit. */
const length = (value: number) => ({ kind: 'length', unit: 'cqw', value })

/** Style double recording every write, by property. */
function createNode(): HtmlElementNode & { writes: string[] } {
  const writes: string[] = []
  const values: Record<string, string> = {}
  const style = new Proxy(values, {
    set: (target, property: string, value: string) => {
      writes.push(property)
      target[property] = value
      return true
    },
  }) as Record<string, string> & { setProperty: (property: string, value: string) => void; getPropertyValue: (property: string) => string }
  Object.defineProperty(values, 'setProperty', {
    enumerable: false,
    value: (property: string, value: string) => {
      writes.push(property)
      values[property] = value
    },
  })
  Object.defineProperty(values, 'getPropertyValue', {
    enumerable: false,
    value: (property: string) => values[property] ?? '',
  })
  return {
    style,
    textContent: null,
    setAttribute: () => undefined,
    removeAttribute: () => undefined,
    writes,
  }
}

/** Reads the six numbers of a written `matrix(…)`. */
function matrixOf(node: HtmlElementNode): number[] {
  const match = node.style.transform?.match(/^matrix\((.*)\)$/)
  if (match === null || match === undefined) throw new Error(`Not a matrix: ${node.style.transform}`)
  return match[1]!.split(',').map(Number)
}

/** CSS 2D matrix `[a, b, c, d, e, f]`, product `left · right` (independent reference of the tests). */
function cssProduct(...matrices: (readonly number[])[]): number[] {
  return matrices.reduce<number[]>((left, right) => [
    left[0]! * right[0]! + left[2]! * right[1]!,
    left[1]! * right[0]! + left[3]! * right[1]!,
    left[0]! * right[2]! + left[2]! * right[3]!,
    left[1]! * right[2]! + left[3]! * right[3]!,
    left[0]! * right[4]! + left[2]! * right[5]! + left[4]!,
    left[1]! * right[4]! + left[3]! * right[5]! + left[5]!,
  ], [1, 0, 0, 1, 0, 0])
}

/** Tangent of an angle in degrees. */
const tan = (degrees: number) => Math.tan((degrees * Math.PI) / 180)

/** Writer with its context; `warnings` collects the open cases it reports. */
function createWriter(scale = 1, warnings: HtmlTransformWarning[] = []): HtmlNodeTransformWriter {
  const context: HtmlMaterializerRuntimeContext = { numericLengthScale: scale }
  return new HtmlNodeTransformWriter(context, { onWarning: (warning) => warnings.push(warning) })
}

const pulse = (scale: number, orientToPath = false): ResolvedTransform['layers'][number] => ({
  source: 'pulse@0:main:0',
  translate: [0, 0],
  rotate: 0,
  scaleX: scale,
  scaleY: scale,
  orientToPath,
})

describe('root geometry writer', () => {
  it('writes the current serialization without layer nor carrier (case E)', () => {
    const style = { x: length(5), y: length(3), rotate: 15, scale: 1.1, width: length(10) }
    const direct = createNode()
    createHtmlStyleService({ numericLengthScale: 1 }).apply(direct, style)

    const node = createNode()
    const writer = createWriter()
    writer.register(node, undefined)
    writer.stage(node, style)

    expect(node.style.transform).toBe(direct.style.transform)
    expect(node.style.width).toBe(direct.style.width)
    expect(node.style.transform).toBe('translate(5px, 3px) rotate(15deg) scale(1.1)')
  })

  it('composes every 2D channel of the state under a layer: an identity layer gives the serialization', () => {
    const style = { x: length(5), y: length(3), rotate: 15, scale: 1.1, skew: '10deg, 5deg', skewX: 4, skewY: 6 }
    const serialized = createNode()
    const serializer = createWriter()
    serializer.register(serialized, undefined)
    serializer.stage(serialized, style)
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [pulse(1)], imposed: [] })
    writer.stage(node, style)

    const cos = Math.cos((15 * Math.PI) / 180)
    const sin = Math.sin((15 * Math.PI) / 180)
    const expected = cssProduct(
      [1, 0, 0, 1, 5, 3],
      [cos, sin, -sin, cos, 0, 0],
      [1.1, 0, 0, 1.1, 0, 0],
      [1, tan(5), tan(10), 1, 0, 0],
      [1, 0, tan(4), 1, 0, 0],
      [1, tan(6), 0, 1, 0, 0],
    )
    expect(serialized.style.transform)
      .toBe('translate(5px, 3px) rotate(15deg) scale(1.1) skew(10deg, 5deg) skewX(4deg) skewY(6deg)')
    expect(rounded(matrixOf(node))).toEqual(rounded(expected))
  })

  it('composes a layer over the channels around the CSS pivot, without CSS formula', () => {
    const node = createNode()
    const writer = createWriter(2)
    writer.register(node, { layers: [pulse(1.2)], imposed: [] })
    writer.stage(node, { x: length(5), y: length(3), 'transform-origin': '0% 0%' })

    // X = T(D + t) · G · L : translation of the state, then the pulse around the CSS pivot.
    expect(matrixOf(node)).toEqual([1.2, 0, 0, 1.2, 10, 6])
    expect(node.style['transform-origin']).toBe('0% 0%')
    for (const value of Object.values(node.style)) expect(String(value)).not.toMatch(/calc\(|var\(/)
    expect(node.writes).not.toContain('translate')
    expect(node.writes).not.toContain('rotate')
    expect(node.writes).not.toContain('scale')
  })

  it('composes a pulse over a straight move carrier (case A, u = 0.25)', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [pulse(1.1)], imposed: [], moveSegment: true })
    writer.stage(node, { width: length(10), height: length(6) })
    writer.present(node, { matrix: { a: 1, b: 0, c: 0, d: 1, e: 15, f: 7 }, width: 10, height: 6 })
    writer.flush('present')

    // M = (1.1, 0, 0, 1.1, 14.5, 6.7) around the centre (5, 3): X = T(−p) · M · T(p).
    const [a, b, c, d, e, f] = matrixOf(node)
    expect([a, b, c, d]).toEqual([1.1, 0, 0, 1.1])
    expect(e).toBeCloseTo(15, 9)
    expect(f).toBeCloseTo(7, 9)
    expect(node.style.width).toBe('10px')
    expect(node.style.height).toBe('6px')
    expect(node.style['transform-origin']).toBeUndefined()
  })

  it('keeps an imposed width and the move height around the trajectory centre (case D, u = 0.25)', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [], imposed: ['width'], moveSegment: true })
    writer.stage(node, { width: length(12) })
    // Carrier: centre (20, 10), move size 11 × 7.5.
    writer.present(node, { matrix: { a: 1, b: 0, c: 0, d: 1, e: 14.5, f: 6.25 }, width: 11, height: 7.5 })
    writer.flush('present')

    const [, , , , e, f] = matrixOf(node)
    expect(e).toBeCloseTo(14, 9)
    expect(f).toBeCloseTo(6.25, 9)
    expect(node.style.width).toBe('12px')
    expect(node.style.height).toBe('7.5px')
  })

  it('writes a node in a move segment once per frame, after the carrier', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [], imposed: [], moveSegment: true })
    writer.stage(node, { width: length(10), height: length(6), rotate: 30 })
    expect(node.writes).toEqual([])

    writer.present(node, { matrix: { a: 1, b: 0, c: 0, d: 1, e: 4, f: 2 }, width: 10, height: 6 })
    writer.flush('present')
    expect(node.writes.filter((property) => property === 'transform')).toHaveLength(1)
    expect(node.writes.filter((property) => property === 'width')).toHaveLength(1)
    expect(matrixOf(node)).toEqual([1, 0, 0, 1, 4, 2])
  })

  it('writes the natural state for a geometry capture and restores the carrier at the next frame', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [], imposed: [], moveSegment: true })
    writer.stage(node, { width: length(10), x: length(5) })
    writer.present(node, { matrix: { a: 1, b: 0, c: 0, d: 1, e: 4, f: 2 }, width: 14, height: 6 })

    writer.flush('capture')
    expect(node.style.transform).toBe('translateX(5px)')
    expect(node.style.width).toBe('10px')

    writer.flush('present')
    expect(matrixOf(node)).toEqual([1, 0, 0, 1, 4, 2])
    expect(node.style.width).toBe('14px')

    writer.register(node, undefined)
    writer.release(node)
    writer.flush('present')
    expect(node.style.transform).toBe('translateX(5px)')
    expect(node.style.width).toBe('10px')
    expect(node.style.height).toBe('')
  })

  it('writes the layers of a perso whose state does not change, once per frame', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, undefined)
    writer.stage(node, {})

    // A new frame: the pulse changes, the component restages nothing.
    writer.register(node, { layers: [pulse(1.2)], imposed: [] })
    writer.flush('present')
    expect(matrixOf(node)).toEqual([1.2, 0, 0, 1.2, 0, 0])

    // A frame whose component restages its state: one write, by stage.
    node.writes.length = 0
    writer.register(node, { layers: [pulse(1.1)], imposed: [] })
    writer.stage(node, {})
    writer.flush('present')
    expect(matrixOf(node)).toEqual([1.1, 0, 0, 1.1, 0, 0])
    expect(node.writes.filter((property) => property === 'transform')).toHaveLength(1)

    // The pulse is over: the matrix is withdrawn.
    writer.register(node, undefined)
    writer.flush('present')
    expect(node.style.transform ?? '').toBe('')
  })

  it('converts a unitless pivot at the HTML boundary and turns a layer to the carrier heading', () => {
    const node = createNode()
    const writer = createWriter(2)
    writer.register(node, {
      layers: [{ source: 'jump@0:main:0', translate: [0, -8], rotate: 0, scaleX: 1, scaleY: 1, orientToPath: true }],
      imposed: [],
      moveSegment: true,
    })
    writer.stage(node, { 'transform-origin': '0 0' })
    writer.present(node, { matrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, width: 10, height: 6, heading: 90 })
    writer.flush('present')

    expect(node.style['transform-origin']).toBe('0px 0px')
    const [, , , , e, f] = matrixOf(node)
    // A jump of −8 on axes turned by 90°: +8 along x, in px at scale 2.
    expect(e).toBeCloseTo(16, 9)
    expect(f).toBeCloseTo(0, 9)
  })

  it('routes the geometry of a registered root from the style service and keeps the other properties', () => {
    const context: HtmlMaterializerRuntimeContext = { numericLengthScale: 1 }
    const writer = new HtmlNodeTransformWriter(context)
    context.rootGeometry = writer
    const root = createNode()
    const part = createNode()
    writer.register(root, { layers: [pulse(2)], imposed: [] })
    const service = createHtmlStyleService(context)

    service.apply(root, { opacity: 0.5, width: length(10), scale: 1.5 })
    service.apply(part, { width: length(10), scale: 1.5 })

    expect(root.style.opacity).toBe('0.5')
    expect(matrixOf(root)).toEqual([3, 0, 0, 3, 0, 0])
    expect(root.style.width).toBe('10px')
    expect(part.style.transform).toBe('scale(1.5)')
  })
})

/** Rounds matrix values for exact comparison. */
function rounded(values: readonly number[]): number[] {
  return values.map((value) => Math.round(value * 1e9) / 1e9 + 0)
}

/** Six numbers of a matrix, rounded for exact comparison. */
function valuesOf(matrix: { a: number; b: number; c: number; d: number; e: number; f: number } | undefined): number[] {
  if (matrix === undefined) throw new Error('No matrix')
  return rounded([matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f])
}

/**
 * Matrices handed to the capture of `move` bounds (plan `transform-layer-composition-plan.md`,
 * action 7): `written` is what the writer wrote, `base` the state without layers nor imposed channels.
 */
describe('root geometry writer: capture matrices', () => {
  it('gives no matrices without layer nor imposed transform channel: the measurement is kept', () => {
    const writer = createWriter()
    const plain = createNode()
    writer.register(plain, { layers: [], imposed: ['width'], moveSegment: true })
    writer.stage(plain, { x: length(5), width: length(10) })
    writer.flush('capture')
    const unregistered = createNode()

    expect(writer.captureMatrices(plain)).toBeUndefined()
    expect(writer.captureMatrices(unregistered)).toBeUndefined()
  })

  it('excludes a pulse from the base, translations in CSS pixels', () => {
    const node = createNode()
    const writer = createWriter(2)
    writer.register(node, { layers: [pulse(1.2)], imposed: [] })
    writer.stage(node, { x: length(5), y: length(3) })

    const matrices = writer.captureMatrices(node)
    expect(valuesOf(matrices?.written)).toEqual(rounded(matrixOf(node)))
    expect(valuesOf(matrices?.written)).toEqual([1.2, 0, 0, 1.2, 10, 6])
    expect(valuesOf(matrices?.base)).toEqual([1, 0, 0, 1, 10, 6])
  })

  it('excludes an imposed rotation from the base and keeps the other channels', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [], imposed: ['rotate'], moveSegment: true })
    writer.stage(node, { x: length(4), rotate: 90, scale: 2 })
    writer.flush('capture')

    expect(node.style.transform).toBe('translateX(4px) rotate(90deg) scale(2)')
    const matrices = writer.captureMatrices(node)
    // translate(4, 0) · R(90°) · S(2), and the base without the rotation.
    expect(valuesOf(matrices?.written)).toEqual([0, 2, -2, 0, 4, 0])
    expect(valuesOf(matrices?.base)).toEqual([2, 0, 0, 2, 4, 0])
  })

  it('recomputes the composition of the last write: carrier of a frame, natural state of a capture', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [pulse(1.1)], imposed: [], moveSegment: true })
    writer.stage(node, { width: length(10), height: length(6) })
    writer.present(node, { matrix: { a: 1, b: 0, c: 0, d: 1, e: 15, f: 7 }, width: 10, height: 6 })
    writer.flush('present')

    const presented = writer.captureMatrices(node)
    expect(valuesOf(presented?.written)).toEqual(rounded(matrixOf(node)))
    expect(valuesOf(presented?.base)).toEqual([1, 0, 0, 1, 15, 7])

    writer.flush('capture')
    const captured = writer.captureMatrices(node)
    expect(valuesOf(captured?.written)).toEqual(rounded(matrixOf(node)))
    expect(valuesOf(captured?.written)).toEqual([1.1, 0, 0, 1.1, 0, 0])
    expect(valuesOf(captured?.base)).toEqual([1, 0, 0, 1, 0, 0])
  })

  it('keeps the state scale of a geometric carrier in the base unless an action imposes it', () => {
    const carrier = { center: [10, 10] as const, rotate: 0, width: 20, height: 10, progress: 0.5 }
    const free = createNode()
    const imposed = createNode()
    const writer = createWriter()
    writer.register(free, { layers: [pulse(1.5)], imposed: [], carrier })
    writer.register(imposed, { layers: [pulse(1.5)], imposed: ['scale'], carrier })
    writer.stage(free, { scale: 2 })
    writer.stage(imposed, { scale: 2 })

    // P = T(10, 10) · S(2) · T(−10, −5), pulse around the centre (10, 5): X = T(0, 5) · S(3).
    const freeMatrices = writer.captureMatrices(free)
    expect(valuesOf(freeMatrices?.written)).toEqual(rounded(matrixOf(free)))
    expect(valuesOf(freeMatrices?.written)).toEqual([3, 0, 0, 3, 0, 5])
    expect(valuesOf(freeMatrices?.base)).toEqual([2, 0, 0, 2, 0, 5])
    const imposedMatrices = writer.captureMatrices(imposed)
    expect(valuesOf(imposedMatrices?.written)).toEqual([3, 0, 0, 3, 0, 5])
    expect(valuesOf(imposedMatrices?.base)).toEqual([1, 0, 0, 1, 0, 5])
  })

  it('applies the state skew to a geometric carrier, in the written matrix and in the base', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [pulse(1.5)], imposed: [], carrier: { center: [10, 10], rotate: 0, width: 20, height: 10, progress: 0.5 } })
    writer.stage(node, { skewX: 45 })

    // P = T(10, 10) · SkX(45) · T(−10, −5), pulse around the centre (10, 5): X = T(0, 5) · SkX(45) · S(1.5).
    const matrices = writer.captureMatrices(node)
    expect(valuesOf(matrices?.written)).toEqual(rounded(matrixOf(node)))
    expect(valuesOf(matrices?.written)).toEqual([1.5, 0, 1.5, 1.5, 0, 5])
    expect(valuesOf(matrices?.base)).toEqual([1, 0, 1, 1, 0, 5])
  })

  it('does not apply the state skew again to a captured carrier, which holds it from its bounds', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [], imposed: [], moveSegment: true })
    writer.stage(node, { width: length(10), height: length(6), skewX: 45 })
    writer.present(node, { matrix: { a: 1, b: 0, c: 1, d: 1, e: 15, f: 7 }, width: 10, height: 6 })
    writer.flush('present')

    // Carrier pose around the centre (5, 3): X = T(−p) · M · T(p) = (1, 0, 1, 1, 18, 7).
    expect(rounded(matrixOf(node))).toEqual([1, 0, 1, 1, 18, 7])
  })

  it('recomputes the matrix the DOM holds, not transform data registered since', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [pulse(1.1)], imposed: [] })
    // Registered, never written: the DOM holds no layer, the measurement is kept.
    expect(writer.captureMatrices(node)).toBeUndefined()

    writer.stage(node, {})
    // The next frame registers another pulse value, not written yet.
    writer.register(node, { layers: [pulse(1.3)], imposed: [] })
    const matrices = writer.captureMatrices(node)
    expect(matrixOf(node)).toEqual([1.1, 0, 0, 1.1, 0, 0])
    expect(valuesOf(matrices?.written)).toEqual([1.1, 0, 0, 1.1, 0, 0])
    expect(valuesOf(matrices?.base)).toEqual([1, 0, 0, 1, 0, 0])
  })

  it('gives no matrices when a channel cannot be composed', () => {
    const node = createNode()
    const warnings: HtmlTransformWarning[] = []
    const writer = createWriter(1, warnings)
    writer.register(node, { layers: [], imposed: ['rotate'] }, 'main:item')
    writer.stage(node, { x: '50%', rotate: 10 })

    expect(node.style.transform).toBe('translateX(50%) rotate(10deg)')
    expect(writer.captureMatrices(node)).toBeUndefined()
    expect(warnings.map((warning) => [warning.code, warning.persoKey]))
      .toEqual([['RUNTIME_CAPTURE_UNCOMPOSABLE_CHANNEL', 'main:item']])
  })
})

/**
 * Cases the composition leaves open (plan `transform-layer-composition-plan.md`, « Cas non tranchés »
 * and Q5): the writer keeps its behaviour and reports the case.
 */
describe('root geometry writer: open cases', () => {
  it('reports nothing for a layered perso whose state the composition reads', () => {
    const node = createNode()
    const warnings: HtmlTransformWarning[] = []
    const writer = createWriter(1, warnings)
    writer.register(node, { layers: [pulse(1.2)], imposed: ['rotate'], moveSegment: true }, 'main:item')
    writer.stage(node, { x: length(5), rotate: 10, scale: 2 })
    writer.flush('capture')
    writer.captureMatrices(node)

    expect(warnings).toEqual([])
  })

  it('reports a style.transform string on a perso with layers and writes the matrix (Q5)', () => {
    const node = createNode()
    const warnings: HtmlTransformWarning[] = []
    const writer = createWriter(1, warnings)
    writer.register(node, { layers: [pulse(1.2)], imposed: [] }, 'main:item')
    writer.stage(node, { transform: 'skewX(10deg)' })

    expect(matrixOf(node)).toEqual([1.2, 0, 0, 1.2, 0, 0])
    expect(warnings).toEqual([expect.objectContaining({
      code: 'RUNTIME_LAYER_TRANSFORM_STRING',
      persoKey: 'main:item',
      context: { transform: 'skewX(10deg)' },
    })])
  })

  it('reports a translation declared by an action simultaneous to a move segment', () => {
    const node = createNode()
    const warnings: HtmlTransformWarning[] = []
    const writer = createWriter(1, warnings)
    writer.register(node, { layers: [], imposed: [], moveSegment: true, simultaneousTranslation: ['x'] }, 'main:item')

    expect(warnings).toEqual([expect.objectContaining({
      code: 'RUNTIME_MOVE_SIMULTANEOUS_TRANSLATION',
      persoKey: 'main:item',
      context: { axes: ['x'] },
    })])
  })

  it('reports a transform outside the composed channels on a perso with imposed channels', () => {
    const node = createNode()
    const warnings: HtmlTransformWarning[] = []
    const writer = createWriter(1, warnings)
    writer.register(node, { layers: [], imposed: ['rotate'], moveSegment: true }, 'main:item')
    writer.stage(node, { rotate: 10, skewX: 5, rotateX: 20 })
    writer.flush('capture')

    expect(writer.captureMatrices(node)).toBeDefined()
    expect(warnings).toEqual([expect.objectContaining({
      code: 'RUNTIME_CAPTURE_UNCOMPOSED_TRANSFORM',
      context: { properties: ['rotateX'], imposed: ['rotate'] },
    })])
  })

  it('reports the 3D channels of a layered perso and writes its 2D composition without them', () => {
    const layered = createNode()
    const plain = createNode()
    const warnings: HtmlTransformWarning[] = []
    const writer = createWriter(1, warnings)
    writer.register(layered, { layers: [pulse(1.2)], imposed: [] }, 'main:item')
    writer.register(plain, undefined, 'main:plain')
    writer.stage(layered, { x: length(5), rotateX: 30, scaleZ: 2 })
    writer.stage(plain, { x: length(5), rotateX: 30 })

    expect(matrixOf(layered)).toEqual([1.2, 0, 0, 1.2, 5, 0])
    expect(plain.style.transform).toBe('translateX(5px) rotateX(30deg)')
    expect(warnings).toEqual([expect.objectContaining({
      code: 'RUNTIME_TRANSFORM_3D_UNCOMPOSED',
      persoKey: 'main:item',
      context: { properties: ['rotateX', 'scaleZ'] },
    })])
  })

  it('reports a singular written matrix and keeps the measurement', () => {
    const node = createNode()
    const warnings: HtmlTransformWarning[] = []
    const writer = createWriter(1, warnings)
    writer.register(node, { layers: [], imposed: ['scale'], moveSegment: true }, 'main:item')
    writer.stage(node, { scale: 0 })
    writer.flush('capture')

    expect(writer.captureMatrices(node)).toBeUndefined()
    expect(warnings.map((warning) => warning.code)).toEqual(['RUNTIME_CAPTURE_SINGULAR_TRANSFORM'])
  })
})

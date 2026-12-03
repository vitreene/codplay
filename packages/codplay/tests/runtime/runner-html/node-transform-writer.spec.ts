import { describe, expect, it } from 'vitest'

import { HtmlNodeTransformWriter } from '../../../src/runtime/runner-html/node-transform-writer'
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

/** Writer with its context. */
function createWriter(scale = 1): HtmlNodeTransformWriter {
  const context: HtmlMaterializerRuntimeContext = { numericLengthScale: scale }
  return new HtmlNodeTransformWriter(context)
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
    const carrier = { center: [10, 10] as const, rotate: 0, width: 20, height: 10 }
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

  it('gives no matrices when a channel cannot be composed', () => {
    const node = createNode()
    const writer = createWriter()
    writer.register(node, { layers: [], imposed: ['rotate'] })
    writer.stage(node, { x: '50%', rotate: 10 })

    expect(node.style.transform).toBe('translateX(50%) rotate(10deg)')
    expect(writer.captureMatrices(node)).toBeUndefined()
  })
})

/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { HtmlMotionPresentationHost } from '../../../src/runtime/runner-html'
import { HtmlNodeTransformWriter } from '../../../src/runtime/runner-html/node-transform-writer'
import type { HtmlMatrix, HtmlPose } from '../../../src/runtime/motion/html-types'
import type { ItemPresentation, PresentationFrame } from '../../../src/runtime/motion'
import type { ResolvedTransform } from '../../../src/runtime/player/pipeline/types'
import type { HtmlElementNode } from '../../../src/services/html-materializer-service-types'

/**
 * Motion presenters with the root geometry writer (plan `transform-layer-composition-plan.md`,
 * action 6): a local root receives its carrier through the writer, never inline; a reparented perso
 * composes its layers on its ghost, and the ghost's layered descendants mirror their source.
 */

const IDENTITY: HtmlMatrix = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }

/** Logical length in the configured unit. */
const length = (value: number) => ({ kind: 'length', unit: 'cqw', value })

/** A scale layer, as resolved by the pipeline. */
const pulse = (scale: number): ResolvedTransform['layers'][number] => ({
  source: 'pulse@0:main:0',
  translate: [0, 0],
  rotate: 0,
  scaleX: scale,
  scaleY: scale,
  orientToPath: false,
})

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

/** Creates a root, a host bound to its handles and a writer with a unit length scale. */
function setup(handles: ReadonlyMap<string, HTMLElement>) {
  const root = document.createElement('main')
  for (const node of handles.values()) if (node.parentElement === null) root.appendChild(node)
  document.body.appendChild(root)
  const writer = new HtmlNodeTransformWriter({ numericLengthScale: 1 })
  const host = new HtmlMotionPresentationHost(root, (itemId) => handles.get(itemId), () => root, writer)
  cleanups.push(() => {
    host.destroy()
    root.remove()
  })
  return { root, writer, host }
}

/** Registers a root with its transform data and its staged state. */
function register(writer: HtmlNodeTransformWriter, node: HTMLElement, transform: ResolvedTransform | undefined): void {
  writer.register(node as unknown as HtmlElementNode, transform)
  writer.stage(node as unknown as HtmlElementNode, { width: length(20), height: length(20) })
}

describe('motion presenters with the root geometry writer', () => {
  it('hands a local root its carrier through the writer, composed with its layers, without inline motion styles', () => {
    const source = document.createElement('article')
    const { writer, host } = setup(new Map([['item', source]]))
    register(writer, source, { layers: [pulse(1.5)], imposed: [], moveSegment: true })

    host.commit(createFrame([{ ...createItem('item'), representation: 'local', pose: createPose(30) }]))
    expect(source.style.getPropertyValue('transform')).toBe('')
    writer.flush('present')

    // Carrier T(30, 0), pulse 1.5 around the centre (10, 10), written around the CSS pivot.
    expect(source.style.getPropertyValue('transform')).toBe('matrix(1.5, 0, 0, 1.5, 30, 0)')
    expect(source.style.getPropertyPriority('transform')).toBe('')
    expect(source.style.getPropertyValue('width')).toBe('20px')
    for (const property of ['translate', 'rotate', 'scale', 'transition', 'transform-origin']) {
      expect(source.style.getPropertyValue(property)).toBe('')
    }
  })

  it('returns a local root to its state when its presentation ends, and keeps its carrier through a capture', () => {
    const source = document.createElement('article')
    const { writer, host } = setup(new Map([['item', source]]))
    register(writer, source, { layers: [], imposed: [], moveSegment: true })
    host.commit(createFrame([{ ...createItem('item'), representation: 'local', pose: createPose(30) }]))
    writer.flush('present')
    expect(source.style.getPropertyValue('transform')).toBe('matrix(1, 0, 0, 1, 30, 0)')

    host.prepareNaturalCapture()
    writer.flush('capture')
    expect(source.style.getPropertyValue('transform')).toBe('')
    writer.flush('present')
    expect(source.style.getPropertyValue('transform')).toBe('matrix(1, 0, 0, 1, 30, 0)')

    register(writer, source, undefined)
    host.commit(createFrame([]))
    writer.flush('present')
    expect(source.style.getPropertyValue('transform')).toBe('')
    expect(source.style.getPropertyValue('width')).toBe('20px')
  })

  it('composes the layers of a reparented perso on its ghost', () => {
    const source = document.createElement('article')
    const { root, writer, host } = setup(new Map([['item', source]]))
    register(writer, source, { layers: [pulse(1.5)], imposed: [], moveSegment: true })

    host.commit(createFrame([{ ...createItem('item'), pose: createPose(30) }]))

    // The ghost keeps `transform-origin: 0 0`: it receives the presented pose M itself.
    const ghost = findGhost(root)
    expect(ghost?.style.transform).toBe('matrix(1.5, 0, 0, 1.5, 25, -5)')
    expect(ghost?.style.width).toBe('20px')
  })

  it('composes the layers of a local descendant presented inside its ancestor ghost', () => {
    const parent = document.createElement('section')
    const child = document.createElement('article')
    parent.appendChild(child)
    const { root, writer, host } = setup(new Map([['parent', parent], ['child', child]]))
    register(writer, child, { layers: [pulse(1.5)], imposed: [], moveSegment: true })

    host.commit(createFrame([
      createItem('parent'),
      { ...createItem('child', 'parent'), representation: 'local' },
    ]))

    const clone = findGhost(root)?.querySelector('article')
    expect(clone?.style.transform).toBe('matrix(1.5, 0, 0, 1.5, -5, -5)')
    expect(child.style.transform).toBe('')
  })

  it('mirrors at each frame the layered geometry of a descendant on its ghost clone', () => {
    const parent = document.createElement('section')
    const child = document.createElement('article')
    parent.appendChild(child)
    const { root, writer, host } = setup(new Map([['parent', parent], ['child', child]]))
    register(writer, child, { layers: [pulse(1.2)], imposed: [] })

    host.commit(createFrame([createItem('parent')]))
    const clone = () => findGhost(root)?.querySelector('article')
    expect(clone()?.style.transform).toBe(child.style.transform)
    expect(clone()?.style.transform).toBe('matrix(1.2, 0, 0, 1.2, 0, 0)')

    register(writer, child, { layers: [pulse(1.4)], imposed: [] })
    host.commit(createFrame([createItem('parent')]))
    expect(clone()?.style.transform).toBe('matrix(1.4, 0, 0, 1.4, 0, 0)')

    register(writer, child, undefined)
    host.commit(createFrame([createItem('parent')]))
    expect(clone()?.style.transform).toBe('')
  })
})

/** Returns the first ghost of the overlay layer. */
function findGhost(root: Element): HTMLElement | undefined {
  const layer = Array.from(root.querySelectorAll<HTMLElement>('*')).find((candidate) => (
    candidate.style.position === 'absolute' && candidate.style.zIndex === '20' && candidate.style.width === '100%'
  ))
  return layer?.children[0] as HTMLElement | undefined
}

/** Creates one compact presentation frame. */
function createFrame(items: readonly ItemPresentation[]): PresentationFrame {
  return {
    timeMs: 0,
    graphRevision: 'graph',
    layoutRevision: 'layout',
    items: new Map(items.map((item) => [item.itemId, item])),
  }
}

/** Creates one reparented item. */
function createItem(itemId: string, parentItemId?: string): ItemPresentation {
  return {
    itemId,
    ...(parentItemId === undefined ? {} : { parentItemId }),
    targetId: parentItemId === undefined ? 'root' : `${parentItemId}:content`,
    targetOrder: 0,
    pose: createPose(0),
    representation: 'reparent',
    progress: 0.5,
  }
}

/** Creates one deterministic 20 × 20 pose at `x`. */
function createPose(x: number): HtmlPose {
  return {
    rect: { left: x, top: 0, width: 20, height: 20 },
    origin: { x, y: 0 },
    matrix: IDENTITY,
    parentMatrix: IDENTITY,
    rotationMatrix: IDENTITY,
    scaleX: 1,
    scaleY: 1,
    localWidth: 20,
    localHeight: 20,
    frameWidth: 20,
    frameHeight: 20,
  }
}

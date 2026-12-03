/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'

import { captureHtmlLayoutSnapshot } from '../../../src/runtime/runner-html/layout-snapshot'
import { HtmlNodeTransformWriter } from '../../../src/runtime/runner-html/node-transform-writer'
import type { SolvedScene } from '../../../src/runtime/player'
import type { ResolvedTransform } from '../../../src/runtime/player/pipeline/types'
import type { HtmlElementNode } from '../../../src/services/html-materializer-service-types'

describe('HTML layout snapshot coordinates', () => {
  it('keeps story-local coordinates without reading outside the story root', () => {
    const outer = document.createElement('section')
    const storyRoot = document.createElement('main')
    const item = document.createElement('article')
    outer.append(storyRoot)
    storyRoot.append(item)
    document.body.append(outer)

    outer.style.width = '400px'
    outer.style.height = '400px'
    storyRoot.style.width = '200px'
    storyRoot.style.height = '200px'
    item.style.width = '20px'
    item.style.height = '20px'
    defineRect(storyRoot, { left: 100, top: 100, width: 200, height: 200 })
    Object.defineProperties(item, {
      offsetParent: { value: storyRoot },
      offsetLeft: { value: 20 },
      offsetTop: { value: 20 },
      getBoundingClientRect: {
        value: () => { throw new Error('item geometry must not read a DOM rectangle') },
      },
    })
    Object.defineProperty(outer, 'getBoundingClientRect', {
      configurable: true,
      value: () => { throw new Error('outside story root must not be measured') },
    })
    const storyRootKey = 'story:root'
    const itemKey = 'story:item'
    const snapshot = captureHtmlLayoutSnapshot(
      storyRoot,
      new Map([[storyRootKey, storyRoot], [itemKey, item]]),
      createScene(storyRootKey, itemKey),
      new Set([itemKey]),
      'motion-story-story',
    )

    const captured = snapshot.items.get(itemKey)
    expect(captured?.localPose.origin[0]).toBeCloseTo(20)
    expect(captured?.localPose.origin[1]).toBeCloseTo(20)
    expect(captured?.rootPose.origin.x).toBeCloseTo(20)
    expect(captured?.rootPose.origin.y).toBeCloseTo(20)
  })
})

/**
 * Bounds of `move` without layers nor imposed channels (plan `transform-layer-composition-plan.md`,
 * action 7): the writer's matrices replace the measured transform of a perso root by `K · base`, where
 * `K` is what CSS rules add to the written matrix.
 */
describe('HTML layout snapshot of a layered perso', () => {
  afterEach(() => {
    document.body.replaceChildren()
    document.head.replaceChildren()
  })

  it('keeps a pulse active at the capture instant out of the bound', () => {
    const { storyRoot, item, nodes, scene, writer } = createLayeredFixture({ layers: [pulse(1.5)], imposed: [] })

    const measured = captureHtmlLayoutSnapshot(storyRoot, nodes, scene, new Set([ITEM_KEY]), 'motion-story-story')
    const bound = captureHtmlLayoutSnapshot(
      storyRoot,
      nodes,
      scene,
      new Set([ITEM_KEY]),
      'motion-story-story',
      (node) => writer.captureMatrices(node),
    )

    expect(item.style.transform).toBe('matrix(1.5, 0, 0, 1.5, 10, 0)')
    // Measured: the pulse around the pivot (10, 10) moves the box corner to (25, 15).
    expect(measured.items.get(ITEM_KEY)?.rootPose.matrix.a).toBeCloseTo(1.5)
    expect(measured.items.get(ITEM_KEY)?.rootPose.origin.x).toBeCloseTo(25)
    // Bound: the state alone, `x` = 10 from the layout slot (20, 20).
    const captured = bound.items.get(ITEM_KEY)
    expect(captured?.rootPose.matrix.a).toBeCloseTo(1)
    expect(captured?.rootPose.matrix.d).toBeCloseTo(1)
    expect(captured?.rootPose.origin.x).toBeCloseTo(30)
    expect(captured?.rootPose.origin.y).toBeCloseTo(20)
    expect(captured?.localPose.origin[0]).toBeCloseTo(30)
    expect(captured?.localPose.origin[1]).toBeCloseTo(20)
  })

  it('keeps the scale of a class applied with move in the arrival bound', () => {
    const style = document.createElement('style')
    style.textContent = '.arrival { scale: 1.5 }'
    document.head.append(style)
    const { storyRoot, item, nodes, scene, writer } = createLayeredFixture({ layers: [pulse(1.2)], imposed: [] })
    item.className = 'arrival'

    const bound = captureHtmlLayoutSnapshot(
      storyRoot,
      nodes,
      scene,
      new Set([ITEM_KEY]),
      'motion-story-story',
      (node) => writer.captureMatrices(node),
    )

    // K = T(o) · S(1.5) · T(−o), base = T(10, 0), pivot o = (10, 10):
    // corner = o + 1.5 · ((10, 0) − o) = (10, −5), from the layout slot (20, 20).
    const captured = bound.items.get(ITEM_KEY)
    expect(captured?.rootPose.matrix.a).toBeCloseTo(1.5)
    expect(captured?.rootPose.matrix.d).toBeCloseTo(1.5)
    expect(captured?.rootPose.origin.x).toBeCloseTo(30)
    expect(captured?.rootPose.origin.y).toBeCloseTo(15)
  })

  it('anchors a layered capture root on its rendered rectangle, then removes its pulse', () => {
    const { storyRoot, nodes, scene, writer } = createLayeredFixture({ layers: [], imposed: [] })
    writer.register(storyRoot as unknown as HtmlElementNode, { layers: [pulse(1.5)], imposed: [] })
    writer.stage(storyRoot as unknown as HtmlElementNode, {
      width: length(200),
      height: length(200),
      'transform-origin': '100 100',
    })
    // The pulse around the centre renders the 200 × 200 root at (50, 50), 300 × 300.
    defineRect(storyRoot, { left: 50, top: 50, width: 300, height: 300 })

    const measured = captureHtmlLayoutSnapshot(storyRoot, nodes, scene, new Set([ITEM_KEY]), 'motion-story-story')
    const bound = captureHtmlLayoutSnapshot(
      storyRoot,
      nodes,
      scene,
      new Set([ITEM_KEY]),
      'motion-story-story',
      (node) => writer.captureMatrices(node),
    )

    expect(measured.rootPose?.matrix.a).toBeCloseTo(1.5)
    expect(measured.rootPose?.origin.x).toBeCloseTo(50)
    expect(bound.rootPose?.matrix.a).toBeCloseTo(1)
    expect(bound.rootPose?.origin.x).toBeCloseTo(100)
    expect(bound.rootPose?.origin.y).toBeCloseTo(100)
  })
})

const STORY_ROOT_KEY = 'story:root'
const ITEM_KEY = 'story:item'

/** Logical length in the configured unit. */
const length = (value: number) => ({ kind: 'length', unit: 'cqw', value })

/** Pulse layer of uniform scale. */
function pulse(scale: number): ResolvedTransform['layers'][number] {
  return { source: 'pulse@0:main:0', translate: [0, 0], rotate: 0, scaleX: scale, scaleY: scale, orientToPath: false }
}

/**
 * A story root (200 × 200 at (100, 100)) holding one item in a 20 × 20 slot at (20, 20). The item's
 * geometry is written by the root geometry writer: `x` = 10, pivot (10, 10), and its transform data.
 */
function createLayeredFixture(transform: ResolvedTransform): Readonly<{
  storyRoot: HTMLElement
  item: HTMLElement
  nodes: ReadonlyMap<string, unknown>
  scene: SolvedScene
  writer: HtmlNodeTransformWriter
}> {
  const storyRoot = document.createElement('main')
  const item = document.createElement('article')
  storyRoot.append(item)
  document.body.append(storyRoot)
  storyRoot.style.width = '200px'
  storyRoot.style.height = '200px'
  defineRect(storyRoot, { left: 100, top: 100, width: 200, height: 200 })
  Object.defineProperties(item, {
    offsetParent: { value: storyRoot },
    offsetLeft: { value: 20 },
    offsetTop: { value: 20 },
  })
  const writer = new HtmlNodeTransformWriter({ numericLengthScale: 1 })
  writer.register(item as unknown as HtmlElementNode, transform)
  writer.stage(item as unknown as HtmlElementNode, {
    x: length(10),
    width: length(20),
    height: length(20),
    'transform-origin': '10 10',
  })
  return {
    storyRoot,
    item,
    nodes: new Map([[STORY_ROOT_KEY, storyRoot], [ITEM_KEY, item]]),
    scene: createScene(STORY_ROOT_KEY, ITEM_KEY),
    writer,
  }
}

/** Creates the smallest solved story graph needed for the coordinate assertion. */
function createScene(storyRootKey: string, itemKey: string): SolvedScene {
  return {
    timeMs: 0,
    persos: {
      [storyRootKey]: {
        key: storyRootKey,
        storyId: 'story',
        placement: { mounted: true },
      },
      [itemKey]: {
        key: itemKey,
        storyId: 'story',
        placement: { mounted: true },
      },
    },
    graph: {
      revision: 'layout-snapshot-test',
      targetByPerso: {
        [storyRootKey]: 'story:stage',
        [itemKey]: 'story:outlet',
      },
      parentByPerso: { [itemKey]: storyRootKey },
      childrenByTarget: {
        'story:stage': [storyRootKey],
        'story:outlet': [itemKey],
      },
    },
  } as unknown as SolvedScene
}

/** Installs deterministic viewport geometry for one jsdom element. */
function defineRect(
  node: HTMLElement,
  rect: Readonly<{ left: number; top: number; width: number; height: number }>,
): void {
  Object.defineProperty(node, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      ...rect,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({ ...rect }),
    }),
  })
}

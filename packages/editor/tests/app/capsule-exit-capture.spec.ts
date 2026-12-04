/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { captureFreePoses } from '../../src/app/bridges/capsule-exit/capture-free-poses'
import { runtimeItemId } from '../../src/app/bridges/presentation-reading'
import type { Decor, EditorScene, Item } from '../../src/app/commands/types'

/** Gives one element the layout box a browser would compute; jsdom performs no layout. */
function placed(
  parent: HTMLElement,
  box: { left: number; top: number; width: number; height: number },
  transform = '',
): HTMLElement {
  const element = document.createElement('div')
  element.style.cssText = `width:${box.width}px;height:${box.height}px;${transform}`
  Object.defineProperties(element, {
    offsetLeft: { value: box.left },
    offsetTop: { value: box.top },
    offsetParent: { value: parent },
  })
  parent.append(element)
  return element
}

/** A grid capsule and a block in cell 1:1, then in cell 1:2 at its second pose. */
function sceneWith(initial: Partial<Decor> = {}): EditorScene {
  const block: Item = {
    id: 'block', type: 'bloc', parentId: 'cap', order: 'a', visible: true, contentId: null, initialDecorId: 'first',
    keyframes: [
      { id: 'in', timeMs: 0, decorId: 'first', channel: 'pose' },
      { id: 'next', timeMs: 1000, decorId: 'second', channel: 'pose' },
    ],
  }
  return {
    id: 'capsule-exit', meta: { title: 'Exit', durationMs: 4000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root', contents: {}, zones: {}, markerTracks: {},
    decors: {
      root: { id: 'root' }, cap: { id: 'cap' },
      first: { id: 'first', cell: { row: 1, col: 1 }, ...initial },
      second: { id: 'second', cell: { row: 1, col: 2 } },
    },
    items: [{
      id: 'cap', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'cap', keyframes: [],
      capsule: { kind: 'grille', distribution: { mode: 'stagger' }, grid: { rows: 1, cols: 2 } },
    }, block],
  }
}

/** Renders the host, the capsule and its two cells of 200 × 100; the block sits in the first one. */
function render(capsuleTransform = ''): HTMLElement {
  const host = placed(document.body, { left: 0, top: 0, width: 1000, height: 500 })
  const capsule = placed(host, { left: 100, top: 50, width: 400, height: 100 }, capsuleTransform)
  capsule.dataset.itemId = runtimeItemId('cap')
  const cells = [0, 1].map((index) => {
    const cell = placed(capsule, { left: index * 200, top: 0, width: 200, height: 100 })
    cell.dataset.editorCellTarget = `1:${index + 1}`
    return cell
  })
  placed(cells[0]!, { left: 0, top: 0, width: 200, height: 100 }).dataset.itemId = runtimeItemId('block')
  return host
}

describe('free poses of an item leaving its capsule for the root', () => {
  afterEach(() => { document.body.replaceChildren() })

  it('takes the place and size of the cell of each pose, in cqw', () => {
    const scene = sceneWith()
    const poses = captureFreePoses(render(), scene, scene.items[1]!)!
    expect(poses.map(({ keyframeId, offset }) => [keyframeId, offset.translate, offset.width, offset.height])).toEqual([
      [null, { x: 10, y: 5 }, 20, 10],
      ['in', { x: 10, y: 5 }, 20, 10],
      ['next', { x: 30, y: 5 }, 20, 10],
    ])
  })

  it.each([
    { rotate: 0, x: 10, y: 5 },
    // The pivot is at the area's corner: the item turns there, its layout place stays the area's.
    { rotate: 90, x: 10, y: 5 },
  ])('keeps a bordered item on its area, border included, at the same place (rotation $rotate)', ({ rotate, x, y }) => {
    const scene = sceneWith({
      style: { 'border-width': '1cqw', 'border-style': 'solid', width: '100%', height: '100%' },
      offset: { rotate, rotationOrigin: { fx: 0, fy: 0 } },
    })
    const [initial] = captureFreePoses(render(), scene, scene.items[1]!)!
    // Border box: the border grows inwards, the item keeps the size of its area.
    expect([initial!.offset.width, initial!.offset.height]).toEqual([20, 10])
    expect(initial!.offset.translate!.x).toBeCloseTo(x, 6)
    expect(initial!.offset.translate!.y).toBeCloseTo(y, 6)
  })

  it('adds the rotation and scale of the capsule to the offset of the item', () => {
    const scene = sceneWith({ offset: { rotate: 12, rotationOrigin: { fx: 0, fy: 0 } } })
    // The capsule turns by 90° and doubles in size around its top left corner.
    const [initial] = captureFreePoses(render('transform:matrix(0,2,-2,0,0,0);transform-origin:0px 0px'), scene, scene.items[1]!)!
    expect(initial!.offset.rotate).toBeCloseTo(102, 6)
    expect(initial!.offset.scale!.x).toBeCloseTo(2, 6)
    expect(initial!.offset.scale!.y).toBeCloseTo(2, 6)
    expect(initial!.offset.translate!.x).toBeCloseTo(10, 6)
    expect(initial!.offset.translate!.y).toBeCloseTo(5, 6)
    expect([initial!.offset.width, initial!.offset.height]).toEqual([20, 10])
  })

  it('defines only the position and size of each pose when the capsule neither turns nor scales it', () => {
    const scene = sceneWith({ offset: { rotate: 12, rotationOrigin: { fx: 0, fy: 0 } } })
    const poses = captureFreePoses(render(), scene, scene.items[1]!)!
    // The rotation stays the item's own: its rotation segments are not cut by the exit.
    expect(poses.map(({ offset }) => Object.keys(offset).sort())).toEqual(poses.map(() => ['height', 'translate', 'width']))
  })

  it('reads the automatic place of a pose on its own cell, wherever the item is now', () => {
    const scene = sceneWith()
    const { cell: _cell, ...automatic } = scene.decors.first!
    // Automatic at first (its rank: 1:1), then in 1:2, where it is shown now.
    const moved = { ...scene, decors: { ...scene.decors, first: automatic } }
    const host = render()
    host.querySelector('[data-editor-cell-target="1:2"]')!.append(host.querySelector(`[data-item-id="${runtimeItemId('block')}"]`)!)
    const poses = captureFreePoses(host, moved, moved.items[1]!)!
    expect(poses.map(({ offset }) => offset.translate)).toEqual([{ x: 10, y: 5 }, { x: 10, y: 5 }, { x: 30, y: 5 }])
  })

  it('captures nothing for an item its parent does not place, or without a rendered capsule', () => {
    const scene = sceneWith()
    expect(captureFreePoses(render(), scene, scene.items[0]!)).toBeNull()
    expect(captureFreePoses(placed(document.body, { left: 0, top: 0, width: 1000, height: 500 }), scene, scene.items[1]!)).toBeNull()
  })
})

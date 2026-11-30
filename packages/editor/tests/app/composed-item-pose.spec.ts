/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { captureParentTransform, composeRenderedItem, runtimeItemId } from '../../src/app/bridges/presentation-reading'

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

describe('pose of an item the player does not publish', () => {
  afterEach(() => { document.body.replaceChildren() })

  it('composes a nested item through its parent, in scene host coordinates', () => {
    const host = placed(document.body, { left: 0, top: 0, width: 800, height: 450 })
    const capsule = placed(host, { left: 120, top: 90, width: 600, height: 300 })
    const item = placed(capsule, { left: 40, top: 20, width: 200, height: 100 })
    item.dataset.itemId = runtimeItemId('block')

    expect(composeRenderedItem(host, 'block')).toMatchObject({
      representation: 'source',
      pose: { origin: { x: 160, y: 110 }, matrix: { a: 1, b: 0, c: 0, d: 1 }, localWidth: 200, localHeight: 100 },
    })
  })

  it('applies the parent transform to the child position and axes', () => {
    const host = placed(document.body, { left: 0, top: 0, width: 800, height: 450 })
    const capsule = placed(host, { left: 100, top: 50, width: 400, height: 200 }, 'transform:matrix(2,0,0,2,0,0);transform-origin:0px 0px')
    const item = placed(capsule, { left: 30, top: 10, width: 50, height: 40 })
    item.dataset.itemId = runtimeItemId('block')

    expect(composeRenderedItem(host, 'block')?.pose).toMatchObject({ origin: { x: 160, y: 70 }, matrix: { a: 2, d: 2 } })
  })

  it('reads the parent axes and the origin of the authored coordinates', () => {
    const host = placed(document.body, { left: 0, top: 0, width: 800, height: 450 })
    const capsule = placed(host, { left: 100, top: 50, width: 400, height: 200 }, 'transform:matrix(0,2,-2,0,0,0);transform-origin:0px 0px')
    const item = placed(capsule, { left: 30, top: 10, width: 50, height: 40 }, 'transform:matrix(1,0,0,1,7,9)')
    item.dataset.itemId = runtimeItemId('block')

    // The item's own transform is left out: it belongs to the authored coordinates.
    expect(captureParentTransform(host, 'block')).toEqual({ a: 0, b: 2, c: -2, d: 0, e: 80, f: 110 })
  })

  it('reports nothing for an item without a rendered layout box', () => {
    const host = placed(document.body, { left: 0, top: 0, width: 800, height: 450 })
    const item = placed(host, { left: 0, top: 0, width: 0, height: 0 })
    item.dataset.itemId = runtimeItemId('block')

    expect(composeRenderedItem(host, 'block')).toBeNull()
    expect(composeRenderedItem(host, 'absent')).toBeNull()
  })
})

/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { selectionFrameLocalToScene } from '@codplay/selection-frame/v2'
import type { SelectionFrameValue } from '../../src/decor-editor/types'
import { IMAGE_FRAMING_ICON_INSET_PX, IMAGE_FRAMING_ICON_SIZE_PX } from '../../src/app/config/image-framing'
import { OVERLAY_LAYERS } from '../../src/app/config/overlay-layers'
import { createImageFramingControl } from '../../src/image-framing/framing-control'

/** A 200 × 100 frame, turned a quarter, so that the corner of the icon is not where an unturned frame would put it. */
const FRAME: SelectionFrameValue = { x: 100, y: 50, width: 200, height: 100, rotate: 90 }

function pointerEvent(type: string, clientX: number, clientY: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'buttons', { value: type === 'pointerup' ? 0 : 1 })
  return event
}

describe('image framing control', () => {
  let host: HTMLElement
  let toggles: number
  let drags: Array<{ x: number; y: number }>
  let ends: boolean[]
  let control: ReturnType<typeof createImageFramingControl>

  beforeEach(() => {
    HTMLElement.prototype.setPointerCapture = () => undefined
    HTMLElement.prototype.hasPointerCapture = () => false
    HTMLElement.prototype.releasePointerCapture = () => undefined
    host = document.createElement('div')
    // The scene is shown at twice its logical size: 1 pixel on screen is half a pixel of the scene.
    Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, width: 1200, height: 800, right: 1200, bottom: 800 }) })
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 600 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 400 })
    document.body.append(host)
    toggles = 0
    drags = []
    ends = []
    control = createImageFramingControl(host, {
      onToggle: () => { toggles += 1 },
      onDrag: (delta) => drags.push(delta),
      onDragEnd: (apply) => ends.push(apply),
    })
  })

  afterEach(() => {
    control.destroy()
    document.body.replaceChildren()
  })

  const icon = () => host.querySelector<HTMLElement>('[data-image-framing]')!
  const centre = () => [Number.parseFloat(icon().style.left) + IMAGE_FRAMING_ICON_SIZE_PX / 2, Number.parseFloat(icon().style.top) + IMAGE_FRAMING_ICON_SIZE_PX / 2] as const

  it('is hidden until a frame is given, then hidden again with none', () => {
    expect(icon().style.display).toBe('none')
    control.render({ frame: FRAME, active: false })
    expect(icon().style.display).toBe('')
    control.render(null)
    expect(icon().style.display).toBe('none')
  })

  it('sits inside the top-right corner of the frame, following its turn', () => {
    control.render({ frame: FRAME, active: false })
    const half = IMAGE_FRAMING_ICON_SIZE_PX / 2
    const expected = selectionFrameLocalToScene(FRAME, FRAME.width - IMAGE_FRAMING_ICON_INSET_PX - half, IMAGE_FRAMING_ICON_INSET_PX + half)
    expect(centre()[0]).toBeCloseTo(expected.x, 5)
    expect(centre()[1]).toBeCloseTo(expected.y, 5)
  })

  describe('when the image is partly outside the scene (600 × 400)', () => {
    const half = IMAGE_FRAMING_ICON_SIZE_PX / 2
    const margin = IMAGE_FRAMING_ICON_INSET_PX + half

    it('stays visible: its corner past the right or the top edge is brought back inside, over the image', () => {
      // Spans x from 300 to 700 and y from -50 to 150: its top-right corner is past the right and the top edges.
      control.render({ frame: { x: 300, y: -50, width: 400, height: 200 }, active: false })
      expect(centre()[0]).toBeCloseTo(600 - margin, 5)
      expect(centre()[1]).toBeCloseTo(margin, 5)
    })

    it('stays visible past the bottom and left edges too', () => {
      control.render({ frame: { x: -300, y: 300, width: 320, height: 300, rotate: 0 }, active: false })
      expect(centre()[0]).toBeGreaterThanOrEqual(margin)
      expect(centre()[1]).toBeLessThanOrEqual(400 - margin)
    })

    it('does not move for an image inside the scene', () => {
      control.render({ frame: { x: 100, y: 100, width: 200, height: 100 }, active: false })
      expect(centre()[0]).toBeCloseTo(300 - margin, 5)
      expect(centre()[1]).toBeCloseTo(100 + margin, 5)
    })
  })

  it('stays upright whatever the turn of the frame, and lies above the Selection Frame', () => {
    control.render({ frame: FRAME, active: false })
    expect(icon().style.transform).toBe('')
    expect(Number(icon().style.zIndex)).toBeGreaterThan(Number(OVERLAY_LAYERS.selectionFrame))
    expect(Number(icon().style.zIndex)).toBeLessThan(Number(OVERLAY_LAYERS.motionControl))
    expect(icon().dataset.editorOverlay).toBe('image-framing')
    expect(icon().style.pointerEvents).toBe('auto')
  })

  it('shows whether the framing is on, and carries no label on the scene', () => {
    control.render({ frame: FRAME, active: false })
    expect(icon().getAttribute('aria-pressed')).toBe('false')
    control.render({ frame: FRAME, active: true })
    expect(icon().getAttribute('aria-pressed')).toBe('true')
    expect(icon().textContent).toBe('')
  })

  it('toggles the framing on a click', () => {
    control.render({ frame: FRAME, active: false })
    icon().click()
    expect(toggles).toBe(1)
  })

  it('does not drag while the framing is off', () => {
    control.render({ frame: FRAME, active: false })
    icon().dispatchEvent(pointerEvent('pointerdown', 0, 0))
    icon().dispatchEvent(pointerEvent('pointermove', 40, 40))
    icon().dispatchEvent(pointerEvent('pointerup', 40, 40))
    expect(drags).toEqual([])
    expect(ends).toEqual([])
  })

  it('reports the drag in scene pixels from where it began, and ends it on release', () => {
    control.render({ frame: FRAME, active: true })
    icon().dispatchEvent(pointerEvent('pointerdown', 100, 100))
    icon().dispatchEvent(pointerEvent('pointermove', 140, 80))
    expect(drags.at(-1)).toEqual({ x: 20, y: -10 })
    icon().dispatchEvent(pointerEvent('pointermove', 100, 100))
    expect(drags.at(-1)).toEqual({ x: 0, y: 0 })
    icon().dispatchEvent(pointerEvent('pointermove', 120, 100))
    icon().dispatchEvent(pointerEvent('pointerup', 120, 100))
    expect(ends).toEqual([true])
  })

  it('does not toggle the framing after a drag, but still does after a plain click', () => {
    control.render({ frame: FRAME, active: true })
    icon().dispatchEvent(pointerEvent('pointerdown', 100, 100))
    icon().dispatchEvent(pointerEvent('pointermove', 140, 100))
    icon().dispatchEvent(pointerEvent('pointerup', 140, 100))
    icon().click()
    expect(toggles).toBe(0)
    icon().dispatchEvent(pointerEvent('pointerdown', 100, 100))
    icon().dispatchEvent(pointerEvent('pointerup', 100, 100))
    icon().click()
    expect(toggles).toBe(1)
    expect(ends).toEqual([true])
  })

  it('is removed with the overlay', () => {
    control.destroy()
    expect(host.querySelector('[data-image-framing]')).toBeNull()
  })
})

/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { OVERLAY_LAYERS } from '../../src/app/config/overlay-layers'
import { EASING_CURSOR_SIZE_PX, EASING_CURSOR_STOPS } from '../../src/app/config/easing-cursor'
import { defaultStopIndex } from '../../src/motion-editor/easing-cursor/easing-cursor'
import { motionPathPointAtProgress, resolveMotionGeometryPose } from '../../src/motion-editor/geometry'
import { createMotionGeometryStore } from '../../src/motion-editor/geometry-store'
import { createMotionOverlay, type MotionOverlaySegment } from '../../src/motion-editor/overlay'

const SOURCE = resolveMotionGeometryPose({ x: 20, y: 30, width: 100, height: 60 })
const TARGET = resolveMotionGeometryPose({ x: 220, y: 120, width: 100, height: 60 })

/** The active segment, straight unless a control point bends it. */
function segment(extra: Partial<MotionOverlaySegment> = {}): MotionOverlaySegment {
  return {
    id: 's',
    sourceKeyframeId: 'kf-a',
    targetKeyframeId: 'kf-b',
    sourceGeometry: SOURCE,
    targetGeometry: TARGET,
    control: { x: (SOURCE.pathAnchor.x + TARGET.pathAnchor.x) / 2, y: (SOURCE.pathAnchor.y + TARGET.pathAnchor.y) / 2 },
    active: true,
    ...extra,
  }
}

/** The pointer event shape the shared gesture-session adapter expects in jsdom. */
function pointerEvent(type: string, clientX: number, clientY: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'buttons', { value: type === 'pointerup' ? 0 : 1 })
  return event
}

describe('motion overlay — easing cursor of a segment', () => {
  let host: HTMLElement
  let changes: Array<[string | undefined, string]>
  let overlay: ReturnType<typeof createMotionOverlay>
  let store: ReturnType<typeof createMotionGeometryStore>

  beforeEach(() => {
    HTMLElement.prototype.setPointerCapture = () => undefined
    HTMLElement.prototype.hasPointerCapture = () => false
    HTMLElement.prototype.releasePointerCapture = () => undefined
    host = document.createElement('div')
    Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400 }) })
    document.body.append(host)
    changes = []
    store = createMotionGeometryStore()
    overlay = createMotionOverlay(host, {
      onActivateRole: () => undefined,
      onPathActivate: () => undefined,
      onPathChange: () => undefined,
      onEasingChange: (keyframeId, easing) => changes.push([keyframeId, easing]),
    }, store)
  })

  afterEach(() => {
    overlay.destroy()
    document.body.replaceChildren()
  })

  const show = (value: MotionOverlaySegment | null) => store.publish({ selection: { geometry: SOURCE, enabled: true }, segments: value === null ? [] : [value], ghosts: [], initialGhost: null })
  const cursor = () => host.querySelector<HTMLElement>('[data-easing-cursor]')!
  const centre = (element: HTMLElement) => [Number.parseFloat(element.style.left) + EASING_CURSOR_SIZE_PX / 2, Number.parseFloat(element.style.top) + EASING_CURSOR_SIZE_PX / 2]
  const along = (progress: number, value = segment()) => motionPathPointAtProgress(value.sourceGeometry.pathAnchor, value.control, value.targetGeometry.pathAnchor, progress)

  it('is hidden until a segment is shown, and shown on a straight one as on a curved one', () => {
    expect(cursor().style.display).toBe('none')
    show(segment())
    expect(cursor().style.display).not.toBe('none')
    show(null)
    expect(cursor().style.display).toBe('none')
  })

  it('stands on the segment itself: on the line, and on the arc when the path is bent', () => {
    show(segment())
    const straight = along(EASING_CURSOR_STOPS[defaultStopIndex()]!.progress)
    expect(centre(cursor())[0]).toBeCloseTo(straight.x, 1)
    expect(centre(cursor())[1]).toBeCloseTo(straight.y, 1)

    const bent = segment({ control: { x: 200, y: 30 } })
    show(bent)
    const onArc = along(EASING_CURSOR_STOPS[defaultStopIndex()]!.progress, bent)
    expect(centre(cursor())[0]).toBeCloseTo(onArc.x, 1)
    expect(centre(cursor())[1]).toBeCloseTo(onArc.y, 1)
    expect(Math.abs(onArc.y - straight.y)).toBeGreaterThan(5)
  })

  it('shows the default curve as an empty cursor, and the segment’s own curve as a full one at its place', () => {
    show(segment())
    expect(cursor().dataset.explicit).toBe('false')
    show(segment({ easing: 'out(3)' }))
    expect(cursor().dataset.explicit).toBe('true')
    const place = along(EASING_CURSOR_STOPS[6]!.progress)
    expect(centre(cursor())[0]).toBeCloseTo(place.x, 1)
    show(segment({ easing: 'inOut' }))
    expect(cursor().dataset.explicit).toBe('false')
  })

  it('marks the eight positions on the path, and none on the inflexion point; no label is written', () => {
    show(segment())
    const ticks = [...host.querySelectorAll<SVGElement>('[data-easing-tick]')]
    expect(ticks).toHaveLength(8)
    const middle = along(0.5)
    expect(ticks.some((tick) => Math.hypot(Number(tick.getAttribute('cx')) - middle.x, Number(tick.getAttribute('cy')) - middle.y) < 2)).toBe(false)
    // The tension reads on the curve: neither the cursor nor the path carries a label.
    expect(cursor().textContent).toBe('')
    expect(host.querySelector('svg')!.textContent).toBe('')
  })

  it('snaps to the nearest position while dragged, and reports the string on release', () => {
    show(segment())
    const near = along(EASING_CURSOR_STOPS[7]!.progress - 0.01)
    cursor().dispatchEvent(pointerEvent('pointerdown', ...centre(cursor()) as [number, number]))
    cursor().dispatchEvent(pointerEvent('pointermove', near.x, near.y + 20))
    const snapped = along(EASING_CURSOR_STOPS[7]!.progress)
    expect(centre(cursor())[0]).toBeCloseTo(snapped.x, 1)
    expect(changes).toEqual([])
    cursor().dispatchEvent(pointerEvent('pointerup', near.x, near.y))
    expect(changes).toEqual([['kf-b', 'out(4)']])
  })

  it('lands beside the inflexion point, never on it, when dragged there', () => {
    show(segment())
    const middle = along(0.5)
    cursor().dispatchEvent(pointerEvent('pointerdown', ...centre(cursor()) as [number, number]))
    cursor().dispatchEvent(pointerEvent('pointermove', middle.x, middle.y))
    cursor().dispatchEvent(pointerEvent('pointerup', middle.x, middle.y))
    expect(['in(1)', 'out(1)']).toContain(changes[0]![1])
    expect(Math.hypot(centre(cursor())[0] - middle.x, centre(cursor())[1] - middle.y)).toBeGreaterThan(EASING_CURSOR_SIZE_PX / 2)
  })

  it('sends nothing for a click that does not move the cursor: the default curve stays', () => {
    show(segment())
    cursor().dispatchEvent(pointerEvent('pointerdown', ...centre(cursor()) as [number, number]))
    cursor().dispatchEvent(pointerEvent('pointerup', ...centre(cursor()) as [number, number]))
    expect(changes).toEqual([])
    expect(cursor().dataset.explicit).toBe('false')
  })

  it('lies above the Selection Frame and the transition controls, below the curve handle', () => {
    const layer = Number(cursor().style.zIndex)
    expect(layer).toBeGreaterThan(Number(OVERLAY_LAYERS.transitionControl))
    expect(layer).toBeLessThan(Number(OVERLAY_LAYERS.motionControl))
    expect(cursor().dataset.editorOverlay).toBe('easing-cursor')
    expect(cursor().style.pointerEvents).toBe('auto')
  })

  it('goes with the rest of the overlay: hidden while suspended, removed when destroyed', () => {
    show(segment())
    overlay.setSuspended(true)
    expect(cursor().style.display).toBe('none')
    overlay.setSuspended(false)
    expect(cursor().style.display).not.toBe('none')
    overlay.destroy()
    expect(host.querySelector('[data-easing-cursor]')).toBeNull()
    expect(host.querySelector('[data-easing-tick]')).toBeNull()
  })
})

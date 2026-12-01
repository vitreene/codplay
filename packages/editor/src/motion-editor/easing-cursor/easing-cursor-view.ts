import { bindGestureSession, type GestureSessionHandle } from '@codplay/selection-frame/gesture-session'
import {
  EASING_CURSOR_DEFAULT_STOP,
  EASING_CURSOR_SIZE_PX,
  EASING_CURSOR_STOPS,
} from '../../app/config/easing-cursor'
import { OVERLAY_LAYERS } from '../../app/config/overlay-layers'
import type { MotionPoint } from '../geometry'
import { easingForStop, nearestStopIndex, progressOfPoint, stopIndexOfEasing } from './easing-cursor'

/** The segment the cursor is drawn on. */
export type EasingCursorTarget = Readonly<{
  /** The point of the segment's path at a progress from 0 to 1, by arc length. */
  pointAt: (progress: number) => MotionPoint
  /** The keyframe the segment ends at, which owns its curve. */
  targetKeyframeId: string
  /** The segment's own curve, absent while it keeps the default one. */
  easing: string | undefined
}>

export interface EasingCursorView {
  /** Draws the cursor on a segment; null hides everything. */
  render: (target: EasingCursorTarget | null) => void
  destroy: () => void
}

type Session = { pointerId: number; moved: boolean }

const SVG_NS = 'http://www.w3.org/2000/svg'
const AMBER = '#f59e0b'
/** Points of the accentuated stretch of path. */
const EMPHASIS_SAMPLES = 24

/**
 * The cursor that sets the curve of a segment: one position among eight along its path, `in(n)`
 * before the inflexion point and `out(n)` after it. It snaps to the nearest position while dragged
 * and reports the string on release. Its look is only graphic: ticks on the path, and the stretch
 * between the near end and the cursor accentuated.
 */
export function createEasingCursorView(
  host: HTMLElement,
  svg: SVGSVGElement,
  callbacks: Readonly<{ onChange: (keyframeId: string, easing: string) => void }>,
): EasingCursorView {
  const doc = host.ownerDocument
  const cursor = doc.createElement('button')
  cursor.type = 'button'
  cursor.dataset.easingCursor = ''
  cursor.dataset.editorOverlay = 'easing-cursor'
  cursor.dataset.explicit = 'false'
  cursor.setAttribute('aria-label', 'Adoucissement de la trajectoire')
  cursor.title = 'Adoucissement de la trajectoire'
  Object.assign(cursor.style, {
    position: 'absolute',
    boxSizing: 'border-box',
    width: `${EASING_CURSOR_SIZE_PX}px`,
    height: `${EASING_CURSOR_SIZE_PX}px`,
    padding: '0',
    border: `2px solid ${AMBER}`,
    borderRadius: '3px',
    transform: 'rotate(45deg)',
    pointerEvents: 'auto',
    touchAction: 'none',
    cursor: 'grab',
    zIndex: OVERLAY_LAYERS.easingCursor,
    display: 'none',
  })
  const ticks = EASING_CURSOR_STOPS.map(() => {
    const tick = doc.createElementNS(SVG_NS, 'circle')
    tick.setAttribute('data-easing-tick', '')
    tick.setAttribute('r', '2')
    tick.setAttribute('fill', AMBER)
    tick.setAttribute('opacity', '0.7')
    tick.style.display = 'none'
    return tick
  })
  const emphasis = doc.createElementNS(SVG_NS, 'path')
  emphasis.setAttribute('data-easing-emphasis', '')
  emphasis.setAttribute('fill', 'none')
  emphasis.setAttribute('stroke', AMBER)
  emphasis.setAttribute('stroke-width', '4')
  emphasis.setAttribute('stroke-linecap', 'round')
  emphasis.style.display = 'none'
  svg.append(emphasis, ...ticks)
  host.appendChild(cursor)

  let target: EasingCursorTarget | null = null
  /** The position held by the pointer during a drag; null otherwise. */
  let draftStop: number | null = null

  /** Converts a client pointer coordinate into scene-host local coordinates. */
  function localPoint(event: PointerEvent): MotionPoint {
    const bounds = host.getBoundingClientRect()
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
  }

  /** Draws the cursor, its ticks and the accentuated stretch for the current target. */
  function draw(): void {
    const hidden = target === null
    cursor.style.display = hidden ? 'none' : ''
    emphasis.style.display = hidden ? 'none' : ''
    for (const tick of ticks) tick.style.display = hidden ? 'none' : ''
    if (target === null) return
    const own = stopIndexOfEasing(target.easing)
    const stopIndex = draftStop ?? own ?? EASING_CURSOR_DEFAULT_STOP
    const explicit = draftStop !== null || own !== null
    const stop = EASING_CURSOR_STOPS[stopIndex]!
    const place = target.pointAt(stop.progress)
    cursor.style.left = `${place.x - EASING_CURSOR_SIZE_PX / 2}px`
    cursor.style.top = `${place.y - EASING_CURSOR_SIZE_PX / 2}px`
    cursor.dataset.explicit = String(explicit)
    cursor.style.background = explicit ? AMBER : '#111827'
    EASING_CURSOR_STOPS.forEach((candidate, index) => {
      const point = target!.pointAt(candidate.progress)
      ticks[index]!.setAttribute('cx', String(point.x))
      ticks[index]!.setAttribute('cy', String(point.y))
    })
    // The stretch between the cursor and the end it eases: the start before the middle, the arrival after.
    const [from, to] = stop.side === 'in' ? [0, stop.progress] : [stop.progress, 1]
    const points = Array.from({ length: EMPHASIS_SAMPLES + 1 }, (_value, step) => target!.pointAt(from + (to - from) * step / EMPHASIS_SAMPLES))
    emphasis.setAttribute('d', points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${Number(point.x.toFixed(2))} ${Number(point.y.toFixed(2))}`).join(' '))
    emphasis.style.display = explicit ? '' : 'none'
  }

  const gesture: GestureSessionHandle = bindGestureSession<Session>(cursor, {
    onStart(event) {
      if (target === null) return null
      event.preventDefault()
      event.stopPropagation()
      return { pointerId: event.pointerId, moved: false }
    },
    onMove(event, session) {
      if (target === null || session.pointerId !== event.pointerId) return
      session.moved = true
      draftStop = nearestStopIndex(progressOfPoint(target.pointAt, localPoint(event)))
      draw()
    },
    onEnd(session, apply) {
      const chosen = draftStop
      draftStop = null
      // A click that does not move the cursor leaves the curve as it is.
      if (apply && session.moved && chosen !== null && target !== null) callbacks.onChange(target.targetKeyframeId, easingForStop(chosen))
      draw()
    },
  })

  return {
    render(next): void {
      target = next
      draw()
    },
    destroy(): void {
      gesture.unbind()
      cursor.remove()
      emphasis.remove()
      for (const tick of ticks) tick.remove()
    },
  }
}

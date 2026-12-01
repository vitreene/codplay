import { bindGestureSession } from '@codplay/selection-frame/gesture-session'
import { selectionFrameLocalToScene } from '@codplay/selection-frame/v2'
import type { SelectionFrameValue } from '../decor-editor/types'
import {
  IMAGE_FRAMING_ICON_INSET_PX,
  IMAGE_FRAMING_ICON_SIZE_PX,
  IMAGE_FRAMING_LABELS,
} from '../app/config/image-framing'
import { OVERLAY_LAYERS } from '../app/config/overlay-layers'

/** What the control shows: the frame of the selected image and whether its framing is on. */
export type ImageFramingControlState = Readonly<{ frame: SelectionFrameValue; active: boolean }>

export type ImageFramingControlCallbacks = Readonly<{
  /** The author asks to enter or leave the framing. */
  onToggle: () => void
  /** The pointer moved the image by this distance since the drag began, in scene pixels. */
  onDrag: (delta: Readonly<{ x: number; y: number }>) => void
  /** The drag ended: applied on release, abandoned when the browser cancels it. */
  onDragEnd: (apply: boolean) => void
}>

export type ImageFramingControlHandle = Readonly<{
  /** Places the icon on a frame, or hides it with `null`. */
  render: (state: ImageFramingControlState | null) => void
  isGestureActive: () => boolean
  destroy: () => void
}>

type DragSession = { startX: number; startY: number; moved: boolean }

const SVG_NS = 'http://www.w3.org/2000/svg'
const BLUE = '#4a90d9'
/** Corners of a frame, the icon of a framing that is off; four arrows once it is on. */
const GLYPH_OFF = 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'
const GLYPH_ON = 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3'
/** Distance, in scene pixels, under which a press is a click rather than a drag. */
const DRAG_THRESHOLD_PX = 0.5

/**
 * The icon that frames an image: it sits in the top-right corner of the selected image, toggles the
 * framing on a click and, while the framing is on, is the handle that moves the image inside its
 * frame. It stays upright and unscaled whatever the turn of the item, and only reports distances:
 * the bridge turns them into a position.
 */
export function createImageFramingControl(host: HTMLElement, callbacks: ImageFramingControlCallbacks): ImageFramingControlHandle {
  const doc = host.ownerDocument
  const element = doc.createElement('button')
  element.type = 'button'
  element.dataset.imageFraming = ''
  element.dataset.editorOverlay = 'image-framing'
  Object.assign(element.style, {
    position: 'absolute',
    boxSizing: 'border-box',
    width: `${IMAGE_FRAMING_ICON_SIZE_PX}px`,
    height: `${IMAGE_FRAMING_ICON_SIZE_PX}px`,
    padding: '2px',
    border: `1px solid ${BLUE}`,
    borderRadius: '4px',
    pointerEvents: 'auto',
    touchAction: 'none',
    zIndex: OVERLAY_LAYERS.imageFraming,
    display: 'none',
  })
  const glyph = doc.createElementNS(SVG_NS, 'path')
  const svg = doc.createElementNS(SVG_NS, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '100%')
  svg.setAttribute('height', '100%')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.append(glyph)
  element.append(svg)
  host.appendChild(element)

  let active = false
  /** Whether the click that follows a drag has to be ignored. */
  let dragJustEnded = false

  /** Converts a pointer position on the screen into scene pixels, with the scale the scene is shown at. */
  function toScene(clientX: number, clientY: number): { x: number; y: number } | null {
    const bounds = host.getBoundingClientRect()
    if (bounds.width <= 0 || bounds.height <= 0 || host.clientWidth <= 0 || host.clientHeight <= 0) return null
    return { x: clientX * host.clientWidth / bounds.width, y: clientY * host.clientHeight / bounds.height }
  }

  const gesture = bindGestureSession<DragSession>(element, {
    onStart(event) {
      if (!active) return null
      event.preventDefault()
      return { startX: event.clientX, startY: event.clientY, moved: false }
    },
    onMove(event, session) {
      const from = toScene(session.startX, session.startY)
      const to = toScene(event.clientX, event.clientY)
      if (from === null || to === null) return
      const delta = { x: to.x - from.x, y: to.y - from.y }
      if (!session.moved && Math.abs(delta.x) + Math.abs(delta.y) < DRAG_THRESHOLD_PX) return
      session.moved = true
      callbacks.onDrag(delta)
    },
    onEnd(session, apply) {
      if (!session.moved) return
      dragJustEnded = true
      callbacks.onDragEnd(apply)
    },
  })

  element.addEventListener('pointerdown', () => { dragJustEnded = false }, true)
  element.addEventListener('click', () => {
    if (dragJustEnded) {
      dragJustEnded = false
      return
    }
    callbacks.onToggle()
  })

  return {
    render(state): void {
      if (state === null) {
        gesture.abort()
        active = false
        element.style.display = 'none'
        return
      }
      active = state.active
      const half = IMAGE_FRAMING_ICON_SIZE_PX / 2
      const corner = selectionFrameLocalToScene(state.frame, state.frame.width - IMAGE_FRAMING_ICON_INSET_PX - half, IMAGE_FRAMING_ICON_INSET_PX + half)
      // An image partly outside the scene keeps its icon in view: the corner is brought back to the scene,
      // which still lies over the image as long as the image shows in the scene.
      const margin = IMAGE_FRAMING_ICON_INSET_PX + half
      const withinScene = (value: number, extent: number): number => extent > 0 ? Math.min(Math.max(value, margin), Math.max(margin, extent - margin)) : value
      const centre = { x: withinScene(corner.x, host.clientWidth), y: withinScene(corner.y, host.clientHeight) }
      element.style.display = ''
      element.style.left = `${centre.x - half}px`
      element.style.top = `${centre.y - half}px`
      element.style.cursor = active ? 'move' : 'pointer'
      element.style.background = active ? BLUE : '#ffffff'
      element.style.color = active ? '#ffffff' : BLUE
      glyph.setAttribute('d', active ? GLYPH_ON : GLYPH_OFF)
      glyph.setAttribute('stroke', 'currentColor')
      const label = active ? IMAGE_FRAMING_LABELS.leave : IMAGE_FRAMING_LABELS.enter
      element.setAttribute('aria-label', label)
      element.title = label
      element.setAttribute('aria-pressed', String(active))
    },
    isGestureActive: gesture.isActive,
    destroy(): void {
      gesture.unbind()
      gesture.abort()
      element.remove()
    },
  }
}

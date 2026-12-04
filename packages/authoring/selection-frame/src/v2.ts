/** V2-neutral selection-frame entry point with composable capability modules. */

import { bindGestureSession, type GestureSessionHandle } from './gesture-session'
import { createHandleNode, type HandleId } from './handle-geometry'
import { createRotationModifier } from './v2/rotation-modifier'
import type {
  SelectionFrameDelta,
  SelectionFrameHandleId,
  SelectionFrameV2Modifier,
  SelectionFrameV2ModifierHandle,
  SelectionFrameV2Handle,
  SelectionFrameV2CreationMode,
  SelectionFrameV2CreationResult,
  SelectionFrameV2Options,
  SelectionFrameValue,
} from './v2/types'

export type {
  SelectionFrameDelta,
  SelectionFrameHandleId,
  SelectionFrameRotationOrigin,
  SelectionFrameV2Modifier,
  SelectionFrameV2ModifierContext,
  SelectionFrameV2ModifierHandle,
  SelectionFrameV2Options,
  SelectionFrameV2Handle,
  SelectionFrameV2CreationMode,
  SelectionFrameV2CreationOptions,
  SelectionFrameV2CreationResult,
  SelectionFrameValue,
} from './v2/types'
export { createRotationModifier } from './v2/rotation-modifier'
export {
  rotateSelectionFrameAffine,
  selectionFrameLinearTransform,
  selectionFrameLocalToScene,
  updateSelectionFrameAffineOrigin,
} from './v2/affine-geometry'
export type { SelectionFrameLinearMatrix, SelectionFramePoint } from './v2/affine-geometry'
export { createZoneEditorV2 } from './zone-editor-v2'
export { gridBackgroundImage, uniformTrackGeometry } from './grid-geometry'
export type { ZoneEditorV2Options, ZoneEditorV2Pose } from './zone-editor-v2'
export type { ZoneEditorHandle } from './zone-editor'
export type { ZoneEditorState, ZoneGridModel, ZoneDef } from './zone-model'

type Gesture = Readonly<{
  startX: number
  startY: number
  handle?: SelectionFrameHandleId
}>

type CreationGesture = Readonly<{ startX: number; startY: number }>

type CreationTrace = Readonly<{
  x: number
  y: number
  width: number
  height: number
  result: SelectionFrameV2CreationResult
}>

const HANDLE_IDS: readonly SelectionFrameHandleId[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']

/** Length of one scaled axis of the frame, or 1 when that axis collapses. */
function apparentScale(length: number): number {
  return Number.isFinite(length) && length > 1e-8 ? length : 1
}

/** Creates the V2-neutral move/resize overlay and composes explicit capability modules. */
export function createSelectionFrameV2(options: SelectionFrameV2Options): SelectionFrameV2Handle {
  const doc = options.sceneRoot.ownerDocument
  const frame = doc.createElement('div')
  frame.dataset.selectionFrame = 'v2'
  frame.setAttribute('data-selection-frame', 'v2')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.position = 'absolute'
  frame.style.boxSizing = 'border-box'
  frame.style.border = '1px solid #38bdf8'
  frame.style.pointerEvents = 'auto'
  frame.style.touchAction = 'none'
  frame.style.zIndex = '1000'
  frame.style.display = 'none'

  const handles = new Map<SelectionFrameHandleId, HTMLElement>()
  for (const id of HANDLE_IDS) {
    const handle = createHandleNode({
      doc,
      id: id as HandleId,
      attributeName: 'data-selection-frame-handle',
      borderColor: '#0284c7',
      pointerEventsAuto: true,
    })
    frame.appendChild(handle)
    handles.set(id, handle)
  }
  options.sceneRoot.appendChild(frame)

  const creationSurface = options.creation === undefined ? null : doc.createElement('div')
  const creationPreview = creationSurface === null ? null : doc.createElement('div')
  if (creationSurface !== null && creationPreview !== null) {
    creationSurface.dataset.selectionFrameCreation = 'v2'
    creationSurface.setAttribute('data-selection-frame-creation', 'v2')
    creationSurface.setAttribute('aria-hidden', 'true')
    creationSurface.style.position = 'absolute'
    creationSurface.style.inset = '0'
    creationSurface.style.zIndex = '1200'
    creationSurface.style.pointerEvents = 'none'
    creationSurface.style.touchAction = 'none'
    creationSurface.style.display = 'none'
    creationPreview.dataset.selectionFrameCreationPreview = ''
    creationPreview.style.position = 'absolute'
    creationPreview.style.boxSizing = 'border-box'
    creationPreview.style.border = '1px dashed #0284c7'
    creationPreview.style.background = 'rgb(56 189 248 / 12%)'
    creationPreview.style.pointerEvents = 'none'
    creationPreview.style.display = 'none'
    creationSurface.appendChild(creationPreview)
    options.sceneRoot.appendChild(creationSurface)
  }

  let value: SelectionFrameValue | null = null
  let suspended = false
  let creationMode: SelectionFrameV2CreationMode | null = null
  const suppressedHandles = new Map<SelectionFrameHandleId, Set<symbol>>()
  const gestures: GestureSessionHandle[] = []
  const modifierHandles: SelectionFrameV2ModifierHandle[] = []

  /** Clamps a pointer coordinate to the creation surface's local content dimensions. */
  function localPoint(event: PointerEvent): Readonly<{ x: number; y: number }> | null {
    if (creationSurface === null) return null
    const width = options.sceneRoot.clientWidth
    const height = options.sceneRoot.clientHeight
    if (width <= 0 || height <= 0) return null
    return {
      x: Math.max(0, Math.min(width, event.offsetX)),
      y: Math.max(0, Math.min(height, event.offsetY)),
    }
  }

  /** Converts one local drag rectangle to the active free or track-based geometry. */
  function traceFrom(gesture: CreationGesture, event: PointerEvent): CreationTrace | null {
    const point = localPoint(event)
    if (point === null || creationSurface === null) return null
    const surfaceWidth = options.sceneRoot.clientWidth
    const surfaceHeight = options.sceneRoot.clientHeight
    const x = Math.min(gesture.startX, point.x)
    const y = Math.min(gesture.startY, point.y)
    const right = Math.max(gesture.startX, point.x)
    const bottom = Math.max(gesture.startY, point.y)
    if (creationMode?.kind !== 'grid') {
      return {
        x,
        y,
        width: right - x,
        height: bottom - y,
        result: { kind: 'rect', rect: { x, y, width: right - x, height: bottom - y } },
      }
    }

    const colStart = Math.max(0, Math.min(creationMode.cols - 1, Math.floor(x / surfaceWidth * creationMode.cols)))
    const rowStart = Math.max(0, Math.min(creationMode.rows - 1, Math.floor(y / surfaceHeight * creationMode.rows)))
    const colEnd = Math.max(colStart + 1, Math.min(creationMode.cols, Math.ceil(right / surfaceWidth * creationMode.cols)))
    const rowEnd = Math.max(rowStart + 1, Math.min(creationMode.rows, Math.ceil(bottom / surfaceHeight * creationMode.rows)))
    const area = { row: rowStart + 1, col: colStart + 1, rowSpan: rowEnd - rowStart, colSpan: colEnd - colStart }
    return {
      x: colStart / creationMode.cols * surfaceWidth,
      y: rowStart / creationMode.rows * surfaceHeight,
      width: area.colSpan / creationMode.cols * surfaceWidth,
      height: area.rowSpan / creationMode.rows * surfaceHeight,
      result: { kind: 'cell-area', area },
    }
  }

  /** Renders the most recent free or grid-snapped creation rectangle. */
  function renderCreationTrace(trace: CreationTrace | null): void {
    if (creationPreview === null) return
    if (trace === null) {
      creationPreview.style.display = 'none'
      return
    }
    creationPreview.style.display = ''
    creationPreview.style.left = `${trace.x}px`
    creationPreview.style.top = `${trace.y}px`
    creationPreview.style.width = `${trace.width}px`
    creationPreview.style.height = `${trace.height}px`
  }

  /** Shows the drawing surface only while a creation mode is active and the frame is unsuspended. */
  function renderCreationMode(): void {
    if (creationSurface === null) return
    const active = creationMode !== null && !suspended
    creationSurface.style.display = active ? '' : 'none'
    creationSurface.style.pointerEvents = active ? 'auto' : 'none'
    creationSurface.style.cursor = active ? 'crosshair' : ''
    renderCreationTrace(null)
    renderValue(value)
  }

  /** Updates the visibility of base handles after a modifier reserves one point. */
  function refreshHandleVisibility(): void {
    for (const [id, handle] of handles) {
      handle.style.display = (suppressedHandles.get(id)?.size ?? 0) > 0 ? 'none' : ''
    }
  }

  /** Lets one modifier reserve/release a base handle without owning its DOM. */
  function setHandleSuppressed(owner: symbol, handle: SelectionFrameHandleId, suppressed: boolean): void {
    const owners = suppressedHandles.get(handle) ?? new Set<symbol>()
    if (suppressed) {
      owners.add(owner)
      suppressedHandles.set(handle, owners)
    } else {
      owners.delete(owner)
      if (owners.size === 0) suppressedHandles.delete(handle)
    }
    refreshHandleVisibility()
  }

  /** Renders one accepted local-pixel value and notifies every composed modifier. */
  function renderValue(next: SelectionFrameValue | null): void {
    value = next
    for (const modifier of modifierHandles) modifier.update(next)
    if (next === null || suspended || creationMode !== null) {
      frame.style.display = 'none'
      return
    }
    frame.style.display = ''
    // The frame is never scaled: it takes the apparent size of the box, so that its outline and its
    // handles keep their size. Its transform keeps only the rotation, the shear and the flips; the
    // corners stay where the complete transform puts them. The value, and the gestures, keep the
    // local box and its scales.
    const width = Math.max(0, next.width)
    const height = Math.max(0, next.height)
    if (next.affineProjection !== undefined) {
      const { origin, matrix } = next.affineProjection
      const scaleX = apparentScale(Math.hypot(matrix.a, matrix.b))
      const scaleY = apparentScale(Math.hypot(matrix.c, matrix.d))
      frame.style.width = `${width * scaleX}px`
      frame.style.height = `${height * scaleY}px`
      frame.style.left = `${origin.x}px`
      frame.style.top = `${origin.y}px`
      frame.style.transformOrigin = '0 0'
      frame.style.transform = `matrix(${matrix.a / scaleX}, ${matrix.b / scaleX}, ${matrix.c / scaleY}, ${matrix.d / scaleY}, 0, 0)`
      refreshHandleVisibility()
      return
    }
    const fx = next.rotationOrigin?.fx ?? 0.5
    const fy = next.rotationOrigin?.fy ?? 0.5
    const scaleX = next.scaleX ?? 1
    const scaleY = next.scaleY ?? 1
    const apparentX = apparentScale(Math.abs(scaleX))
    const apparentY = apparentScale(Math.abs(scaleY))
    frame.style.width = `${width * apparentX}px`
    frame.style.height = `${height * apparentY}px`
    // The axis of the transform stays on the same scene point as on the local box.
    frame.style.left = `${next.x + fx * width * (1 - apparentX)}px`
    frame.style.top = `${next.y + fy * height * (1 - apparentY)}px`
    frame.style.transformOrigin = `${fx * 100}% ${fy * 100}%`
    frame.style.transform = `rotate(${next.rotate ?? 0}deg) scale(${Math.sign(scaleX) || 1}, ${Math.sign(scaleY) || 1})`
    refreshHandleVisibility()
  }

  const activeModifiers: readonly SelectionFrameV2Modifier[] = options.modifiers ?? [createRotationModifier()]
  const modifierContextBase = {
    sceneRoot: options.sceneRoot,
    frame,
    getValue: () => value,
    onPreview: options.onPreview,
    renderValue,
    onCommit: options.onCommit,
    onCancel: () => options.onCancel?.(),
    isSuspended: () => suspended,
  }
  for (const modifier of activeModifiers) {
    const owner = Symbol(modifier.name)
    modifierHandles.push(modifier.mount({
      ...modifierContextBase,
      setHandleSuppressed: (handle, suppressed) => setHandleSuppressed(owner, handle, suppressed),
    }))
  }

  /** Converts one pointer movement into the raw delta expected by the editor bridge. */
  function deltaFor(event: PointerEvent, gesture: Gesture): SelectionFrameDelta {
    const dx = event.clientX - gesture.startX
    const dy = event.clientY - gesture.startY
    return gesture.handle === undefined
      ? { kind: 'move', dx, dy }
      : { kind: 'resize', handle: gesture.handle, dx, dy }
  }

  /** Applies an accepted preview candidate returned by the owning editor. */
  function preview(event: PointerEvent, gesture: Gesture): void {
    const candidate = options.onPreview(deltaFor(event, gesture))
    if (candidate !== null) renderValue(candidate)
  }

  /** Ends one base gesture and delegates commit/abandonment to the owning editor. */
  function endGesture(gesture: Gesture, apply: boolean, event: PointerEvent | null): void {
    if (!apply) {
      options.onCancel?.()
      return
    }
    if (event !== null) preview(event, gesture)
    if (value !== null) options.onCommit(value)
  }

  const bodyGesture = bindGestureSession<Gesture>(frame, {
    onStart: (event) => {
      const target = event.target
      if (target instanceof Element && target.closest('[data-selection-frame-handle]') !== null) return null
      if (modifierHandles.some((modifier) => modifier.ownsTarget(target))) return null
      if (value === null || suspended) return null
      return { startX: event.clientX, startY: event.clientY }
    },
    onMove: preview,
    onEnd: endGesture,
  })
  gestures.push(bodyGesture)

  for (const [handleId, handle] of handles) {
    const gesture = bindGestureSession<Gesture>(handle, {
      onStart: (event) => value === null || suspended
        ? null
        : { startX: event.clientX, startY: event.clientY, handle: handleId },
      onMove: preview,
      onEnd: endGesture,
    })
    gestures.push(gesture)
  }

  const creationGesture = creationSurface === null || options.creation === undefined
    ? null
    : bindGestureSession<CreationGesture>(creationSurface, {
        onStart: (event) => {
          if (creationMode === null || suspended) return null
          event.preventDefault()
          const point = localPoint(event)
          return point === null ? null : { startX: point.x, startY: point.y }
        },
        onMove: (event, gesture) => renderCreationTrace(traceFrom(gesture, event)),
        onEnd: (gesture, apply, event) => {
          if (!apply || event === null) {
            renderCreationTrace(null)
            options.creation?.onCancel?.()
            return
          }
          const trace = traceFrom(gesture, event)
          renderCreationTrace(null)
          if (trace === null) return
          if (trace.result.kind === 'rect') {
            const minimum = Math.max(0, options.creation?.minTraceSizePx ?? 4)
            if (trace.result.rect.width < minimum || trace.result.rect.height < minimum) return
          }
          options.creation?.onCreate(trace.result)
        },
      })
  if (creationGesture !== null) gestures.push(creationGesture)

  return {
    element: frame,
    setValue(next): void {
      // A new selection/rebuild starts with no transient state from a previous capability module.
      suppressedHandles.clear()
      for (const modifier of modifierHandles) modifier.reset()
      renderValue(next)
    },
    setCreationMode(next): void {
      if (next !== null && creationSurface === null) {
        throw new Error('Selection-frame V2 creation was not configured for this handle.')
      }
      if (next?.kind === 'grid' && (!Number.isInteger(next.rows) || !Number.isInteger(next.cols) || next.rows < 1 || next.cols < 1)) {
        throw new RangeError('Selection-frame V2 creation grid rows and cols must be positive.')
      }
      if (
        creationMode?.kind !== next?.kind
        || (creationMode?.kind === 'grid' && next?.kind === 'grid' && (creationMode.rows !== next.rows || creationMode.cols !== next.cols))
      ) {
        creationGesture?.abort()
      }
      creationMode = next
      if (next === null) creationGesture?.abort()
      renderCreationMode()
    },
    setSuspended(next): void {
      suspended = next
      if (next) creationGesture?.abort()
      renderCreationMode()
      renderValue(value)
    },
    isGestureActive: () => gestures.some((gesture) => gesture.isActive())
      || modifierHandles.some((modifier) => modifier.isGestureActive()),
    destroy(): void {
      for (const gesture of gestures) gesture.unbind()
      creationSurface?.remove()
      for (const modifier of modifierHandles) modifier.destroy()
      frame.remove()
    },
  }
}

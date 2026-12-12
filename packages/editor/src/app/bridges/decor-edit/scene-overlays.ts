import type { SelectionFrameV2Handle } from '@codplay/selection-frame/v2'
import type { BlockMoveControlHandle } from '../block-move-control'
import type { ImageFramingControlHandle } from '../../../image-framing/framing-control'
import type { DecorBridgeContext } from './bridge-context'
import type { ItemType, RootPlacementMode } from '../../commands/types'
import { itemPlacedByCapsule } from './decor-patches'
import type { SelectionFrameValue } from '../../../decor-editor/types'
import { editedSceneOf } from '../../controller/edited-scene'
import { editsItems } from '../../controller/authoring-mode'
import { sceneToolsOff } from '../../controller/scene-tools'
import { ROOT_PLACEMENT_GRID } from '../../commands/root-placement-commands'
import { createRotationModifier, createSelectionFrameV2 } from '@codplay/selection-frame/v2'
import { createBlockMoveControl } from '../block-move-control'
import { createImageFramingControl } from '../../../image-framing/framing-control'
import { OVERLAY_LAYERS } from '../../config/overlay-layers'
import { shownInspectorPanel } from '../../controller/inspector-panel'
import { createFramingDrag } from '../../../image-framing/framing-drag'
import type { FramingDrag } from '../../../image-framing/framing-drag'
import { itemFrameNode } from '../presentation-reading'
import { IMAGE_FRAMING_DECOR_PATH } from '../../config/image-framing'
import { DEFAULT_MEDIA_FIT } from '../../config/media-defaults'

/**
 * The tools the Decor bridge mounts over the scene host, and the host they hang on. Each one exists
 * only while a host is bound; the bridge fills them when it mounts and empties them all when it
 * unmounts.
 */
export class SceneOverlays {
  private readonly ctx: DecorBridgeContext
  /**
   * The drag of a picture inside its frame goes through the decor circuit of the palette: it previews
   * `object-position` as a field being changed, and commits it at the end of the interaction.
   */
  readonly framingDrag: FramingDrag
  private readonly actions: DecorBridgeContext['actions']
  private readonly machine: DecorBridgeContext['machine']
  private readonly motionGeometry: DecorBridgeContext['motionGeometry']
  private readonly session: DecorBridgeContext['session']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.framingDrag = createFramingDrag({
      read: this.readImageFraming.bind(this),
      write: (position) => this.ctx.controller.applyPathPatch(IMAGE_FRAMING_DECOR_PATH, position),
      commit: () => this.ctx.controller.notifyInteractionEnd(),
      abort: () => this.ctx.edit.abortPhase(),
    })
    this.actions = ctx.actions
    this.machine = ctx.machine
    this.motionGeometry = ctx.motionGeometry
    this.session = ctx.session
  }

  /** The scene region the tools are mounted on; null while the scene is not shown. */
  sceneHost: HTMLElement | null = null
  /** The Selection Frame: move, resize, rotate. */
  selectionFrame: SelectionFrameV2Handle | null = null
  /** The control that moves a block in Block mode. */
  blockMoveControl: BlockMoveControlHandle | null = null
  /** The control that frames an image inside its box. */
  imageFramingControl: ImageFramingControlHandle | null = null
  /** Watches the size of the scene root. */
  resizeObserver: ResizeObserver | null = null
  /** The scene root's content width, as the observer last measured it. */
  sceneRootContentWidthPx: number | null = null
  /** The animation frame that runs the projection a root resize asked for. */
  resizeFrameRequest: number | null = null
  /** Stops following the tool state of the controller. */
  unsubscribeSceneToolState: (() => void) | null = null
  /** Stops following the selection geometry. */
  unsubscribeSelectionGeometry: (() => void) | null = null

  /** What the drag of a picture inside its frame starts from: the frame, the picture's natural size, its fit and its position; null when no picture is selected. */
  private readImageFraming() {
    const { scene, selection } = this.ctx.document()
    const target = scene === null ? null : this.ctx.target(scene, selection)
    const item = scene?.items.find((candidate) => candidate.id === target?.itemId)
    const frame = this.ctx.projection.displayFrame ?? this.motionGeometry.get().selection?.geometry.frame ?? null
    const image = item === undefined || this.sceneHost === null ? null : itemFrameNode(this.sceneHost, item.id)?.querySelector('img') ?? null
    if (scene === null || item?.type !== 'image' || frame === null || image === null) return null
    const position = this.ctx.controller.resolveField<string | undefined>(IMAGE_FRAMING_DECOR_PATH)
    return {
      frame,
      natural: { width: image.naturalWidth, height: image.naturalHeight },
      fit: (item.contentId === null ? undefined : scene.contents[item.contentId])?.mediaFit ?? DEFAULT_MEDIA_FIT,
      position: position.kind === 'uniform' ? position.value : undefined,
    }
  }

  /** Item creation in progress on the controller, if any. */
  activeCreationMode(): { itemType: ItemType; placementMode: RootPlacementMode } | null {
    const { creatingType, creatingPlacementMode } = this.machine.getSnapshot().context
    return creatingType === null || creatingPlacementMode === null ? null : { itemType: creatingType, placementMode: creatingPlacementMode }
  }

  /** Cancels a queued root-resize projection during host teardown. */
  cancelProjectionAfterResize(): void {
    if (this.resizeFrameRequest !== null) {
      const win = this.sceneHost?.ownerDocument.defaultView
      win?.cancelAnimationFrame(this.resizeFrameRequest)
    }
    this.resizeFrameRequest = null
    this.session.send({ type: 'RESIZE_CANCELLED' })
  }

  /** Shows only the control surface owned by the current Block tool and selected placement. */
  syncControlSurfaces(frame: SelectionFrameValue | null): void {
    const context = this.machine.getSnapshot().context
    const scene = editedSceneOf(context)
    const target = scene === null ? null : this.ctx.target(scene, context.selection)
    const item = scene?.items.find((candidate) => candidate.id === target?.itemId)
    const usesZonePlacement = scene !== null
      && item !== undefined
      && itemPlacedByCapsule(scene, item, this.ctx.authorTimeMs, target?.keyframeId)
    // The item's tools follow its capsule's definition, whatever the mode: an item its capsule
    // places gets the repositioning control, and the free frame only for Décalage.
    const selectionFrameActive = this.activeCreationMode() === null
      && editsItems(context.authoringMode)
      && (item === undefined ? context.authoringMode === null : !usesZonePlacement || context.editGesture === 'offset')
      && !context.imageFraming
    // The live frame: the gesture preview when one runs, else the item's frame.
    const liveFrame = this.ctx.projection.displayFrame ?? frame
    const displayedFrame = selectionFrameActive ? liveFrame : null
    this.selectionFrame?.setSuspended(sceneToolsOff(this.machine.getSnapshot()))
    this.selectionFrame?.setValue(displayedFrame)
    if (this.selectionFrame !== null) this.selectionFrame.element.style.pointerEvents = selectionFrameActive ? 'auto' : 'none'

    const zoneMoveActive = editsItems(context.authoringMode)
      && context.editGesture !== 'offset'
      && this.activeCreationMode() === null
      && !sceneToolsOff(this.machine.getSnapshot())
      && scene !== null
      && item !== undefined
      && usesZonePlacement
      && !context.imageFraming
    this.blockMoveControl?.setValue(zoneMoveActive ? liveFrame : null, zoneMoveActive)
    const framingAvailable = item?.type === 'image'
      && liveFrame !== null
      && editsItems(context.authoringMode)
      && this.activeCreationMode() === null
      && !sceneToolsOff(this.machine.getSnapshot())
    this.imageFramingControl?.render(framingAvailable ? { frame: liveFrame, active: context.imageFraming } : null)
  }

  /** Maps the persisted root placement mode to the selection-frame V2 drawing mode. */
  selectionModeFor() {
    return this.activeCreationMode()?.placementMode === 'fine-grid'
      ? { kind: 'grid' as const, ...ROOT_PLACEMENT_GRID['fine-grid'] }
      : { kind: 'free' as const }
  }
  /** Creates the tools once a scene host exists and binds them to the decor-owned callbacks. */
  mountSelectionFrame(host: HTMLElement): void {
    if (this.selectionFrame !== null && this.sceneHost === host) return
    // A new host replaces every scene overlay; the caller resynchronises the selection afterwards.
    this.unmountSelectionFrame()
    this.sceneHost = host
    const selectionFrame = this.createSelectionFrame(host)
    this.selectionFrame = selectionFrame
    this.blockMoveControl = this.createBlockMoveControl(host)
    this.imageFramingControl = createImageFramingControl(host, {
      onToggle: () => this.actions.toggleImageFraming(),
      onDrag: (delta) => this.framingDrag.move(delta),
      onDragEnd: (apply) => this.framingDrag.end(apply),
    })
    this.unsubscribeSelectionGeometry = this.motionGeometry.subscribe(({ selection }) => {
      this.syncControlSurfaces(selection?.geometry.frame ?? null)
    })
    const { scene, selection } = this.ctx.document()
    this.ctx.zones.mount(host)
    this.syncToolState()
    this.unsubscribeSceneToolState = this.followToolState()
    if (scene !== null) this.ctx.zones.sync(scene, selection)
    this.ctx.trajectory.mount(host)
    this.syncToolState()
    if (this.activeCreationMode() !== null) selectionFrame.setCreationMode(this.selectionModeFor())
    this.observeRootSize(host)
  }

  /** Creates the Selection Frame: move, resize, rotate, and the creation of an item by drawing it. */
  private createSelectionFrame(host: HTMLElement): SelectionFrameV2Handle {
    const rotationModifier = createRotationModifier()
    const selectionFrame = createSelectionFrameV2({
      sceneRoot: host,
      // V2 capabilities are composed explicitly. Rotation remains a reusable modifier rather
      // than becoming a branch in the neutral move/resize overlay; future CS modules can be added
      // here without changing the editor bridge contract.
      modifiers: [{
        ...rotationModifier,
        /** Adapts the existing rotation tool to the selected item's authoring policy. */
        mount: (context) => {
          const modifier = rotationModifier.mount(context)
          return {
            ...modifier,
            /** Presents rotation controls only at positions allowed by the item policy. */
            update: (value) => modifier.update(this.ctx.gestures.canRotateSelection() ? value : null),
          }
        },
      }],
      onPreview: this.ctx.gestures.previewFrame.bind(this.ctx.gestures),
      onCommit: this.ctx.gestures.commitSelectionFrameDrop.bind(this.ctx.gestures),
      onCancel: () => {
        this.session.send({ type: 'GESTURE_END' })
        this.ctx.edit.abortPhase()
      },
      creation: { onCreate: this.ctx.placementCommits.commitItemCreation.bind(this.ctx.placementCommits) },
    })
    selectionFrame.element.style.cursor = 'move'
    // The general Selection Frame sits above zone hit surfaces; Block mode uses its own
    // move-only control at the same layer.
    selectionFrame.element.style.zIndex = OVERLAY_LAYERS.selectionFrame
    selectionFrame.element.style.pointerEvents = 'auto'
    return selectionFrame
  }

  /** Creates the control that moves a block in Block mode. */
  private createBlockMoveControl(host: HTMLElement): BlockMoveControlHandle {
    return createBlockMoveControl({
      sceneRoot: host,
      onPreview: ({ dx, dy }) => this.ctx.gestures.previewFrame({ kind: 'move', dx, dy }),
      onCommit: this.ctx.gestures.commitSelectionFrameDrop.bind(this.ctx.gestures),
      // A move abandoned (the pointer was cancelled, the control hidden under it) ends the gesture too, as a release does.
      onCancel: (source) => {
        this.ctx.gestures.cancelZoneMovePreview(source)
        this.session.send({ type: 'GESTURE_END' })
      },
      onGestureStart: () => this.actions.pressBlockMove(),
      onGestureEnd: () => this.actions.releaseBlockMove(),
    })
  }

  /** Brings the control surfaces, the zones and the trajectory overlay in step with the tools. */
  private syncToolState(): void {
    this.syncControlSurfaces(this.motionGeometry.get().selection?.geometry.frame ?? null)
    this.ctx.zones.syncVisibility()
    this.ctx.trajectory.followTools()
  }

  /** Follows the tool state of the controller (mode, gesture, zones, inspector panel, Block move); returns what stops it. */
  private followToolState(): () => void {
    let seen = this.machine.getSnapshot()
    const subscription = this.machine.subscribe((snapshot) => {
      const next = snapshot.context
      const previous = seen.context
      if (next.authoringMode === previous.authoringMode
        && next.editGesture === previous.editGesture
        && next.imageFraming === previous.imageFraming
        && next.zonesVisible === previous.zonesVisible
        && next.hideZonesInBlockMode === previous.hideZonesInBlockMode
        && shownInspectorPanel(next.inspector) === shownInspectorPanel(previous.inspector)
        && snapshot.hasTag('blockMove') === seen.hasTag('blockMove')) return
      seen = snapshot
      this.syncToolState()
      if (next.authoringMode === previous.authoringMode) return
      const { scene, selection } = this.ctx.document()
      if (scene !== null) this.ctx.zones.sync(scene, selection)
      this.ctx.zones.syncSelection()
    })
    return () => subscription.unsubscribe()
  }

  /** Watches the size of the scene root: each resize asks for a projection. */
  private observeRootSize(host: HTMLElement): void {
    if (typeof ResizeObserver === 'undefined') return
    this.resizeObserver = new ResizeObserver(([entry]) => {
      if (entry !== undefined) {
        this.sceneRootContentWidthPx = entry.contentBoxSize[0]?.inlineSize ?? entry.contentRect.width
      }
      this.session.send({ type: 'RESIZE_NOTIFIED' })
    })
    this.resizeObserver.observe(host)
  }

  /** Removes the frame and root observer when the scene host is unavailable. */
  unmountSelectionFrame(): void {
    this.cancelProjectionAfterResize()
    this.resizeObserver?.disconnect()
    this.resizeObserver = null
    this.sceneRootContentWidthPx = null
    this.unsubscribeSelectionGeometry?.()
    this.unsubscribeSelectionGeometry = null
    this.unsubscribeSceneToolState?.()
    this.unsubscribeSceneToolState = null
    this.ctx.zones.unmount()
    this.blockMoveControl?.destroy()
    this.blockMoveControl = null
    this.imageFramingControl?.destroy()
    this.imageFramingControl = null
    this.selectionFrame?.destroy()
    this.selectionFrame = null
    this.ctx.trajectory.unmount()
    this.sceneHost = null
    this.ctx.projection.clear()
    this.session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    this.session.send({ type: 'GESTURE_END' })
    this.session.send({ type: 'COMMIT_CANDIDATE', candidate: null })
    this.ctx.projection.setActiveMotion(null)
    this.ctx.trajectory.clear()
  }
  // The projection runs after the runtime's own resize observer, which the next frame guarantees.
    /** The scene root was resized: the projection runs after the runtime has refreshed its own presentation, which the next frame guarantees. */
  requestResizeProjection(): void {
    const win = this.sceneHost?.ownerDocument.defaultView
    if (win?.requestAnimationFrame !== undefined) {
      this.resizeFrameRequest = win.requestAnimationFrame(() => this.ctx.selectionSync.refreshProjectionAfterResize())
      return
    }
    queueMicrotask(this.ctx.selectionSync.refreshProjectionAfterResize.bind(this.ctx.selectionSync))
  }

  /** Starts listening to the resizes of the scene root; returns what stops it. */
  subscribe(): Array<() => void> {
    const requested = this.ctx.session.on('resizeProjectionRequested', this.requestResizeProjection.bind(this))
    return [() => requested.unsubscribe()]
  }
}

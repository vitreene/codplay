import type { CodPlayPresentationItem, CodPlayPresentationPose } from 'codplay'
import { runtimeItemId, composeRenderedItem, presentedItemAt, readRotationOrigin, snapshotItemStyle, captureParentTransform } from '../presentation-reading'
import { LAYOUT_STORY_ID } from '../../../story-model/constants'
import { editedSceneOf } from '../../controller/edited-scene'
import { isSameAuthorTime } from '../../config/author-time'
import type { SelectionFrameValue } from '../../../decor-editor/types'
import { presentationPoseToSelectionFrame, presentationItemPoseToContentFrame } from '../../../motion-editor/geometry'
import { pxToCqw } from '../../../decor-editor/units'
import type { ParentTransform } from './parent-transform'
import type { DecorBridgeContext } from './bridge-context'
import type { Target } from './decor-target'

/** Reads what the player presents for the selected item: the scene root width, the rendered entry of an item, its pose and logical frame, and the transform its parent applies. */
export class PresentationReader {
  private readonly ctx: DecorBridgeContext
  private readonly coordination: DecorBridgeContext['coordination']
  private readonly machine: DecorBridgeContext['machine']
  private readonly overlays: DecorBridgeContext['overlays']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.coordination = ctx.coordination
    this.machine = ctx.machine
    this.overlays = ctx.overlays
  }

  /** Returns the current scene-root width used by the single logical-length conversion boundary. */
  sceneRootWidthPx(): number | null {
    if (this.overlays.sceneHost === null) return null
    const cssWidth = Number.parseFloat(getComputedStyle(this.overlays.sceneHost).width)
    const width = this.overlays.sceneRootContentWidthPx
      ?? (Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : this.overlays.sceneHost.clientWidth)
    return Number.isFinite(width) && width > 0 ? width : null
  }

  /**
   * Runtime entry of one item: the player publishes the items it moves. A nested item it does not
   * publish is composed from its rendered frame; at the scene root the authored frame is already
   * expressed in scene coordinates.
   */
  runtimeEntry(itemId: string): CodPlayPresentationItem | undefined {
    const published = this.coordination.presentation.get()?.items.find((entry) => entry.itemId === runtimeItemId(itemId))
    if (published !== undefined) return published
    return this.isNestedItem(itemId) && this.overlays.sceneHost !== null ? composeRenderedItem(this.overlays.sceneHost, itemId) ?? undefined : undefined
  }

  /**
   * True for an item that its parent places: one in a capsule, or one of a story that sits in the canvas of its block,
   * whose frame the author may have moved. The first-level items of the layout are in scene coordinates.
   */
  isNestedItem(itemId: string): boolean {
    const context = this.machine.getSnapshot().context
    const inContentStory = context.editedStoryId !== null && context.editedStoryId !== LAYOUT_STORY_ID
    return inContentStory || editedSceneOf(context)?.items.some((item) => item.id === itemId && item.parentId !== null) === true
  }

  /** Runtime entry of one item, only when the player shows the current author time. */
  currentEntry(itemId: string): CodPlayPresentationItem | null {
    const frame = this.coordination.presentation.get()
    if (frame?.items.some((entry) => entry.itemId === runtimeItemId(itemId))) {
      return presentedItemAt(frame, itemId, this.ctx.authorTimeMs)
    }
    const progress = this.coordination.transport.getProgress()
    return progress !== null && isSameAuthorTime(progress.timelineMs, this.ctx.authorTimeMs)
      ? this.runtimeEntry(itemId) ?? null
      : null
  }

  /**
   * The pose CodPlay publishes is the item's own (one item, one element); its pivot is the one the
   * item's logical state declares, never read from the rendered node.
   */
  presentedItemPose(itemId: string, pose: CodPlayPresentationPose): { pose: CodPlayPresentationPose; rotationOrigin?: SelectionFrameValue['rotationOrigin'] } {
    const rotationOrigin = readRotationOrigin(snapshotItemStyle(this.coordination.snapshot.get(), itemId)['transform-origin'])
    return rotationOrigin === undefined ? { pose } : { pose, rotationOrigin }
  }

  /** Reads a zone-owned runtime box and converts its author projection back to cqw. */
  readPresentedLogicalFrame(
    itemId: string,
    rootWidthPx: number,
    rotationOrigin: SelectionFrameValue['rotationOrigin'],
  ): SelectionFrameValue | null {
    const item = this.currentEntry(itemId)
    if (item === null) return null
    const presented = this.presentedItemPose(itemId, item.pose)
    const frame = presentationPoseToSelectionFrame(
      presented.pose,
      presented.rotationOrigin ?? rotationOrigin,
    )
    return {
      ...frame,
      x: pxToCqw(frame.x, rootWidthPx),
      y: pxToCqw(frame.y, rootWidthPx),
      width: pxToCqw(frame.width, rootWidthPx),
      height: pxToCqw(frame.height, rootWidthPx),
    }
  }

  /** Transform of the parent of a contained item; null at the scene root, in scene coordinates. */
  parentTransform(itemId: string): ParentTransform | null {
    return this.isNestedItem(itemId) && this.overlays.sceneHost !== null ? captureParentTransform(this.overlays.sceneHost, itemId) : null
  }

  /** Projects the current runtime pose and its affine content inset into the visible CS. */
  presentedFrameForItem(
    target: Target,
    authorFrame: SelectionFrameValue,
    rotationOrigin: SelectionFrameValue['rotationOrigin'],
  ): SelectionFrameValue | null {
    const item = this.currentEntry(target.itemId)
    if (item === null) return null
    // Capsules retain their existing native list layout; only leaf items use content composition.
    if (target.itemType === 'capsule') {
      return presentationPoseToSelectionFrame(item.pose, rotationOrigin)
    }
    const presented = this.presentedItemPose(target.itemId, item.pose)
    return presentationItemPoseToContentFrame(
      presented.pose,
      authorFrame.width,
      authorFrame.height,
      presented.rotationOrigin ?? rotationOrigin,
    )
  }
}

import type { DecorPatch, SelectionFrameValue } from '../../../decor-editor/types'
import type { CodPlaySnapshotPatch } from 'codplay'
import { EDITOR_V2_STORY_ID } from '../../../builder-v2/types'
import { storyDocIdOfItem } from '../../../builder-v2/story-docs'
import { previewStyle } from './frame-projection'
import { previewedCanvasFit } from '../../../story-model/story-frame'
import { storyCanvasId, canvasTransform } from '../../../builder-v2/story-blocks'
import type { EditorScene, Item } from '../../commands/types'
import type { Target } from './decor-target'
import type { DecorBridgeContext } from './bridge-context'
import type { DecorChangeEntry } from '../../../decor-editor/controller'
import { editRegistryKey } from './decor-edit-session-machine'
import { modificationsToDecorPatch } from '../../../decor-editor/modified-properties'
import { targetUsesTangent, authoredRotationAtGestureStart, displayFrameForAuthorFrame } from './motion-projection'
import { authorFrameForGesture, frameToOffsetPatch, readLogicalFrame, logicalFrameToPx } from './frame-projection'
import { mergePatch } from '../../../decor-editor/merge'
import { buildDecorCommands, materializeZoneFillStyle } from './decor-commands'
import { resolveDocumentDecorBase } from './decor-patches'
import { hasExplicitPlacementGeometry, missingZoneFillStyle, clearOffsetPlacementGeometry } from '../../commands/offset-placement'

/** The frame an edit gives the item: as the author wrote it, as the scene displays it, and the width of the scene it is measured against. */
type CandidateFrames = Readonly<{
  rootWidth: number | null
  author: SelectionFrameValue | null
  displayed: SelectionFrameValue | null
}>

/** How the palette's edits reach the player: the snapshot patches a preview applies, the text simulated while it is typed, and the preview itself. */
export class PaletteEdits {
  private readonly ctx: DecorBridgeContext
  private readonly actions: DecorBridgeContext['actions']
  private readonly controller: DecorBridgeContext['controller']
  private readonly coordination: DecorBridgeContext['coordination']
  private readonly machine: DecorBridgeContext['machine']
  private readonly session: DecorBridgeContext['session']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.actions = ctx.actions
    this.controller = ctx.controller
    this.coordination = ctx.coordination
    this.machine = ctx.machine
    this.session = ctx.session
  }

  /** Projects a complete displayed pose while keeping the authored Decor contribution sparse. */
  toSnapshotPatches(
    itemId: string,
    patch: DecorPatch,
    previewFrame: SelectionFrameValue | null | undefined,
  ): CodPlaySnapshotPatch[] | null {
    const progress = this.coordination.transport.getProgress()
    if (progress === null) return null
    const document = this.machine.getSnapshot().context.scene
    const storyId = document === null ? EDITOR_V2_STORY_ID : storyDocIdOfItem(document, itemId)
    const style = previewStyle(
      patch,
      previewFrame === undefined ? this.ctx.projection.displayFrame : previewFrame,
      this.ctx.reader.sceneRootWidthPx(),
      this.ctx.projection.target?.itemId === itemId ? this.ctx.projection.target : null,
    )
    if (Object.keys(style).length === 0) return null
    return [
      { target: { storyId, persoId: itemId }, timeMs: progress.playerTimeMs, state: { style } },
      ...this.storyCanvasPatches(itemId, patch, progress.playerTimeMs, storyId),
    ]
  }

  /**
   * While the frame of a story block is edited at its initial decor, the story is shown where the commit will leave
   * it: the canvas takes the offset that keeps it in place when the frame is resized, instead of sliding with the
   * center of the frame until the document is rebuilt.
   */
  storyCanvasPatches(itemId: string, patch: DecorPatch, timeMs: number, storyId: string): CodPlaySnapshotPatch[] {
    const document = this.machine.getSnapshot().context.scene
    const block = document?.items.find((item) => item.id === itemId)
    const target = this.ctx.projection.target?.itemId === itemId ? this.ctx.projection.target : null
    if (document === null || block === undefined || patch.offset === undefined || target === null || !this.editsInitialDecor(block, target)) return []
    const fit = previewedCanvasFit(document, itemId, patch.offset)
    return fit === null ? [] : [{
      target: { storyId, persoId: storyCanvasId(itemId) },
      timeMs,
      state: { style: { transform: canvasTransform(fit) } },
    }]
  }

  /** True when the edit of this target lands on the initial decor of the block: the one that holds the frame of its story. */
  editsInitialDecor(block: Item, target: Target): boolean {
    if (target.isTemporary) return false
    const keyframe = target.keyframeId === null ? undefined : block.keyframes.find((candidate) => candidate.id === target.keyframeId)
    return keyframe === undefined || keyframe.decorId === block.initialDecorId
  }

  /**
   * A text typed in the palette is presented before it is written, like a style: the snapshot carries styles only, so
   * the player presents the document that the commit will write (`SCENE_SIMULATED`), which the commit, or the abandon
   * of the edit, replaces by the real one.
   */
  simulateText(itemId: string, patch: DecorPatch): void {
    if (patch.text === undefined) return
    const document = this.machine.getSnapshot().context.scene
    const contentId = document?.items.find((candidate) => candidate.id === itemId)?.contentId
    const content = contentId === null || contentId === undefined ? undefined : document?.contents[contentId]
    if (document === null || document === undefined || content === undefined) return
    this.machine.send({ type: 'SCENE_SIMULATED', scene: { ...document, contents: { ...document.contents, [content.id]: { ...content, text: patch.text } } } })
  }

  /** Presents a patch through snapshot and optionally records its temporary candidate. */
  previewPatch(
    itemId: string,
    patch: DecorPatch,
    recordCandidate = false,
    previewFrame?: SelectionFrameValue | null,
  ): boolean {
    this.simulateText(itemId, patch)
    // Snapshot V2 currently carries the live style channel. A temporary edit may nevertheless
    // touch content, classes, custom data, zoneId or a future decor module: its registry entry
    // keeps the complete candidate, so creation of a KF can capture those properties as well.
    const snapshotPatches = this.toSnapshotPatches(itemId, patch, previewFrame)
    if (snapshotPatches === null) return recordCandidate
    const result = this.coordination.snapshot.set(snapshotPatches)
    const accepted = result?.ok === true
    this.session.send({ type: 'PREVIEW_APPLIED', accepted, patches: snapshotPatches })
    return accepted
  }

  /** A palette field changed: previews it, and arms or commits the pending edit of the selected target. */
  onDecorChange(entries: DecorChangeEntry[]): void {
    const { scene, selection } = this.ctx.document()
    if (!scene) return
    const target = this.ctx.target(scene, selection)
    const entry = target === null ? undefined : entries.find((e) => e.itemId === target.itemId)
    if (target === null || entry === undefined) return
    // Selection Frame edits use the pose channel. Keep their sparse registry and live preview,
    // but do not arm the generic Decor-KF flush; `commitSelectionFrameDrop` captures the affine
    // pose synchronously on pointer release. A palette edit already pending before the gesture is
    // left intact so the pose commit can merge its sparse decoration patch.
    const isFramePoseGesture = this.session.getSnapshot().context.gesture !== null

    const currentState = this.session.getSnapshot().context.registry.get(editRegistryKey(target.itemId, this.ctx.authorTimeMs))
    const base = currentState?.base ?? this.ctx.edit.resolveDecorEditBase(scene, target, this.ctx.authorTimeMs)
    const modifications = this.ctx.edit.setDecorEditState(target.itemId, this.ctx.authorTimeMs, base, entry.patch, target.isTemporary)
    if (modifications.size === 0) {
      this.session.send({ type: 'PENDING_DISCARDED', temporary: target.isTemporary })
      this.ctx.edit.clearSnapshotPreview()
      this.session.send({ type: 'DECOR_PREVIEWED', accepted: true })
      return
    }

    // A temporary target is previewed through the runtime snapshot and kept in the open registry;
    // its sparse patch is committed as one new KF at the phase boundary. No interpolated value is
    // copied into the candidate merely because it was visible in the palette.
    const sparsePatch = modificationsToDecorPatch(modifications)
    const frames = this.candidateFrames(scene, target, sparsePatch)
    const previewAccepted = this.previewPatch(target.itemId, sparsePatch, target.isTemporary, frames.displayed)
    this.session.send({ type: 'DECOR_PREVIEWED', accepted: previewAccepted })
    if (isFramePoseGesture) return
    if (previewAccepted) this.showEditedCandidate(target, frames)
    this.armPendingEdit(scene, target, sparsePatch)
  }

  /** The frame the edit gives the item, as the author wrote it and as the scene displays it; both null while the scene has no width. */
  private candidateFrames(scene: EditorScene, target: Target, sparsePatch: DecorPatch): CandidateFrames {
    const { projection } = this.ctx
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    const authorBase = this.session.getSnapshot().context.gesture?.baseAuthorFrame
      ?? (projection.displayFrame !== null && target.isTemporary && targetUsesTangent(scene, target, projection.gestureContext())
        ? authorFrameForGesture(projection.displayFrame, authoredRotationAtGestureStart(scene, target, projection.displayFrame, projection.gestureContext()))
        : projection.authorFrame)
    const authorPatch = rootWidth === null || authorBase === null
      ? null
      : mergePatch({ offset: frameToOffsetPatch(authorBase, rootWidth) }, sparsePatch)
    const logical = authorPatch === null ? null : readLogicalFrame(null, target.itemId, authorPatch)
    const author = rootWidth === null || logical === null ? null : logicalFrameToPx(logical, rootWidth)
    const displayed = author === null
      ? projection.displayFrame
      : displayFrameForAuthorFrame(scene, target, author, projection.gestureContext())
    return { rootWidth, author, displayed }
  }

  /** Shows the frame the accepted preview gave the item, and reprojects the trajectory around it. */
  private showEditedCandidate(target: Target, { rootWidth, author, displayed }: CandidateFrames): void {
    if (rootWidth === null) return
    if (author !== null && displayed !== null) {
      this.ctx.projection.showEditedFrame(
        author,
        rootWidth,
        this.ctx.reader.presentedFrameForItem(target, author, displayed.rotationOrigin) ?? displayed,
      )
    }
    this.ctx.trajectory.sync()
  }

  /**
   * Arms what the host phase boundary commits: one new KF for a temporary target (movement creation
   * is handled by `commitMotionDrop`, which materializes a pose KF on pointer release), the commands
   * of the exact target otherwise.
   */
  private armPendingEdit(scene: EditorScene, target: Target, sparsePatch: DecorPatch): void {
    if (target.isTemporary) {
      this.session.send({ type: 'TEMPORARY_EDIT_PENDING', edit: { itemId: target.itemId, timeMs: this.ctx.authorTimeMs } })
      return
    }
    if (target.writeDecorId === null) return
    // Exact targets also stay sparse until the host phase boundary. Existing target siblings are
    // materialized only by `buildDecorCommands`, so a partial nested offset never erases a value
    // authored earlier on the same Decor.
    const commands = buildDecorCommands(
      scene,
      target,
      materializeZoneFillStyle(resolveDocumentDecorBase(scene, target, this.ctx.authorTimeMs), sparsePatch),
    )
    if (commands.length > 0) this.session.send({ type: 'EXACT_EDIT_PENDING', commands })
  }

    /** The palette ended an interaction: the pending edit is committed now. */
  onInteractionEnd(): void {
    this.ctx.edit.flushNow()
  }

  // The pose tab asks to stop the item moving: the document writes it, by the facade, in one Undo step.
    /** The palette asked to remove the trajectory of the selected item. */
  onRemoveTrajectoryRequest(): void {
    const { scene, selection } = this.ctx.document()
    const itemId = scene === null ? undefined : this.ctx.target(scene, selection)?.itemId
    if (itemId !== undefined) this.actions.removeTrajectory(itemId)
  }

    /** The palette asked to place the selected item in a zone, or to free it. */
  onZonePlacementRequest(useZone: boolean): void {
    const { scene, selection } = this.ctx.document()
    const target = scene === null ? null : this.ctx.target(scene, selection)
    const item = scene?.items.find((candidate) => candidate.id === target?.itemId)
    if (scene === null || target === null || item === undefined) return
    const documentBase = resolveDocumentDecorBase(scene, target, this.ctx.authorTimeMs)
    const currentPatch = this.controller.getPatches().find((entry) => entry.itemId === item.id)?.patch ?? documentBase
    const effective = mergePatch(documentBase, currentPatch)
    const zoneId = effective.zoneId
    const zone = typeof zoneId === 'string' ? scene.zones[zoneId] : undefined
    if (zone === undefined || zone.capsuleId !== item.parentId) return

    if (useZone) {
      if (!hasExplicitPlacementGeometry(effective.offset)) return
      const style = missingZoneFillStyle(documentBase.style, documentBase.custom)
      this.controller.applyPatch({
        offset: clearOffsetPlacementGeometry(effective.offset),
        ...(Object.keys(style).length === 0 ? {} : { style }),
      })
      return
    }

    if (hasExplicitPlacementGeometry(effective.offset)) return
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    if (rootWidth === null) return
    const frame = this.ctx.projection.displayFrame ?? (() => {
      const logicalFrame = this.ctx.reader.readPresentedLogicalFrame(
        item.id,
        rootWidth,
        this.ctx.projection.authorFrame?.rotationOrigin,
      )
      return logicalFrame === null ? null : logicalFrameToPx(logicalFrame, rootWidth)
    })()
    if (frame === null) return
    this.controller.applyPatch({ offset: frameToOffsetPatch(frame, rootWidth) })
  }

  /** Starts listening to the palette; returns what stops it. */
  subscribe(): Array<() => void> {
    const { controller } = this.ctx
    return [
      controller.onDecorChange(this.onDecorChange.bind(this)),
      controller.onInteractionEnd(this.onInteractionEnd.bind(this)),
      controller.onRemoveTrajectoryRequest(this.onRemoveTrajectoryRequest.bind(this)),
      controller.onZonePlacementRequest(this.onZonePlacementRequest.bind(this)),
    ]
  }
}

import { SegmentChain } from '../../../segment-model/segment-chain'
import { isSameAuthorTime } from '../../config/author-time'
import type { EditorScene, Item } from '../../commands/types'
import type { Target } from './decor-target'
import type { SelectionFrameValue, DecorPatch } from '../../../decor-editor/types'
import type { SelectionFrameDelta } from '@codplay/selection-frame/v2'
import type { FrameGesture } from './decor-edit-session-machine'
import { editRegistryKey } from './decor-edit-session-machine'
import { authoredRotationAtGestureStart } from './motion-projection'
import type { ParentTransform } from './parent-transform'
import { itemPlacedByCapsule, resolveDocumentDecorBase } from './decor-patches'
import { applyDecorModifications, modificationsToDecorPatch, modificationsFromDecorPatch } from '../../../decor-editor/modified-properties'
import { zoneOffsetGesturePatch, applyFrameDelta } from './frame-delta'
import { frameRelativeToParent, deltaRelativeToParent } from './parent-transform'
import { editedSceneOf } from '../../controller/edited-scene'
import { materializeZoneFillStyle, buildDecorCommands } from './decor-commands'
import type { DecorWrite } from './decor-commands'
import { resolveKeyframeChannel } from '../../commands/types'
import { createId } from '../../commands/ids'
import { temporaryInsertionTimeMs } from './decor-target'
import { patchToDecorArgs } from '../../../decor-editor/patch-to-decor-args'
import type { DecorBridgeContext } from './bridge-context'
import { editsItems } from '../../controller/authoring-mode'
import { normalizeAngleDegrees } from '../../../motion-editor/geometry'
import { targetUsesTangent, displayFrameForAuthorFrame } from './motion-projection'
import { resolveGestureCandidate, authorFrameForGesture, frameGesturePatch } from './frame-projection'

/** What a zone-offset gesture changed: its own sparse patch, the one a temporary pose commits, and whether a temporary edit was already waiting. */
type ZoneOffsetPatches = Readonly<{ gesture: DecorPatch; temporary: DecorPatch; temporaryEditPending: boolean }>

/** The frame gestures of the Decor bridge: the base a gesture starts from, its preview, and how a released gesture is written to the document. */
export class FrameGestures {
  private readonly ctx: DecorBridgeContext
  private readonly actions: DecorBridgeContext['actions']
  private readonly controller: DecorBridgeContext['controller']
  private readonly machine: DecorBridgeContext['machine']
  private readonly session: DecorBridgeContext['session']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.actions = ctx.actions
    this.controller = ctx.controller
    this.machine = ctx.machine
    this.session = ctx.session
  }

  /** Allows one tangent orientation setting at the first pose time; manual poses remain editable. */
  canRotateSelection(): boolean {
    const { scene, selection } = this.ctx.document()
    const item = scene?.items.find((candidate) => candidate.id === selection.itemIds[0])
    if (item?.rotationMode !== 'tangent') return true
    const first = SegmentChain.poseKeyframes(item)[0]
    return first !== undefined && isSameAuthorTime(this.ctx.authorTimeMs, first.timeMs)
  }

  /** Captures the start of a frame gesture: displayed base, edit registry entry, authored rotation and frame. */
  startGesture(scene: EditorScene | null, target: Target, basePx: SelectionFrameValue, kind: SelectionFrameDelta['kind']): FrameGesture {
    const editState = this.session.getSnapshot().context.registry.get(editRegistryKey(target.itemId, this.ctx.authorTimeMs))
    const baseAuthorRotate = scene === null
      ? this.ctx.projection.authorFrame?.rotate ?? basePx.rotate ?? 0
      : authoredRotationAtGestureStart(scene, target, basePx, this.ctx.projection.gestureContext())
    const started: FrameGesture = {
      basePx,
      kind,
      hasNetDelta: false,
      baseDecorState: editState === undefined ? null : { base: editState.base, modifications: new Map(editState.modifications) },
      baseAuthorRotate,
      baseAuthorFrame: scene === null ? null : this.ctx.projection.gestureAuthorBase(target, basePx, baseAuthorRotate),
    }
    this.session.send({ type: 'GESTURE_START', gesture: started })
    return started
  }

  /** Maps Selection Frame gestures to zone-relative transforms without overriding zone geometry. */
  zoneOffsetPatchForFrameGesture(
    delta: SelectionFrameDelta,
    base: SelectionFrameValue,
    candidate: SelectionFrameValue,
    rootWidth: number,
    scene: EditorScene,
    target: Target,
    parent: ParentTransform | null,
  ): DecorPatch | null {
    const item = scene.items.find((entry) => entry.id === target.itemId)
    if (item === undefined || !itemPlacedByCapsule(scene, item, this.ctx.authorTimeMs, target.keyframeId)) return null
    const baseState = this.session.getSnapshot().context.gesture?.baseDecorState ?? null
    const basePatch = baseState === null
      ? this.ctx.edit.resolveDecorEditBase(scene, target, this.ctx.authorTimeMs)
      : applyDecorModifications(baseState.base, baseState.modifications)
    if (parent === null) return zoneOffsetGesturePatch(delta, base, candidate, rootWidth, basePatch)
    // Zone offsets are authored in the capsule's coordinates.
    const parentBase = frameRelativeToParent(base, parent)
    const parentDelta = deltaRelativeToParent(delta, parent, parentBase)
    return zoneOffsetGesturePatch(parentDelta, parentBase, applyFrameDelta(parentBase, parentDelta), rootWidth, basePatch)
  }

  /** Restores the decor edit state captured before Selection Frame preview mutations. */
  restoreFrameGestureDecorEdit(): DecorPatch {
    const target = this.ctx.projection.target
    if (target === null) return {}
    const editKey = editRegistryKey(target.itemId, this.ctx.authorTimeMs)
    const baseState = this.session.getSnapshot().context.gesture?.baseDecorState ?? null
    this.session.send({ type: 'REGISTRY_SET', key: editKey, state: baseState })
    this.controller.setModifiedProperties(target.itemId, baseState === null ? [] : [...baseState.modifications.keys()])
    return baseState === null ? {} : modificationsToDecorPatch(baseState.modifications)
  }

  /** Cancels a zone-mode preview and restores staged author edits only before the phase flush consumes them. */
  cancelZoneMovePreview(sourceFrame: SelectionFrameValue, restoreAuthorEdits = true): void {
    if (restoreAuthorEdits) this.restoreFrameGestureDecorEdit()
    this.session.send({ type: 'COMMIT_CANDIDATE', candidate: sourceFrame })
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    if (rootWidth === null) this.ctx.projection.showDisplayFrame(sourceFrame)
    else this.ctx.projection.showEditedFrame(sourceFrame, rootWidth, sourceFrame)
    this.ctx.edit.flushNow()
    this.ctx.edit.abortPhase()
  }

  /** Commits the sparse transform produced by the optional zone-offset Selection Frame. */
  commitZoneOffsetGesture(): void {
    const { scene: beforeScene, selection: beforeSelection } = this.ctx.document()
    const beforeTarget = beforeScene === null ? null : this.ctx.target(beforeScene, beforeSelection)
    if (beforeScene === null || beforeTarget === null) return
    const patches = this.zoneOffsetPatches(beforeScene, beforeTarget)
    if (patches.temporaryEditPending) this.session.send({ type: 'TEMPORARY_DISCARDED' })
    this.ctx.edit.flushNow()

    const { scene, selection } = this.ctx.document()
    const target = scene === null ? null : this.ctx.target(scene, selection)
    const item = scene?.items.find((candidate) => candidate.id === target?.itemId)
    if (scene === null || target === null || item === undefined) return
    const commitPatch = target.isTemporary ? patches.temporary : patches.gesture
    if (Object.keys(commitPatch.offset ?? {}).length === 0) return
    const write = this.zoneOffsetWrite(scene, item, target, commitPatch)
    if (write === null || write.commands.length === 0) return
    this.ctx.edit.clearDecorEditState(target.itemId, this.ctx.authorTimeMs)
    this.ctx.edit.retainSnapshotPreviewUntilPresentation()
    this.actions.commitDecorEdit(write.commands)
    if (write.createdKeyframeId !== null) this.ctx.projection.selectKeyframeAt(item.id, write.createdKeyframeId, write.timeMs)
    this.ctx.trajectory.sync()
  }

  /**
   * What a zone-offset gesture changed: the sparse patch of the gesture itself, the one a temporary
   * pose commits (the edit already waiting there, when there is one), and whether such an edit waits.
   */
  private zoneOffsetPatches(scene: EditorScene, target: Target): ZoneOffsetPatches {
    const context = this.session.getSnapshot().context
    const currentState = context.registry.get(editRegistryKey(target.itemId, this.ctx.authorTimeMs))
    const gestureBaseState = context.gesture?.baseDecorState ?? null
    const basePatch = gestureBaseState === null
      ? currentState?.base ?? this.ctx.edit.resolveDecorEditBase(scene, target, this.ctx.authorTimeMs)
      : applyDecorModifications(gestureBaseState.base, gestureBaseState.modifications)
    const currentPatch = currentState === undefined
      ? basePatch
      : applyDecorModifications(currentState.base, currentState.modifications)
    const gesture = modificationsToDecorPatch(modificationsFromDecorPatch(basePatch, currentPatch))
    const temporaryEditPending = target.isTemporary && this.ctx.edit.temporaryEditPendingAt(target.itemId)
    return {
      gesture,
      temporary: temporaryEditPending && currentState !== undefined ? modificationsToDecorPatch(currentState.modifications) : gesture,
      temporaryEditPending,
    }
  }

  /** The commands that write the patch at the target: on its keyframe, on a keyframe created where a temporary pose stood, or on its decor; null when there is nowhere to write it. */
  private zoneOffsetWrite(scene: EditorScene, item: Item, target: Target, patch: DecorPatch): DecorWrite | null {
    const { authorTimeMs } = this.ctx
    if (target.keyframeId !== null) {
      const keyframe = item.keyframes.find((candidate) => candidate.id === target.keyframeId)
      if (keyframe === undefined) return null
      const keyframePatch = materializeZoneFillStyle(resolveDocumentDecorBase(scene, target, authorTimeMs), patch)
      // A decoration keyframe given a pose joins the pose chain: it cuts the segment it lies in.
      const commands = resolveKeyframeChannel(keyframe) === 'decor'
        ? this.ctx.edit.keyframeInsertion(scene, item, target, { kind: 'promoted', keyframeId: keyframe.id, forkDecorId: createId('decor') }, keyframePatch)
        : buildDecorCommands(scene, target, keyframePatch)
      return { commands, createdKeyframeId: null, timeMs: authorTimeMs }
    }
    if (!target.isTemporary) {
      const commands = buildDecorCommands(scene, target, materializeZoneFillStyle(resolveDocumentDecorBase(scene, target, authorTimeMs), patch))
      return { commands, createdKeyframeId: null, timeMs: authorTimeMs }
    }
    const timeMs = temporaryInsertionTimeMs(scene, item, target, authorTimeMs)
    if (timeMs === null || patchToDecorArgs(patch) === null) return null
    const createdKeyframeId = createId('kf')
    const commands = this.ctx.edit.keyframeInsertion(scene, item, target, {
      kind: 'new',
      keyframeId: createdKeyframeId,
      decorId: createId('decor'),
      timeMs,
      ...(target.bound === undefined ? {} : { bound: target.bound }),
    }, patch)
    return { commands, createdKeyframeId, timeMs }
  }

  /** Converts a frame delta to a controller patch and returns the accepted pixel candidate. */
  previewFrame(delta: SelectionFrameDelta): SelectionFrameValue | null {
    const context = this.machine.getSnapshot().context
    if (context.authoringMode === 'zone') return null
    if ((delta.kind === 'rotate' || delta.kind === 'pivot') && !this.canRotateSelection()) return this.ctx.projection.displayFrame
    const target = this.ctx.projection.target
    const base = this.session.getSnapshot().context.gesture?.basePx ?? this.ctx.projection.displayFrame
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    if (target === null || base === null || rootWidth === null) return null
    const scene = editedSceneOf(context)
    const item = scene?.items.find((candidate) => candidate.id === target.itemId)
    const zoneOffsetGesture = editsItems(context.authoringMode)
      && context.editGesture === 'offset'
      && scene !== null
      && item !== undefined
      && itemPlacedByCapsule(scene, item, this.ctx.authorTimeMs, target.keyframeId)
    if (this.session.getSnapshot().matches({ gesture: 'cancelled' })) return this.session.getSnapshot().context.gesture?.basePx ?? this.ctx.projection.displayFrame
    const currentGesture = this.session.getSnapshot().context.gesture ?? this.startGesture(scene, target, base, delta.kind)
    const displayedBase = currentGesture.basePx
    const hasNetDelta = delta.kind === 'rotate'
      ? delta.dr !== 0
        && normalizeAngleDegrees(Math.round((displayedBase.rotate ?? 0) + delta.dr))
          !== normalizeAngleDegrees(displayedBase.rotate ?? 0)
      : delta.kind === 'pivot'
        ? delta.fx !== (displayedBase.rotationOrigin?.fx ?? 0.5)
          || delta.fy !== (displayedBase.rotationOrigin?.fy ?? 0.5)
        : delta.dx !== 0 || delta.dy !== 0
    this.session.send({ type: 'GESTURE_DELTA', hasNetDelta })
    const authoredBaseRotate = this.session.getSnapshot().context.gesture?.baseAuthorRotate ?? this.ctx.projection.authorFrame?.rotate ?? displayedBase.rotate ?? 0
    const tangentMotion = !zoneOffsetGesture && scene !== null && targetUsesTangent(scene, target, this.ctx.projection.gestureContext())
    const represented = this.ctx.reader.runtimeEntry(target.itemId)
    const parent = this.ctx.reader.parentTransform(target.itemId)
    const {
      authorFrame: candidateAuthorFrame,
      displayFrame: displayCandidate,
      patchBaseFrame,
    } = resolveGestureCandidate({
      delta,
      displayedBase,
      authoredBase: this.session.getSnapshot().context.gesture?.baseAuthorFrame
        ?? (tangentMotion ? authorFrameForGesture(displayedBase, authoredBaseRotate) : displayedBase),
      authoredBaseRotate,
      tangentMotion,
      sourceRepresentation: represented?.representation === 'source',
      zoneOffsetGesture,
      parent,
      displayForAuthor: (frame) => scene === null ? frame : displayFrameForAuthorFrame(scene, target, frame, this.ctx.projection.gestureContext()),
    })
    this.session.send({ type: 'DECOR_PREVIEW_REQUESTED' })
    const framePatch = zoneOffsetGesture && scene !== null
      ? this.zoneOffsetPatchForFrameGesture(delta, displayedBase, candidateAuthorFrame, rootWidth, scene, target, parent)
      : frameGesturePatch(patchBaseFrame, candidateAuthorFrame, rootWidth, delta.kind)
    if (framePatch === null) return base
    this.controller.applyPatch(framePatch)
    if (!this.session.getSnapshot().context.lastPreviewAccepted) return base
    this.ctx.projection.showEditedFrame(candidateAuthorFrame, rootWidth, displayCandidate)
    this.ctx.trajectory.sync()
    return this.ctx.projection.displayFrame
  }

  /** Commits every Selection Frame affine gesture through the pose-KF path immediately. */
  commitSelectionFrameDrop(targetFrame: SelectionFrameValue): void {
    if (this.machine.getSnapshot().context.authoringMode === 'zone') {
      if (this.session.getSnapshot().context.gesture !== null) this.ctx.edit.abortPhase()
      this.session.send({ type: 'GESTURE_END' })
      this.session.send({ type: 'COMMIT_CANDIDATE', candidate: null })
      this.controller.notifyInteractionEnd()
      return
    }
    if (this.session.getSnapshot().matches({ gesture: 'cancelled' })) {
      this.session.send({ type: 'GESTURE_END' })
      this.session.send({ type: 'COMMIT_CANDIDATE', candidate: null })
      this.controller.notifyInteractionEnd()
      return
    }
    if (this.session.getSnapshot().context.gesture?.hasNetDelta !== true) {
      this.ctx.edit.flushNow()
      this.session.send({ type: 'COMMIT_CANDIDATE', candidate: null })
      this.session.send({ type: 'GESTURE_END' })
      this.controller.notifyInteractionEnd()
      return
    }
    const sourceFrame = this.session.getSnapshot().context.gesture?.basePx ?? this.ctx.projection.displayFrame
    this.session.send({ type: 'COMMIT_CANDIDATE', candidate: targetFrame })
    try {
      if (sourceFrame !== null) {
        const { scene, selection } = this.ctx.document()
        const item = scene?.items.find((candidate) => candidate.id === selection.itemIds[0])
        const context = this.machine.getSnapshot().context
        const selectedZoneItem = scene !== null
          && item !== undefined
          && itemPlacedByCapsule(scene, item, this.ctx.authorTimeMs, selection.keyframeId)
        const zoneOffset = editsItems(context.authoringMode)
          && context.editGesture === 'offset'
          && selectedZoneItem
        const zoneMove = this.session.getSnapshot().context.gesture?.kind === 'move'
          && editsItems(context.authoringMode)
          && context.editGesture !== 'offset'
          && selectedZoneItem
        if (zoneOffset) {
          this.commitZoneOffsetGesture()
        } else if (zoneMove) {
          const placement = this.ctx.placementCommits.placementAtFrameCenter(targetFrame)
          if (placement === null) this.cancelZoneMovePreview(sourceFrame)
          else this.ctx.placementCommits.commitPlacementAssignment(placement, sourceFrame)
        } else {
          this.ctx.motion.commitMotionDrop({ sourceFrame, targetFrame })
        }
      }
    } finally {
      if (!this.session.getSnapshot().matches({ presentation: 'awaitingPresentation' })) this.session.send({ type: 'COMMIT_CANDIDATE', candidate: null })
      this.session.send({ type: 'GESTURE_END' })
    }
    this.controller.notifyInteractionEnd()
  }

  /** Starts listening to the gesture session: the controller enters and leaves its `editing` phase with it. Returns what stops it. */
  subscribe(): Array<() => void> {
    const { session, actions, projection } = this.ctx
    const started = session.on('gestureStarted', ({ gesture }) => actions.beginAuthorGesture(projection.gestureHold(gesture)))
    const ended = session.on('gestureEnded', () => actions.endAuthorGesture())
    return [() => started.unsubscribe(), () => ended.unsubscribe()]
  }
}

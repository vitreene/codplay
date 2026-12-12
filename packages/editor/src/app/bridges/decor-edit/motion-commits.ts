import { buildMotionPathCommands, targetUsesTangent, authoredRotationAtGestureStart, resolveMotionOverlaySegments, resolveWaypointSplit } from './motion-projection'
import type { SelectionFrameValue, DecorPatch } from '../../../decor-editor/types'
import type { MotionOverlaySegment } from '../../../motion-editor/overlay'
import type { EditorScene, Item } from '../../commands/types'
import { authorFrameForGesture, frameToOffsetPatch, frameGesturePatch } from './frame-projection'
import { SegmentChain } from '../../../segment-model/segment-chain'
import { resolveTemporaryOffset, resolveDocumentDecorBase } from './decor-patches'
import { resolveCutTangentJoin } from '../../../builder-v2/item-rotation/tangent-reference'
import { readLogicalNumber, snapshotItemStyle } from '../presentation-reading'
import type { CutCapture } from '../../../segment-model/segment-values'
import { editRegistryKey } from './decor-edit-session-machine'
import type { FrameGesture } from './decor-edit-session-machine'
import { modificationsToDecorPatch } from '../../../decor-editor/modified-properties'
import { patchToContentArgs, buildDecorCommands, materializeZoneFillStyle } from './decor-commands'
import type { Command } from '../../controller/types'
import { createId } from '../../commands/ids'
import { mergePatch } from '../../../decor-editor/merge'
import { temporaryInsertionTimeMs } from './decor-target'
import type { Target } from './decor-target'
import type { DecorBridgeContext } from './bridge-context'

/** What a drop works on once the pending phase is flushed: the item, its target and the root width. */
type DropSource = Readonly<{ scene: EditorScene; item: Item; target: Target; rootWidth: number }>

/** The frames a drop moves between, in the document's coordinates, and the kind of gesture that made them. */
type DropFrames = Readonly<{
  source: SelectionFrameValue
  requestedTarget: SelectionFrameValue
  gestureKind: FrameGesture['kind'] | undefined
}>

/** What a drop writes besides the position: whether the keyframe becomes a waypoint, the cut it captures, the gesture's patches. */
type DropCut = Readonly<{
  becomesWaypoint: boolean
  captured: CutCapture
  gestureOffsetPatch: DecorPatch
  touchedPatch: DecorPatch
}>

/** How the Decor bridge writes the trajectory: a segment's path and orientation, and the drop of a frame that cuts or moves it. */
export class MotionCommits {
  private readonly ctx: DecorBridgeContext
  private readonly actions: DecorBridgeContext['actions']
  private readonly session: DecorBridgeContext['session']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.actions = ctx.actions
    this.session = ctx.session
  }

  /** Commits one path control-point edit without touching the source pose or sequence-editor. */
  commitMotionPath(change: { control: { x: number; y: number }; path?: string }): void {
    const motion = this.ctx.projection.activeMotion
    if (motion === null) return
    const scene = this.ctx.document().scene
    if (scene === null) return
    const commands = buildMotionPathCommands(scene, motion.itemId, motion.targetKeyframeId, change.path)
    if (commands.length === 0) return
    this.ctx.projection.setActiveMotion({ ...motion, path: change.path })
    this.actions.commitDecorEdit(commands)
    this.ctx.trajectory.sync()
  }

  /** Changes the orientation policy for the entire selected item in one document transaction. */
  commitMotionPathOrientation(orientToPath: boolean): void {
    const { scene, selection } = this.ctx.document()
    const target = scene === null ? null : this.ctx.target(scene, selection)
    if (target === null) return
    this.actions.setItemRotationMode({ itemId: target.itemId, mode: orientToPath ? 'tangent' : 'manual' })
    this.ctx.projection.setActiveMotion(null)
    this.ctx.trajectory.sync()
  }

  /** Commits one pose gesture to the real KF at the playhead, or creates one between real KFs. */
  commitMotionDrop(drop: { sourceFrame: SelectionFrameValue; targetFrame: SelectionFrameValue }): MotionOverlaySegment | null {
    const frames = this.resolveDropFrames(drop)
    this.settlePendingPhase()
    const source = this.resolveDropSource()
    if (source === null) return null
    const cut = this.resolveCut(source, frames)
    return source.target.isTemporary ? this.commitNewKeyframe(source, cut) : this.commitOnKeyframe(source, cut)
  }

  /** The frames the drop moves between, in the document's coordinates. */
  private resolveDropFrames(drop: { sourceFrame: SelectionFrameValue; targetFrame: SelectionFrameValue }): DropFrames {
    const { projection } = this.ctx
    const { scene, selection } = this.ctx.document()
    const target = scene === null ? null : this.ctx.target(scene, selection)
    const gesture = this.session.getSnapshot().context.gesture
    const gestureKind = gesture?.kind
    if (scene !== null && target !== null && targetUsesTangent(scene, target, projection.gestureContext())) {
      // A tangent item is dropped between the frames it displays: they are converted to the authored ones.
      const authorRotate = gesture?.baseAuthorRotate
        ?? authoredRotationAtGestureStart(scene, target, drop.sourceFrame, projection.gestureContext())
      return {
        source: gesture?.kind === 'rotate' && gesture.baseAuthorFrame !== null
          ? gesture.baseAuthorFrame
          : authorFrameForGesture(drop.sourceFrame, authorRotate),
        requestedTarget: gesture !== null && projection.authorFrame !== null
          ? projection.authorFrame
          : authorFrameForGesture(drop.targetFrame, authorRotate),
        gestureKind,
      }
    }
    if (gesture !== null && target !== null && projection.editsAuthoredGeometry(target.itemId)) {
      return {
        source: gesture.baseAuthorFrame ?? drop.sourceFrame,
        requestedTarget: projection.authorFrame ?? drop.targetFrame,
        gestureKind,
      }
    }
    return { source: drop.sourceFrame, requestedTarget: drop.targetFrame, gestureKind }
  }

  /**
   * A previous palette/CS phase may still be waiting for its host-level flush. Finish it before
   * resolving the drop so this gesture cannot be overwritten by an older pending command. The
   * current temporary pose gesture itself is committed from the same sparse registry: the generic
   * phase flush must not create an intermediate Decor KF before that transaction.
   */
  private settlePendingPhase(): void {
    if (this.ctx.edit.temporaryEditPendingAt(this.ctx.projection.target?.itemId)) this.session.send({ type: 'TEMPORARY_DISCARDED' })
    this.ctx.edit.flushNow()
  }

  /** The item the drop applies to, with its target and the root width; null when the drop has no single item to move. */
  private resolveDropSource(): DropSource | null {
    const { scene, selection } = this.ctx.document()
    if (scene === null || selection.itemIds.length !== 1) return null
    const target = this.ctx.target(scene, selection)
    const item = target === null ? undefined : scene.items.find((candidate) => candidate.id === target.itemId)
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    return target === null || item === undefined || rootWidth === null ? null : { scene, item, target, rootWidth }
  }

  /** What the drop writes besides the position: the cut it captures, and the patches of the gesture. */
  private resolveCut(source: DropSource, frames: DropFrames): DropCut {
    const { scene, item, target, rootWidth } = source
    const selectedKeyframe = item.keyframes.find((keyframe) => keyframe.id === target.keyframeId)
    // A keyframe that does not define the position yet (decoration-only, or a pose of another
    // property) becomes a waypoint: moving it cuts the trajectory, like a newly-created one.
    const becomesWaypoint = selectedKeyframe !== undefined
      && !SegmentChain.positions(scene, item).keyframes.includes(selectedKeyframe)
    const insertsPose = target.isTemporary || becomesWaypoint
    const originalSegment = insertsPose
      // The split is written in authored coordinates, relative to the parent.
      ? resolveMotionOverlaySegments(scene, item, target.keyframeId, rootWidth, null, this.ctx.authorTimeMs, { ...this.ctx.projection.motionView(), parent: null })
        .segments.find((segment) => segment.active === true)
      : undefined
    const { targetDocumentFrame, path } = resolveWaypointSplit(originalSegment, frames.requestedTarget)
    // Movement-surface frames are the item's border box, its authored geometry: persisted as they are.
    const targetOffset = frameToOffsetPatch(targetDocumentFrame, rootWidth)
    // What the gesture touched besides the position, which a cut takes on the path: measured before the
    // frame is set on the path, which only places it.
    const { translate: _translate, ...touchedOffset } = frameGesturePatch(frames.source, frames.requestedTarget, rootWidth, frames.gestureKind).offset ?? {}
    return {
      becomesWaypoint,
      captured: this.captureCut(source, insertsPose, targetOffset, path),
      gestureOffsetPatch: frameGesturePatch(frames.source, targetDocumentFrame, rootWidth, frames.gestureKind),
      touchedPatch: Object.keys(touchedOffset).length === 0 ? {} : { offset: touchedOffset },
    }
  }

  /**
   * What a waypoint cuts (`SegmentOperations.cut`): the frame it presents, its logical scale included
   * (an authored tween too), and the cut of the path. The displayed matrix can include parent and
   * presentation transforms.
   */
  private captureCut(
    { scene, item, target }: DropSource,
    insertsPose: boolean,
    targetOffset: ReturnType<typeof frameToOffsetPatch>,
    path: ReturnType<typeof resolveWaypointSplit>['path'],
  ): CutCapture {
    const { authorTimeMs, edit } = this.ctx
    const authoredScale = insertsPose
      ? resolveTemporaryOffset(edit.presentedSnapshotAt(authorTimeMs), item.id, resolveDocumentDecorBase(scene, target, authorTimeMs)).offset?.scale
      : undefined
    // A tangent item keeps the angle it presents: the cut keeps what remains of the segment's join.
    const cutSource = insertsPose ? SegmentChain.positions(scene, item).around(authorTimeMs)?.source : undefined
    const cutTranslate = targetOffset.translate
    const tangentJoin = cutSource === undefined || typeof cutTranslate?.x !== 'number' || typeof cutTranslate.y !== 'number'
      ? undefined
      : resolveCutTangentJoin(scene, item, cutSource, { x: cutTranslate.x, y: cutTranslate.y }, path?.before,
        readLogicalNumber(snapshotItemStyle(edit.presentedSnapshotAt(authorTimeMs), item.id).rotate))
    return {
      pose: { ...targetOffset, scale: authoredScale ?? { x: 1, y: 1 } },
      ...(path === undefined ? {} : { path }),
      ...(tangentJoin === undefined ? {} : { tangentJoin }),
    }
  }

  /**
   * The drop edits a real keyframe at its own time; so is the initial state (no KF selected: before the
   * intro, or an item without KF), which is the intro's own state. `setItemDecor` owns the copy-on-write,
   * so a shared decor cannot move a neighbouring KF by accident.
   */
  private commitOnKeyframe(source: DropSource, cut: DropCut): MotionOverlaySegment | null {
    const { scene, item, target, rootWidth } = source
    if (target.keyframeId !== null && !item.keyframes.some((keyframe) => keyframe.id === target.keyframeId)) return null
    const edits = this.pendingEdits(target)
    // A keyframe becoming a waypoint cuts the trajectory like a newly-created middle KF. A keyframe
    // already on it keeps the sparse movement patch: its position endpoint already exists.
    const contentArgs = patchToContentArgs(edits, item.contentId === null ? undefined : scene.contents[item.contentId], target.itemType)
    const commands: Command[] = cut.becomesWaypoint
      ? [
        {
          name: 'insertKeyframe',
          args: {
            itemId: item.id,
            keyframe: { kind: 'promoted', keyframeId: target.keyframeId!, forkDecorId: createId('decor') },
            captured: cut.captured,
            edits: mergePatch(cut.touchedPatch, edits),
          },
        },
        ...(contentArgs === null ? [] : [{ name: 'assignContent' as const, args: { itemId: item.id, content: contentArgs } }]),
      ]
      : buildDecorCommands(
        scene,
        target,
        materializeZoneFillStyle(resolveDocumentDecorBase(scene, target, this.ctx.authorTimeMs), mergePatch(cut.gestureOffsetPatch, edits)),
      )
    if (commands.length === 0) return null
    const committedItem = this.commitCommands(commands, source)
    if (committedItem === null) return null
    // The initial state has no segment of its own: the overlay is simply reprojected.
    const activeSegment = target.keyframeId === null
      ? null
      : this.ctx.projection.activateCommittedMotion(committedItem, target.keyframeId, rootWidth)
    this.ctx.trajectory.sync()
    return activeSegment
  }

  /** The drop creates a keyframe where a temporary pose stood, strictly between two real KFs. */
  private commitNewKeyframe(source: DropSource, cut: DropCut): MotionOverlaySegment | null {
    const { scene, item, target, rootWidth } = source
    // Its document time is the current author playhead; the provisional 500 ms value belongs to a future
    // transition-window resolver and must never shift this keyframe's time.
    const timeMs = temporaryInsertionTimeMs(scene, item, target, this.ctx.authorTimeMs)
    if (timeMs === null) return null
    const keyframeId = createId('kf')
    const commands: Command[] = [{
      name: 'insertKeyframe',
      args: {
        itemId: item.id,
        keyframe: {
          kind: 'new',
          keyframeId,
          decorId: createId('decor'),
          timeMs,
          ...(target.bound === undefined ? {} : { bound: target.bound }),
        },
        captured: cut.captured,
        // The keyframe defines what the gesture touched and the edits waiting there.
        edits: mergePatch(cut.touchedPatch, this.pendingEdits(target)),
      },
    }]
    const committedItem = this.commitCommands(commands, source)
    if (committedItem === null) return null
    const activeSegment = this.ctx.projection.activateCommittedMotion(committedItem, keyframeId, rootWidth)
    this.ctx.projection.selectKeyframeAt(item.id, keyframeId, timeMs)
    this.ctx.trajectory.sync()
    return activeSegment
  }

  /** The edits waiting at the target's time in the sparse registry, as a patch. */
  private pendingEdits(target: Target): DecorPatch {
    const state = this.session.getSnapshot().context.registry.get(editRegistryKey(target.itemId, this.ctx.authorTimeMs))
    return state === undefined ? {} : modificationsToDecorPatch(state.modifications)
  }

  /** Writes the commands, lets go of the edits they carry, and returns the item as the document now holds it. */
  private commitCommands(commands: Command[], { item, target }: DropSource): Item | null {
    this.ctx.edit.clearDecorEditState(target.itemId, this.ctx.authorTimeMs)
    this.ctx.edit.retainSnapshotPreviewUntilPresentation()
    this.actions.commitDecorEdit(commands)
    return this.ctx.document().scene?.items.find((candidate) => candidate.id === item.id) ?? null
  }
}

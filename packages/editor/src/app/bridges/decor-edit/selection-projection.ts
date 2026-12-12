import type { SelectionFrameValue } from '../../../decor-editor/types'
import type { ActiveMotion } from './motion-projection'
import type { Target } from './decor-target'
import type { DecorBridgeContext } from './bridge-context'
import type { FrameGesture } from './decor-edit-session-machine'
import type { ItemHold } from '../../../builder-v2/types'
import { frameRelativeToParent } from './parent-transform'
import { frameToOffsetPatch, authorFrameForGesture } from './frame-projection'
import type { OffsetData, Item } from '../../commands/types'
import type { GestureMotionContext, MotionProjectionView } from './motion-projection'
import type { MotionOverlaySegment, MotionOverlayRole } from '../../../motion-editor/overlay'
import { resolveMotionOverlaySegments, activeMotionFromSegment } from './motion-projection'
import { pxToCqw } from '../../../decor-editor/units'
import { Store } from '../../store/store'

/** What the Decor bridge knows of the selected item between two syncs. */
type ProjectionState = Readonly<{
  /** The decor the selection writes to, or null without a selected item. */
  target: Target | null
  /** Logical author frame kept for snapshot and document writes. */
  authorFrame: SelectionFrameValue | null
  /** The frame shown on the scene: the author frame, or what a gesture or the player presents. */
  displayFrame: SelectionFrameValue | null
  /** The frame as the document states it, in cqw, before any projection to pixels. */
  logicalFrame: SelectionFrameValue | null
  /** Segment of the selected item that the Selection Frame and the overlay currently edit. */
  activeMotion: ActiveMotion | null
}>

const NOTHING_SELECTED: ProjectionState = { target: null, authorFrame: null, displayFrame: null, logicalFrame: null, activeMotion: null }

/**
 * The projection of the selected item the Decor bridge keeps between two syncs: its decor target, the
 * frame in three forms and the trajectory segment being edited. Every sync rebuilds it from the
 * document, the selection and the presentation; the gestures update the frames while they run. It is
 * written only through the methods below, each one a single change the followers are told once.
 */
export class SelectionProjection {
  private readonly ctx: DecorBridgeContext
  private readonly actions: DecorBridgeContext['actions']
  private readonly coordination: DecorBridgeContext['coordination']
  private readonly motionGeometry: DecorBridgeContext['motionGeometry']
  private readonly session: DecorBridgeContext['session']
  private readonly store = new Store<ProjectionState>(NOTHING_SELECTED)

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.actions = ctx.actions
    this.coordination = ctx.coordination
    this.motionGeometry = ctx.motionGeometry
    this.session = ctx.session
  }

  get target(): Target | null { return this.store.getState().target }
  get authorFrame(): SelectionFrameValue | null { return this.store.getState().authorFrame }
  get displayFrame(): SelectionFrameValue | null { return this.store.getState().displayFrame }
  get logicalFrame(): SelectionFrameValue | null { return this.store.getState().logicalFrame }
  get activeMotion(): ActiveMotion | null { return this.store.getState().activeMotion }

  /** Follows a selected item: its decor target and its frame in the three forms. */
  follow(target: Target, frames: Pick<ProjectionState, 'logicalFrame' | 'authorFrame' | 'displayFrame'>): void {
    this.store.setState({ target, ...frames })
  }

  /** Shows a frame on the scene, the author frame staying as it is. */
  showDisplayFrame(displayFrame: SelectionFrameValue | null): void {
    this.store.setState({ displayFrame })
  }

  /** Takes an author frame, the logical frame and the frame displayed staying as they are. */
  showAuthorFrame(authorFrame: SelectionFrameValue | null): void {
    this.store.setState({ authorFrame })
  }

  /** Keeps pixel and responsive projections of the same authored frame together, and shows `displayFrame`. */
  showEditedFrame(authorFrame: SelectionFrameValue, rootWidthPx: number, displayFrame: SelectionFrameValue): void {
    this.store.setState({
      authorFrame,
      logicalFrame: {
        ...authorFrame,
        x: pxToCqw(authorFrame.x, rootWidthPx),
        y: pxToCqw(authorFrame.y, rootWidthPx),
        width: pxToCqw(authorFrame.width, rootWidthPx),
        height: pxToCqw(authorFrame.height, rootWidthPx),
      },
      displayFrame,
    })
  }

  /** Edits another segment of the trajectory, or none. */
  setActiveMotion(activeMotion: ActiveMotion | null): void {
    this.store.setState({ activeMotion })
  }

  /** Forgets the target and the three forms of the frame (no selected item, or the host went away). */
  clear(): void {
    this.store.setState({ target: null, authorFrame: null, displayFrame: null, logicalFrame: null })
  }

  /**
   * The item a `move` places at the presented time, to be shown still at its displayed pose while the
   * gesture lasts (P1): reading is neutralized for it, so its preview — logical state — is what it
   * shows. Null when its own node already shows its state (`source`), for a capsule, or without frame.
   */
  gestureHold(started: FrameGesture | null): ItemHold | null {
    const target = this.target
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    if (started === null || target === null || target.itemType === 'capsule' || rootWidth === null) return null
    const presented = this.ctx.reader.runtimeEntry(target.itemId)
    if (presented === undefined || presented.representation === 'source') return null
    const parent = this.ctx.reader.parentTransform(target.itemId)
    const frame = parent === null ? started.basePx : frameRelativeToParent(started.basePx, parent)
    return { itemId: target.itemId, offset: frameToOffsetPatch(frame, rootWidth) as OffsetData }
  }

  /** Gesture state read by the tangent and authored-rotation projections, at the time of the call. */
  gestureContext(): GestureMotionContext {
    return {
      activeMotion: this.activeMotion,
      authorTimeMs: this.ctx.authorTimeMs,
      gestureActive: this.session.getSnapshot().context.gesture !== null,
      projectedSegments: this.motionGeometry.get().segments,
      authorFrame: this.authorFrame,
    }
  }

  /** True when a gesture edits the authored geometry: a contained item, or one in its own node. */
  editsAuthoredGeometry(itemId: string): boolean {
    return this.ctx.reader.parentTransform(itemId) !== null || this.ctx.reader.runtimeEntry(itemId)?.representation === 'source'
  }

  /** Gesture state read by the motion overlay projection, at the time of the call. */
  motionView(): MotionProjectionView {
    return {
      parent: this.target === null ? null : this.ctx.reader.parentTransform(this.target.itemId),
      authorTimeMs: this.ctx.authorTimeMs,
      frameTarget: this.target,
      displayFrame: this.displayFrame,
      authorFrame: this.authorFrame,
      commitCandidate: this.session.getSnapshot().context.commitCandidate,
      frameOwnsEndpoint: this.session.getSnapshot().context.gesture !== null || this.session.getSnapshot().matches({ presentation: 'awaitingPresentation' }),
      gestureActive: this.session.getSnapshot().context.gesture !== null,
    }
  }

  /** Rebuilds the active motion projection from the committed document and selected keyframe. */
  activateCommittedMotion(item: Item, selectedKeyframeId: string, rootWidthPx: number): MotionOverlaySegment | null {
    const projectedSegments = resolveMotionOverlaySegments(
      this.ctx.document().scene!,
      item,
      selectedKeyframeId,
      rootWidthPx,
      null,
      this.ctx.authorTimeMs,
      this.motionView(),
    )
    const activeSegment = projectedSegments.segments.find((candidate) => candidate.active === true) ?? null
    this.setActiveMotion(activeSegment === null ? null : activeMotionFromSegment(this.ctx.document().scene!, item, activeSegment))
    return activeSegment
  }

  /** Authored frame a gesture is measured from. */
  gestureAuthorBase(target: Target, basePx: SelectionFrameValue, authoredRotate: number): SelectionFrameValue | null {
    const authorFrame = this.authorFrame
    if (authorFrame === null) return null
    // An item the player moves inside its parent is edited from the pose it shows, in the parent's
    // coordinates: on a curve, that pose differs from the interpolated authored position.
    const parent = this.ctx.reader.parentTransform(target.itemId)
    if (parent !== null && this.ctx.reader.runtimeEntry(target.itemId)?.representation !== 'source') {
      return frameRelativeToParent(basePx, parent)
    }
    // An item in its own node, or contained in another one, keeps its authored coordinates.
    if (target.isTemporary && !this.editsAuthoredGeometry(target.itemId)) {
      return authorFrameForGesture(basePx, authoredRotate)
    }
    return { ...authorFrame, rotationOrigin: authorFrame.rotationOrigin === undefined ? undefined : { ...authorFrame.rotationOrigin } }
  }

  /** Selects one keyframe of an item and brings the author playhead to it. */
  selectKeyframeAt(itemId: string, keyframeId: string, timeMs: number): void {
    this.actions.selectItem([itemId], keyframeId)
    this.coordination.requestAuthorSeek(timeMs)
  }

  /** Selects one real keyframe and routes its author time through the sequence-editor owner. */
  activateMotionKeyframe(itemId: string, keyframeId: string, role?: MotionOverlayRole): void {
    const scene = this.ctx.document().scene
    const item = scene?.items.find((candidate) => candidate.id === itemId)
    const keyframe = item?.keyframes.find((candidate) => candidate.id === keyframeId)
    if (item === undefined || keyframe === undefined) return

    const currentMotion = this.activeMotion
    this.setActiveMotion(role !== undefined && currentMotion?.itemId === item.id ? { ...currentMotion, role } : null)
    this.selectKeyframeAt(item.id, keyframe.id, keyframe.timeMs)
  }
}

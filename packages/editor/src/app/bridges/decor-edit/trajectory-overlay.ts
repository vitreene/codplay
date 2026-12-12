import type { MotionGeometryPose } from '../../../motion-editor/geometry'
import { resolveMotionGeometryPose } from '../../../motion-editor/geometry'
import { resolveTransitionControlsState } from '../../../motion-editor/item-transitions/transition-controls-state'
import { createMotionOverlay } from '../../../motion-editor/overlay'
import type { MotionOverlayGhost, MotionOverlayHandle, MotionOverlayRole, MotionOverlaySegment } from '../../../motion-editor/overlay'
import { SegmentChain } from '../../../segment-model/segment-chain'
import type { EditorScene, Item } from '../../commands/types'
import { motionOverlaySuspended } from '../../controller/scene-tools'
import type { DecorBridgeContext } from './bridge-context'
import type { Target } from './decor-target'
import { itemPlacedByCapsule } from './decor-patches'
import { activeMotionFromSegment, resolveMotionOverlayGhosts, resolveMotionOverlaySegments } from './motion-projection'
import type { ActiveMotion } from './motion-projection'

/**
 * The trajectory overlay of the selected item: the segments, the ghosts of its keyframes and the
 * transition controls drawn over the scene. It exists while a scene host is bound; this class
 * mounts it, keeps it in step with the selection and the author time, and answers its callbacks.
 */
export class TrajectoryOverlay {
  private readonly ctx: DecorBridgeContext
  private readonly actions: DecorBridgeContext['actions']
  private readonly machine: DecorBridgeContext['machine']
  private readonly motionGeometry: DecorBridgeContext['motionGeometry']
  private overlay: MotionOverlayHandle | null = null

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.actions = ctx.actions
    this.machine = ctx.machine
    this.motionGeometry = ctx.motionGeometry
  }

  /** Mounts the overlay on the scene host and binds it to the decor-owned callbacks. */
  mount(host: HTMLElement): void {
    this.overlay = createMotionOverlay(host, {
      onActivateRole: this.activateRole.bind(this),
      onActivateKeyframe: this.activateKeyframe.bind(this),
      onActivateInitial: this.activateInitial.bind(this),
      onPathActivate: () => {
        // The first path tranche has one control point and no secondary panel; clicking the path
        // only claims the segment so the control point is ready for the next gesture.
      },
      onPathChange: this.ctx.motion.commitMotionPath.bind(this.ctx.motion),
      onPathOrientationChange: this.ctx.motion.commitMotionPathOrientation.bind(this.ctx.motion),
      onEasingChange: (keyframeId, easing) => {
        const itemId = this.ctx.document().selection.itemIds[0]
        if (itemId !== undefined) this.actions.setSegmentEasing(itemId, keyframeId, easing)
      },
      onTransitionChange: (role, name) => {
        const itemId = this.ctx.document().selection.itemIds[0]
        if (itemId !== undefined) this.actions.setItemTransition(itemId, role, name)
      },
    }, this.motionGeometry)
  }

  /** Removes the overlay from the scene host. */
  unmount(): void {
    this.overlay?.destroy()
    this.overlay = null
  }

  /** Suspends the overlay (tools off, playback) or brings it back. */
  setSuspended(suspended: boolean): void {
    this.overlay?.setSuspended(suspended)
  }

  /** The overlay is suspended or active as the controller's current state asks. */
  followTools(): void {
    this.setSuspended(motionOverlaySuspended(this.machine.getSnapshot()))
  }

  /** Publishes one border-aware projection to the frame, trajectory, and ghost subscribers. */
  publish(
    selectionGeometry: MotionGeometryPose | null,
    segments: readonly MotionOverlaySegment[],
    ghosts: readonly MotionOverlayGhost[],
    selectionEnabled: boolean,
  ): void {
    this.motionGeometry.publish({
      selection: selectionGeometry === null ? null : { geometry: selectionGeometry, enabled: selectionEnabled },
      segments,
      ghosts,
      initialGhost: null,
    })
  }

  /** Publishes an empty projection: nothing is selected, or the host is gone. */
  clear(): void {
    this.publish(null, [], [], false)
  }

  /** Synchronizes the artefact layer with the current CS selection without entering the document. */
  sync(): void {
    const overlay = this.overlay
    if (overlay === null) return
    const { scene, selection } = this.ctx.document()
    const target = scene === null ? null : this.ctx.target(scene, selection)
    const displayFrame = this.ctx.projection.displayFrame
    if (scene === null || target === null || displayFrame === null) {
      this.clear()
      overlay.setTransitions(null)
      return
    }
    const item = scene.items.find((candidate) => candidate.id === target.itemId)
    const canDraw = this.canDraw(scene, item, target)
    const motion = this.reconcileMotion(target)
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    if (item === undefined || rootWidth === null) {
      const frameGeometry = resolveMotionGeometryPose(displayFrame)
      this.publish(frameGeometry, [], [], canDraw)
      overlay.setTransitions(item === undefined ? null : resolveTransitionControlsState({
        scene, item, ghosts: [], selectionGeometry: frameGeometry,
      }))
      return
    }
    this.project(overlay, scene, item, target, motion, rootWidth, canDraw)
  }

  /**
   * Whether the movement gesture can draw from this target. A temporary/interpolated pose is a valid
   * source: releasing it materializes a real KF at the current author playhead. Path editing still
   * requires a real target KF because `Decor.path` has no temporary document owner.
   */
  private canDraw(scene: EditorScene, item: Item | undefined, target: Target): boolean {
    return (target.keyframeId !== null || target.isTemporary)
      && !(item !== undefined && itemPlacedByCapsule(scene, item, this.ctx.authorTimeMs, target.keyframeId))
  }

  /**
   * The active motion the target still belongs to, or null (and the projection forgets it). A motion
   * remains the active projection while the author seeks between its endpoints. When another real KF
   * is selected, however, the active segment must be reconstructed from that KF's own adjacent pair;
   * otherwise the old path would keep claiming the CS and its median.
   */
  private reconcileMotion(target: Target): ActiveMotion | null {
    const motion = this.ctx.projection.activeMotion
    if (motion === null) return null
    const targetIsEndpoint = target.keyframeId !== null
      && (target.keyframeId === motion.sourceKeyframeId || target.keyframeId === motion.targetKeyframeId)
    const targetIsInsideMotion = target.keyframeId === null
      && this.ctx.authorTimeMs > motion.sourceTimeMs && this.ctx.authorTimeMs < motion.targetTimeMs
    if (motion.itemId === target.itemId && (targetIsEndpoint || targetIsInsideMotion)) return motion
    this.ctx.projection.setActiveMotion(null)
    return null
  }

  /** The end of the active motion the target stands on: the source or the target keyframe, else the role it had. */
  private roleOf(target: Target, motion: ActiveMotion): MotionOverlayRole {
    if (target.keyframeId === motion.sourceKeyframeId) return 'source'
    return target.keyframeId === motion.targetKeyframeId ? 'target' : motion.role
  }

  /** Projects the segments and ghosts of the item's route, publishes them and places the transition controls. */
  private project(
    overlay: MotionOverlayHandle,
    scene: EditorScene,
    item: Item,
    target: Target,
    motion: ActiveMotion | null,
    rootWidth: number,
    canDraw: boolean,
  ): void {
    const { projection, authorTimeMs } = this.ctx
    const activeMotion = motion === null ? null : { ...motion, role: this.roleOf(target, motion) }
    if (activeMotion !== null) projection.setActiveMotion(activeMotion)
    const projected = resolveMotionOverlaySegments(scene, item, target.keyframeId, rootWidth, activeMotion, authorTimeMs, projection.motionView())
    if (activeMotion === null && target.keyframeId !== null) {
      const activeSegment = projected.segments.find((candidate) => candidate.active === true)
      if (activeSegment !== undefined) projection.setActiveMotion(activeMotionFromSegment(scene, item, activeSegment))
    }
    const ghosts = resolveMotionOverlayGhosts(
      scene,
      item,
      target.keyframeId,
      rootWidth,
      authorTimeMs,
      projected.segments,
      projected.selection,
      projection.motionView(),
    )
    this.publish(projected.selection, projected.segments, ghosts, canDraw)
    overlay.setTransitions(resolveTransitionControlsState({ scene, item, ghosts, selectionGeometry: projected.selection }))
  }

  /** One of the two ghosts of the active segment was clicked: its keyframe becomes the target. */
  private activateRole(role: MotionOverlayRole): void {
    const motion = this.ctx.projection.activeMotion
    if (motion === null) return
    const keyframeId = role === 'source' ? motion.sourceKeyframeId : motion.targetKeyframeId
    this.ctx.projection.activateMotionKeyframe(motion.itemId, keyframeId, role)
  }

  /**
   * A ghost outside the active segment was clicked: the active segment changes. The ordinary
   * selection/rebuild path reconstructs it from this keyframe instead of retaining the previous pair.
   */
  private activateKeyframe(keyframeId: string): void {
    const { scene, selection } = this.ctx.document()
    const itemId = this.ctx.projection.activeMotion?.itemId ?? selection.itemIds[0]
    const item = scene && itemId ? scene.items.find((candidate) => candidate.id === itemId) : undefined
    const keyframe = item?.keyframes.find((candidate) => candidate.id === keyframeId)
    if (item === undefined || keyframe === undefined) return
    this.ctx.projection.activateMotionKeyframe(item.id, keyframe.id)
  }

  /**
   * The first ghost of the route was clicked: its first outgoing segment is reconstructed through the
   * normal bridge path; no separate player or timeline circuit is created for this artefact click.
   */
  private activateInitial(): void {
    const { scene, selection } = this.ctx.document()
    const itemId = selection.itemIds[0]
    const item = scene && itemId ? scene.items.find((candidate) => candidate.id === itemId) : undefined
    const firstKeyframe = item === undefined ? undefined : SegmentChain.poseKeyframes(item)[0]
    if (item === undefined || firstKeyframe === undefined) return
    this.ctx.projection.activateMotionKeyframe(item.id, firstKeyframe.id)
  }
}

import type { OffsetPatch } from '../../../decor-editor/types'
import { resolveKeyframeChannel } from '../../commands/types'
import { createId } from '../../commands/ids'
import type { EditorScene, Item, Keyframe, OffsetData } from '../../commands/types'
import type { Command } from '../../controller/types'
import type { MotionOverlayRole, MotionOverlaySegment } from '../../../motion-editor/overlay'
import { type Target } from './decor-target'
import type { SelectionFrameValue } from '../../../decor-editor/types'
import type { MotionOverlayGhost } from '../../../motion-editor/overlay'
import { STRAIGHT_MOTION_PATH } from '../../../motion-editor/item-rotation/item-rotation'
import {
  frameWithRotationAtPathAnchor,
  frameWithTangentAtPathAnchor,
  midpoint,
  motionPathAnchorForFrame,
  normalizeAngleDegrees,
  splitMotionPath,
  motionControlFromPath,
  motionPathTangentAngle,
  resolveMotionGeometryPose,
  type MotionGeometryPose,
} from '../../../motion-editor/geometry'
import { isSameAuthorTime } from '../../config/author-time'
import {
  itemPlacedByCapsule,
  resolveEffectiveKeyframePatch,
  resolveEffectivePosePatch,
  resolveMotionPath,
  placedByCapsuleAtPoseKeyframe,
} from './decor-patches'
import { logicalFrameToPx, readLogicalFrame } from './frame-projection'
import { frameThroughTransform, type ParentTransform } from './parent-transform'
import type { PathCut } from '../../../segment-model/segment-values'
import { SegmentChain, segmentProgress, segmentTangentJoin, type SegmentClock } from '../../../segment-model/segment-chain'

/** Motion segments of an item: the keyframe pair a gesture edits, its pose clock and its path commands. */

/** Ephemeral source/target projection kept by the decor bridge after one motion drop. */
export type ActiveMotion = Readonly<{
  itemId: string
  sourceKeyframeId: string
  targetKeyframeId: string
  sourceTimeMs: number
  targetTimeMs: number
  /** Pose clock of the segment, shared with the Builder (`SegmentChain`). */
  timing: SegmentClock
  path?: string
  orientToPath?: boolean
  role: MotionOverlayRole
}>

/** Gesture state of the Decor bridge read by the overlay projection: the Selection Frame frames and the edited target. */
export type MotionProjectionView = Readonly<{
  /** Author time the bridge projects (`Keyframe.timeMs` reference). */
  authorTimeMs: number
  frameTarget: Target | null
  displayFrame: SelectionFrameValue | null
  authorFrame: SelectionFrameValue | null
  /** Transform of the parent of a contained item; null at the scene root. */
  parent: ParentTransform | null
  /** Frame kept authoritative after a commit, until the player presents it. */
  commitCandidate: SelectionFrameValue | null
  /** A gesture runs or a commit awaits presentation: the edited endpoint follows the frame. */
  frameOwnsEndpoint: boolean
  gestureActive: boolean
}>

/** Gesture state read by the tangent and authored-rotation projections of the Selection Frame. */
export type GestureMotionContext = Readonly<{
  activeMotion: ActiveMotion | null
  authorTimeMs: number
  gestureActive: boolean
  /** Segments last published by the overlay projection. */
  projectedSegments: readonly MotionOverlaySegment[]
  authorFrame: SelectionFrameValue | null
}>

type MotionEndpointProjection = Readonly<{
  geometry: MotionGeometryPose
  authorFrame: SelectionFrameValue
}>

/** Places one authored frame in scene coordinates, through the parent of a contained item. */
function frameInScene(frame: SelectionFrameValue, parent: ParentTransform | null): SelectionFrameValue {
  return parent === null ? frame : frameThroughTransform(frame, parent)
}

/** Resolves the adjacent pair represented by the current selection or playhead. */
export function resolveMotionPair(scene: EditorScene, item: Item, selectedKeyframeId: string | null, timelineMs: number): {
  sourceKeyframe: Item['keyframes'][number]
  targetKeyframe: Item['keyframes'][number]
} | null {
  // The trajectory joins the keyframes that define the position; it runs through the others.
  const keyframes = SegmentChain.positions(scene, item).keyframes
  const selectedKeyframe = selectedKeyframeId === null
    ? undefined
    : item.keyframes.find((keyframe) => keyframe.id === selectedKeyframeId)
  const selectedIndex = selectedKeyframeId === null
    ? -1
    : keyframes.findIndex((keyframe) => keyframe.id === selectedKeyframeId)
  // A selected first position KF owns the outgoing segment; every later one owns the incoming
  // segment. A KF that does not define the position (decoration-only, or a pose KF of another
  // property) has no spatial endpoint: its movement preview attaches to the segment containing its
  // time, and a move there cuts that segment.
  const pairIndex = selectedKeyframe !== undefined && selectedIndex < 0
    ? keyframes.findIndex((keyframe, index) => {
      const next = keyframes[index + 1]
      return next !== undefined
        && selectedKeyframe.timeMs >= keyframe.timeMs
        && selectedKeyframe.timeMs <= next.timeMs
    })
    : selectedIndex > 0
      ? selectedIndex - 1
      : selectedIndex === 0 && keyframes.length > 1
        ? 0
        : selectedIndex < 0
          ? keyframes.findIndex((keyframe, index) => {
            const next = keyframes[index + 1]
            return next !== undefined && timelineMs > keyframe.timeMs && timelineMs < next.timeMs
          })
          : -1
  if (pairIndex < 0) return null
  const sourceKeyframe = keyframes[pairIndex]
  const targetKeyframe = keyframes[pairIndex + 1]
  return sourceKeyframe === undefined || targetKeyframe === undefined
    ? null
    : { sourceKeyframe, targetKeyframe }
}

/** Converts one projected active segment into the ephemeral motion state used by CS gestures. */
export function activeMotionFromSegment(
  scene: EditorScene,
  item: Item,
  segment: MotionOverlaySegment,
): ActiveMotion | null {
  const sourceKeyframeId = segment.sourceKeyframeId
  const targetKeyframeId = segment.targetKeyframeId
  if (sourceKeyframeId === undefined || targetKeyframeId === undefined) return null
  const sourceKeyframe = item.keyframes.find((keyframe) => keyframe.id === sourceKeyframeId)
  const targetKeyframe = item.keyframes.find((keyframe) => keyframe.id === targetKeyframeId)
  if (sourceKeyframe === undefined || targetKeyframe === undefined) return null
  return {
    itemId: item.id,
    sourceKeyframeId,
    targetKeyframeId,
    sourceTimeMs: sourceKeyframe.timeMs,
    targetTimeMs: targetKeyframe.timeMs,
    timing: SegmentChain.positions(scene, item).endingAt(targetKeyframe.id)!.clock,
    ...(segment.path === undefined ? {} : { path: segment.path }),
    ...(segment.orientToPath === true ? { orientToPath: true } : {}),
    role: segment.role ?? 'target',
  }
}

/** Builds one copy-on-write command batch for a segment-local path edit. */
export function buildMotionPathCommands(
  scene: EditorScene,
  itemId: string,
  keyframeId: string,
  path: string | undefined,
  endpointOffset?: OffsetPatch,
): Command[] {
  const item = scene.items.find((candidate) => candidate.id === itemId)
  const keyframe = item?.keyframes.find((candidate) => candidate.id === keyframeId)
  if (item === undefined || keyframe === undefined) return []
  // `undefined` is intentional here: the edit clears the optional field while retaining every
  // other property of the target decor. The builder treats it as a straight segment, so no null
  // sentinel is introduced into the V2 document vocabulary. A path always belongs to a segment's
  // target, never to the intro, so `setItemDecor` never writes it into the initial decor.
  return [{
    name: 'setItemDecor',
    args: {
      itemId,
      keyframeId,
      patch: { path, ...(endpointOffset === undefined ? {} : { offset: endpointOffset as OffsetData }) },
      forkDecorId: createId('decor'),
    },
  }]
}

/** Resolves the selected path owner before falling back to the keyframe/time default pair. */
export function resolveGestureMotion(
  scene: EditorScene,
  item: Item,
  target: Target,
  activeMotion: ActiveMotion | null,
  authorTimeMs: number,
): {
  sourceKeyframe: Item['keyframes'][number]
  targetKeyframe: Item['keyframes'][number]
  path: string | undefined
  orientToPath: boolean
  timing: SegmentClock
} | null {
  const motion = activeMotion
  const motionContainsTarget = motion !== null
    && motion.itemId === item.id
    && (target.keyframeId === null
      ? authorTimeMs > motion.sourceTimeMs && authorTimeMs < motion.targetTimeMs
      : target.keyframeId === motion.sourceKeyframeId || target.keyframeId === motion.targetKeyframeId)
  const pair = motionContainsTarget
    ? {
      sourceKeyframe: item.keyframes.find((keyframe) => keyframe.id === motion.sourceKeyframeId),
      targetKeyframe: item.keyframes.find((keyframe) => keyframe.id === motion.targetKeyframeId),
    }
    : resolveMotionPair(scene, item, target.keyframeId, authorTimeMs)
  if (pair === null || pair.sourceKeyframe === undefined || pair.targetKeyframe === undefined) return null
  return {
    sourceKeyframe: pair.sourceKeyframe,
    targetKeyframe: pair.targetKeyframe,
    path: motionContainsTarget ? motion.path : resolveMotionPath(scene, item, pair.targetKeyframe.id),
    orientToPath: item.rotationMode === 'tangent',
    timing: motionContainsTarget
      ? motion.timing
      : SegmentChain.positions(scene, item).endingAt(pair.targetKeyframe.id)!.clock,
  }
}

/** What the segments of one item's projection share: the document, the selection, the endpoints and the active pair. */
type SegmentProjection = Readonly<{
  scene: EditorScene
  item: Item
  /** The keyframes that define the position, in order: the segments join them two by two. */
  keyframes: readonly Keyframe[]
  currentMotion: ActiveMotion | null
  selectedPair: ReturnType<typeof resolveMotionPair>
  selectedKeyframe: Keyframe | undefined
  selectionGeometry: MotionGeometryPose | null
  timelineMs: number
  view: MotionProjectionView
  endpoints: ReadonlyMap<string, MotionEndpointProjection>
  activeSourceId: string | undefined
  activeTargetId: string | undefined
}>

/** Builds all adjacent document segments for the selected item in one shared overlay projection. */
export function resolveMotionOverlaySegments(
  scene: EditorScene,
  item: Item,
  selectedKeyframeId: string | null,
  rootWidthPx: number,
  currentMotion: ActiveMotion | null,
  timelineMs: number,
  view: MotionProjectionView,
): { selection: MotionGeometryPose | null; segments: MotionOverlaySegment[] } {
  const selectionGeometry = view.displayFrame === null
    ? null
    : resolveMotionGeometryPose(view.displayFrame)
  if (itemPlacedByCapsule(scene, item, timelineMs, selectedKeyframeId)) return { selection: selectionGeometry, segments: [] }
  const keyframes = SegmentChain.positions(scene, item).keyframes
  const selectedPair = resolveMotionPair(scene, item, selectedKeyframeId, timelineMs)
  const selectedKeyframe = selectedKeyframeId === null
    ? undefined
    : item.keyframes.find((keyframe) => keyframe.id === selectedKeyframeId)
  const projection: SegmentProjection = {
    scene,
    item,
    keyframes,
    currentMotion,
    selectedPair,
    selectedKeyframe,
    selectionGeometry,
    timelineMs,
    view,
    endpoints: resolveEndpointProjections(scene, item, keyframes, selectedKeyframe, rootWidthPx, timelineMs, view),
    activeSourceId: currentMotion?.sourceKeyframeId ?? selectedPair?.sourceKeyframe.id,
    activeTargetId: currentMotion?.targetKeyframeId ?? selectedPair?.targetKeyframe.id,
  }
  const segments = keyframes.slice(0, -1)
    .flatMap((sourceKeyframe, index) => projectSegment(projection, sourceKeyframe, keyframes[index + 1]!) ?? [])
  return { selection: selectionGeometry, segments }
}

/**
 * The frame and the anchor of every position keyframe. Endpoint anchors belong to the document,
 * independently of selection/seek history: only an active or just-committed author gesture may
 * replace its current endpoint.
 */
function resolveEndpointProjections(
  scene: EditorScene,
  item: Item,
  keyframes: readonly Keyframe[],
  selectedKeyframe: Keyframe | undefined,
  rootWidthPx: number,
  timelineMs: number,
  view: MotionProjectionView,
): Map<string, MotionEndpointProjection> {
  const content = item.contentId === null ? undefined : scene.contents[item.contentId]
  const selectedTargetIsAtTimeline = selectedKeyframe !== undefined
    && isSameAuthorTime(selectedKeyframe.timeMs, timelineMs)
  return new Map(keyframes.flatMap((keyframe): [string, MotionEndpointProjection][] => {
    const logicalFrame = readLogicalFrame(
      null,
      item.id,
      resolveEffectiveKeyframePatch(scene, item, keyframe.id, content),
    )
    if (logicalFrame === null) return []
    const isSelectedEndpoint = view.frameTarget?.itemId === item.id
      && !view.frameTarget.isTemporary
      && view.frameTarget.keyframeId === keyframe.id
      && selectedTargetIsAtTimeline
    const authorFrame = frameInScene(isSelectedEndpoint && view.authorFrame !== null
      ? view.authorFrame
      : logicalFrameToPx(logicalFrame, rootWidthPx), view.parent)
    const previewFrame = isSelectedEndpoint && view.frameOwnsEndpoint
      ? view.commitCandidate ?? view.displayFrame
      : null
    return [[keyframe.id, { geometry: resolveMotionGeometryPose(previewFrame ?? authorFrame), authorFrame }]]
  }))
}

/**
 * One segment between two position keyframes: the poses of its endpoints, its path and the control
 * of it, its easing, and what marks it active or temporary. Null when a capsule places both ends or
 * an endpoint has no frame.
 */
function projectSegment(projection: SegmentProjection, sourceKeyframe: Keyframe, targetKeyframe: Keyframe): MotionOverlaySegment | null {
  const { scene, item, currentMotion, selectionGeometry, timelineMs, view } = projection
  if (placedByCapsuleAtPoseKeyframe(scene, item, sourceKeyframe.id)
    && placedByCapsuleAtPoseKeyframe(scene, item, targetKeyframe.id)) return null
  const source = projection.endpoints.get(sourceKeyframe.id)
  const target = projection.endpoints.get(targetKeyframe.id)
  if (source === undefined || target === undefined) return null
  const { active, role, isTemporary } = segmentActivity(projection, sourceKeyframe, targetKeyframe)
  const path = active && currentMotion !== null
    ? currentMotion.path
    : resolveMotionPath(scene, item, targetKeyframe.id)
  const orientToPath = item.rotationMode === 'tangent'
  const tangentPath = orientToPath ? path ?? STRAIGHT_MOTION_PATH : undefined
  // CodPlay orients a tangent item on the path between its translations (the frames' corners).
  const sourceTranslation = { x: source.authorFrame.x, y: source.authorFrame.y }
  const targetTranslation = { x: target.authorFrame.x, y: target.authorFrame.y }
  const tangentAt = (progress: number) => tangentPath === undefined
    ? undefined
    : motionPathTangentAngle(tangentPath, sourceTranslation, targetTranslation, progress)
  const sourceCenter = source.geometry.pathAnchor
  const targetCenter = target.geometry.pathAnchor
  const control = path === undefined
    ? midpoint(sourceCenter, targetCenter)
    : motionControlFromPath(path, sourceCenter, targetCenter) ?? midpoint(sourceCenter, targetCenter)
  return {
    id: `${item.id}:${sourceKeyframe.id}->${targetKeyframe.id}`,
    sourceKeyframeId: sourceKeyframe.id,
    targetKeyframeId: targetKeyframe.id,
    sourceGeometry: tangentEndpointPose(scene, sourceKeyframe, source, tangentAt(0)),
    targetGeometry: tangentEndpointPose(scene, targetKeyframe, target, tangentAt(1)),
    ...(selectionGeometry === null ? {} : { selectionGeometry }),
    control,
    ...(path === undefined ? {} : { path }),
    ...(targetKeyframe.transitionIn?.kind === 'interpolated' && typeof targetKeyframe.transitionIn.easing === 'string'
      ? { easing: targetKeyframe.transitionIn.easing }
      : {}),
    ...(orientToPath ? { orientToPath: true } : {}),
    active,
    ...(role === undefined ? {} : { role }),
    ...(isTemporary ? {
      isTemporary: true,
      splitProgress: segmentProgress(SegmentChain.positions(scene, item).endingAt(targetKeyframe.id)!.clock, timelineMs),
      ...(!view.gestureActive ? {} : { posePreview: true }),
    } : {}),
  }
}

/** Whether the segment is the active pair, which end the selection stands on, and whether it is the temporary pose the playhead cuts. */
function segmentActivity(projection: SegmentProjection, sourceKeyframe: Keyframe, targetKeyframe: Keyframe) {
  const { keyframes, currentMotion, selectedPair, selectedKeyframe, timelineMs } = projection
  const active = projection.activeSourceId === sourceKeyframe.id && projection.activeTargetId === targetKeyframe.id
  const role = active
    ? currentMotion?.role ?? (selectedPair?.sourceKeyframe.id === sourceKeyframe.id ? 'source' : 'target')
    : undefined
  const isTemporary = active
    && (selectedKeyframe === undefined || !keyframes.includes(selectedKeyframe))
    && timelineMs > sourceKeyframe.timeMs
    && timelineMs < targetKeyframe.timeMs
  return { active, role, isTemporary }
}

/** The pose an endpoint shows: its own, or on a tangent segment the heading plus its offset, raised by what its keyframe keeps of a join. */
function tangentEndpointPose(
  scene: EditorScene,
  keyframe: Keyframe,
  endpoint: MotionEndpointProjection,
  tangent: number | undefined,
): MotionGeometryPose {
  if (tangent === undefined) return endpoint.geometry
  const joined = { ...endpoint.authorFrame, rotate: (endpoint.authorFrame.rotate ?? 0) + segmentTangentJoin(scene, keyframe) }
  return resolveMotionGeometryPose(frameWithTangentAtPathAnchor(joined, endpoint.geometry.pathAnchor, tangent))
}

/** Builds one ghost projection for every real keyframe in the item's temporal chain. */
export function resolveMotionOverlayGhosts(
  scene: EditorScene,
  item: Item,
  selectedKeyframeId: string | null,
  rootWidthPx: number,
  timelineMs: number,
  projectedSegments: readonly MotionOverlaySegment[],
  selectionGeometry: MotionGeometryPose | null,
  view: MotionProjectionView,
): MotionOverlayGhost[] {
  if (itemPlacedByCapsule(scene, item, timelineMs, selectedKeyframeId)) return []
  const keyframes = SegmentChain.poseKeyframes(item)
  const anchorIndices = ghostAnchorIndices(keyframes, selectedKeyframeId, projectedSegments)
  return keyframes.flatMap((keyframe, index) => {
    if (placedByCapsuleAtPoseKeyframe(scene, item, keyframe.id)) return []
    const geometry = documentGhostGeometry(scene, item, keyframe, rootWidthPx, projectedSegments, view)
    if (geometry === undefined) return []
    const chainDistance = anchorIndices.length === 0
      ? index
      : Math.min(...anchorIndices.map((anchorIndex) => Math.abs(index - anchorIndex)))
    return [{
      id: `${item.id}:ghost:${keyframe.id}`,
      keyframeId: keyframe.id,
      geometry: presentedGhostGeometry(item, keyframe, geometry, selectionGeometry, view),
      chainDistance,
      ...(index === 0 ? { isInitial: true } : {}),
    }]
  })
}

/** The indices the ghosts' chain distance is measured from: the selected keyframe, else both ends of the active segment. */
function ghostAnchorIndices(
  keyframes: readonly Keyframe[],
  selectedKeyframeId: string | null,
  projectedSegments: readonly MotionOverlaySegment[],
): number[] {
  const selectedIndex = selectedKeyframeId === null
    ? -1
    : keyframes.findIndex((keyframe) => keyframe.id === selectedKeyframeId)
  if (selectedIndex >= 0) return [selectedIndex]
  const activeSegment = projectedSegments.find((candidate) => candidate.active === true)
  const indexOf = (keyframeId: string | undefined) => keyframeId === undefined
    ? -1
    : keyframes.findIndex((keyframe) => keyframe.id === keyframeId)
  return [indexOf(activeSegment?.sourceKeyframeId), indexOf(activeSegment?.targetKeyframeId)].filter((index) => index >= 0)
}

/** The geometry a keyframe's ghost has from the document: the end of the segment that owns it, else its own effective frame. */
function documentGhostGeometry(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
  rootWidthPx: number,
  projectedSegments: readonly MotionOverlaySegment[],
  view: MotionProjectionView,
): MotionGeometryPose | undefined {
  const outgoingSegment = projectedSegments.find((segment) =>
    segment.sourceKeyframeId === keyframe.id && segment.path !== undefined)
  if (outgoingSegment !== undefined) return outgoingSegment.sourceGeometry
  const incomingSegment = projectedSegments.find((segment) => segment.targetKeyframeId === keyframe.id)
  if (incomingSegment !== undefined) return incomingSegment.targetGeometry
  const content = item.contentId === null ? undefined : scene.contents[item.contentId]
  const fallbackFrame = readLogicalFrame(null, item.id, resolveEffectiveKeyframePatch(scene, item, keyframe.id, content))
  return fallbackFrame === null
    ? undefined
    : resolveMotionGeometryPose(frameInScene(logicalFrameToPx(fallbackFrame, rootWidthPx), view.parent))
}

/**
 * What a ghost shows. At the current keyframe the acknowledged presentation (or accepted preview)
 * owns it, including the compiler's path quantization; other keyframes use their segment's projection.
 */
function presentedGhostGeometry(
  item: Item,
  keyframe: Keyframe,
  geometry: MotionGeometryPose,
  selectionGeometry: MotionGeometryPose | null,
  view: MotionProjectionView,
): MotionGeometryPose {
  const atCurrentKeyframe = view.frameTarget?.itemId === item.id
    && isSameAuthorTime(view.authorTimeMs, keyframe.timeMs)
  const currentFrame = atCurrentKeyframe ? view.commitCandidate ?? view.displayFrame : null
  const usesSelectedGeometry = atCurrentKeyframe
    && view.frameTarget?.keyframeId === keyframe.id
    && selectionGeometry !== null
  return usesSelectedGeometry
    ? selectionGeometry
    : currentFrame === null
      ? geometry
      : resolveMotionGeometryPose(currentFrame)
}

/** Reports whether the target pose is presented on a path-owned tangent segment. */
export function targetUsesTangent(scene: EditorScene, target: Target, context: GestureMotionContext): boolean {
  const item = scene.items.find((candidate) => candidate.id === target.itemId)
  if (item === undefined) return false
  const motion = resolveGestureMotion(scene, item, target, context.activeMotion, context.authorTimeMs)
  return motion !== null && motion.orientToPath
}

/** Resolves the path tangent for a gesture candidate using the document endpoint frames. */
export function resolveTangentGestureProjection(
  scene: EditorScene,
  target: Target,
  candidateFrame: SelectionFrameValue,
  context: GestureMotionContext,
): { angle: number; pathAnchor: { x: number; y: number } } | null {
  const item = scene.items.find((candidate) => candidate.id === target.itemId)
  if (item === undefined) return null
  const motion = resolveGestureMotion(scene, item, target, context.activeMotion, context.authorTimeMs)
  if (motion === null || !motion.orientToPath) return null
  const tangentPath = motion.path ?? STRAIGHT_MOTION_PATH
  const projectedSegment = context.projectedSegments.find((segment) =>
    segment.sourceKeyframeId === motion.sourceKeyframe.id
    && segment.targetKeyframeId === motion.targetKeyframe.id)
  if (projectedSegment === undefined) return null
  const candidateIsSource = target.keyframeId === motion.sourceKeyframe.id
  const candidateIsTarget = target.keyframeId === motion.targetKeyframe.id
  const pathAnchor = motionPathAnchorForFrame(candidateFrame)
  const sourceAnchor = candidateIsSource ? pathAnchor : projectedSegment.sourceGeometry.pathAnchor
  const targetAnchor = candidateIsTarget ? pathAnchor : projectedSegment.targetGeometry.pathAnchor
  const selectedKeyframe = target.keyframeId === null
    ? undefined
    : item.keyframes.find((keyframe) => keyframe.id === target.keyframeId)
  const timelineMs = selectedKeyframe?.timeMs ?? context.authorTimeMs
  const easedProgress = segmentProgress(motion.timing, timelineMs)
  const tangentProgress = candidateIsSource ? 0 : candidateIsTarget ? 1 : easedProgress
  // The frame is placed by its pivot; its heading, as CodPlay orients it, is the path's tangent
  // between the translations (the frames' corners).
  const corner = (frame: SelectionFrameValue) => ({ x: frame.x, y: frame.y })
  const sourceTranslation = corner(candidateIsSource ? candidateFrame : projectedSegment.sourceGeometry.frame)
  const targetTranslation = corner(candidateIsTarget ? candidateFrame : projectedSegment.targetGeometry.frame)
  if (!candidateIsSource && !candidateIsTarget && context.gestureActive) {
    const split = splitMotionPath(tangentPath, sourceAnchor, pathAnchor, targetAnchor, easedProgress)
    const translationSplit = splitMotionPath(tangentPath, sourceTranslation, corner(candidateFrame), targetTranslation, easedProgress)
    const angle = translationSplit.after === undefined
      ? undefined
      : motionPathTangentAngle(translationSplit.after, translationSplit.waypoint, targetTranslation, 0)
    return angle === undefined ? null : { angle, pathAnchor: split.waypoint }
  }
  const angle = motionPathTangentAngle(tangentPath, sourceTranslation, targetTranslation, tangentProgress)
  return angle === undefined ? null : { angle, pathAnchor }
}

/** Projects every author-frame candidate through the same path, border and tangent conversion. */
export function displayFrameForAuthorFrame(
  scene: EditorScene,
  target: Target,
  value: SelectionFrameValue,
  context: GestureMotionContext,
): SelectionFrameValue {
  const projection = resolveTangentGestureProjection(scene, target, value, context)
  const displayedFrame = projection === null ? value : frameWithTangentAtPathAnchor(
    value, projection.pathAnchor, projection.angle,
  )
  return { ...displayedFrame, rotate: normalizeAngleDegrees(displayedFrame.rotate ?? 0) }
}

/** Resolves the offset angle for the pose currently shown by the Selection Frame. */
export function authoredRotationAtGestureStart(
  scene: EditorScene,
  target: Target,
  displayedBase: SelectionFrameValue,
  context: GestureMotionContext,
): number {
  const item = scene.items.find((candidate) => candidate.id === target.itemId)
  if (item === undefined) return context.authorFrame?.rotate ?? displayedBase.rotate ?? 0

  const content = item.contentId === null ? undefined : scene.contents[item.contentId]
  const selectedKeyframe = target.keyframeId === null
    ? undefined
    : item.keyframes.find((keyframe) => keyframe.id === target.keyframeId)
  if (selectedKeyframe !== undefined && resolveKeyframeChannel(selectedKeyframe) === 'pose') {
    const documentFrame = readLogicalFrame(
      null,
      item.id,
      resolveEffectivePosePatch(scene, item, selectedKeyframe.id, content),
    )
    return documentFrame?.rotate ?? 0
  }

  const motion = resolveGestureMotion(scene, item, target, context.activeMotion, context.authorTimeMs)
  if (motion === null) return context.authorFrame?.rotate ?? displayedBase.rotate ?? 0
  const sourcePatch = resolveEffectivePosePatch(scene, item, motion.sourceKeyframe.id, content)
  const targetPatch = resolveEffectivePosePatch(scene, item, motion.targetKeyframe.id, content)
  const sourceFrame = readLogicalFrame(null, item.id, sourcePatch)
  const targetFrame = readLogicalFrame(null, item.id, targetPatch)
  const sourceAngle = sourceFrame?.rotate ?? 0
  const targetAngle = targetFrame?.rotate ?? 0
  const easedProgress = segmentProgress(motion.timing, context.authorTimeMs)

  // Same shortest-arc rule as the Builder's rotation tween, so the gesture starts from the shown angle.
  return sourceAngle + normalizeAngleDegrees(targetAngle - sourceAngle) * easedProgress
}

/**
 * Projects the cut of the path of the segment a waypoint is inserted into: the waypoint frame moved
 * onto the path, and the two arcs, which `SegmentOperations.cut` writes. A straight segment is not
 * split.
 */
export function resolveWaypointSplit(
  originalSegment: MotionOverlaySegment | undefined,
  requestedTargetFrame: SelectionFrameValue,
): { targetDocumentFrame: SelectionFrameValue; path: PathCut | undefined } {
  const split = originalSegment?.path === undefined ? null : splitMotionPath(
    originalSegment.path,
    originalSegment.sourceGeometry.pathAnchor,
    motionPathAnchorForFrame(requestedTargetFrame),
    originalSegment.targetGeometry.pathAnchor,
    originalSegment.splitProgress ?? 0.5,
  )
  if (split === null || originalSegment === undefined) return { targetDocumentFrame: requestedTargetFrame, path: undefined }
  const targetDocumentFrame = frameWithRotationAtPathAnchor(
    requestedTargetFrame,
    requestedTargetFrame.rotate ?? 0,
    split.waypoint,
  )
  return {
    targetDocumentFrame,
    path: {
      ...(originalSegment.targetKeyframeId === undefined ? {} : { targetKeyframeId: originalSegment.targetKeyframeId }),
      before: split.before,
      after: split.after,
    },
  }
}

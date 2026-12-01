import type { CodPlaySnapshot } from 'codplay'
import type { StyleDefaultCapture } from '../../../builder-v2/types'
import { resolveDecorationStyleAtTime } from '../../../builder-v2/decor-resolution'
import type { DecorPatch, OffsetPatch } from '../../../decor-editor/types'
import { resolveContentInsetsPx } from '../../../motion-editor/border-insets'
import { ZERO_CONTENT_BOX_INSETS_PX } from '../../../motion-editor/content-box'
import { frameWithRotationAtPathAnchor, motionPathPointAtProgress, normalizeAngleDegrees } from '../../../motion-editor/geometry'
import { resolveInitialPathRotation } from '../../../motion-editor/item-rotation/item-rotation'
import { resolveKeyframeChannel } from '../../commands/types'
import type { EditorScene, Item, Keyframe } from '../../commands/types'
import type { Command } from '../../controller/types'
import { frameToOffsetPatch, logicalFrameToPx, readLogicalFrame } from '../decor-edit/frame-projection'
import { resolveMotionOverlaySegments, resolveWaypointSplit } from '../decor-edit/motion-projection'
import { itemPlacedByCapsule, resolveEffectivePosePatch, resolveMotionPath, resolveTemporaryOffset } from '../decor-edit/decor-patches'
import { sortPoseKeyframes } from '../decor-edit/decor-target'

/**
 * The pose a keyframe added on the timeline must carry so that the item does not move: its pose at
 * that time, and the cut of the trajectory it is added to. Same capture and same cut as the
 * Selection Frame, which creates a keyframe between two others by moving the item.
 */
export type PoseInsertion = Readonly<{
  /** The pose, and the first half of a curved trajectory, for the decor of the new keyframe. */
  patch: DecorPatch
  /** The second half of a curved trajectory, which stays on the keyframe after the new one. */
  splitCommands: Command[]
}>

type PoseInsertionInput = Readonly<{
  scene: EditorScene
  item: Item
  timeMs: number
  /** The logical state the player presents at `timeMs`. */
  snapshot: CodPlaySnapshot
  rootWidthPx: number
  pixelRatio: number
  styleDefaults?: StyleDefaultCapture
}>

/** The two pose keyframes `timeMs` lies strictly between, or null when it is outside or on one of them. */
export function poseKeyframesAround(item: Item, timeMs: number): Readonly<{ source: Keyframe; target: Keyframe }> | null {
  const poses = sortPoseKeyframes(item).filter((keyframe) => resolveKeyframeChannel(keyframe) === 'pose')
  const target = poses.find((keyframe) => keyframe.timeMs > timeMs)
  const source = poses.filter((keyframe) => keyframe.timeMs < timeMs).at(-1)
  return source === undefined || target === undefined || poses.some((keyframe) => keyframe.timeMs === timeMs) ? null : { source, target }
}

/** Tells whether a keyframe added at `timeMs` has a pose to freeze: it lies between two poses its item owns. */
export function insertsPoseAt(scene: EditorScene, item: Item, timeMs: number): boolean {
  const around = poseKeyframesAround(item, timeMs)
  return around !== null && !itemPlacedByCapsule(scene, item, timeMs, around.source.id)
}

/**
 * Resolves the pose of a keyframe added at `timeMs`, or null when the item has none to freeze there
 * (outside its poses, placed by its capsule) or the player presents nothing for it. The style is
 * never frozen: it keeps cascading. A tangent item keeps its constant rotation offset.
 */
export function resolvePoseInsertion(input: PoseInsertionInput): PoseInsertion | null {
  const { scene, item, timeMs, snapshot, rootWidthPx, pixelRatio, styleDefaults } = input
  const around = poseKeyframesAround(item, timeMs)
  if (around === null || !insertsPoseAt(scene, item, timeMs)) return null
  const content = item.contentId === null ? undefined : scene.contents[item.contentId]
  const presented = resolveTemporaryOffset(snapshot, item.id, resolveEffectivePosePatch(scene, item, around.source.id, content)).offset
  if (presented?.translate === undefined || presented.width === undefined || presented.height === undefined) return null

  const tangent = item.rotationMode === 'tangent'
  const scale = presented.scale ?? { x: 1, y: 1 }
  const offset: OffsetPatch = {
    translate: presented.translate,
    width: presented.width,
    height: presented.height,
    scale,
    ...(tangent || presented.rotate === undefined ? {} : { rotate: normalizeAngleDegrees(presented.rotate) }),
    ...(tangent || presented.rotationOrigin === undefined ? {} : { rotationOrigin: presented.rotationOrigin }),
  }
  if (resolveMotionPath(scene, item, around.target.id) === undefined) return { patch: { offset }, splitCommands: [] }

  // A curved trajectory is cut where the item is: the new keyframe takes the first arc, the next one keeps the second.
  const endpointInsets = (_scene: EditorScene, _item: Item, keyframeId: string, width: number) => resolveContentInsetsPx(
    resolveDecorationStyleAtTime(scene, item, item.keyframes.find((keyframe) => keyframe.id === keyframeId)?.timeMs ?? 0, styleDefaults),
    width,
    pixelRatio,
  )
  const segment = resolveMotionOverlaySegments(scene, item, null, rootWidthPx, null, timeMs, {
    authorTimeMs: timeMs,
    frameTarget: null,
    displayFrame: null,
    authorFrame: null,
    frameInsets: ZERO_CONTENT_BOX_INSETS_PX,
    parent: null,
    commitCandidate: null,
    frameOwnsEndpoint: false,
    gestureActive: false,
    endpointInsets,
  }).segments.find((candidate) => candidate.active === true)
  const frame = readLogicalFrame(null, item.id, { offset })
  if (frame === null || segment?.splitProgress === undefined) return { patch: { offset }, splitCommands: [] }
  const insets = resolveContentInsetsPx(resolveDecorationStyleAtTime(scene, item, timeMs, styleDefaults), rootWidthPx, pixelRatio)
  // On a curved segment the snapshot's x and y are the straight interpolation: `move` owns the
  // trajectory. The item is on the arc, at the progress of that time, and its frame is put there.
  const onPath = motionPathPointAtProgress(segment.sourceGeometry.pathAnchor, segment.control, segment.targetGeometry.pathAnchor, segment.splitProgress)
  const sized = logicalFrameToPx(tangent ? { ...frame, rotate: resolveInitialPathRotation(scene, item) } : frame, rootWidthPx)
  const waypoint = frameWithRotationAtPathAnchor(sized, sized.rotate ?? 0, onPath, insets)
  const { targetDocumentFrame, splitPatch, splitCommands } = resolveWaypointSplit(scene, item, segment, waypoint, insets, rootWidthPx)
  const { rotate: _rotate, rotationOrigin: _rotationOrigin, ...withoutRotation } = frameToOffsetPatch(targetDocumentFrame, rootWidthPx)
  return {
    patch: { offset: { ...(tangent ? withoutRotation : frameToOffsetPatch(targetDocumentFrame, rootWidthPx)), scale }, ...splitPatch },
    splitCommands,
  }
}

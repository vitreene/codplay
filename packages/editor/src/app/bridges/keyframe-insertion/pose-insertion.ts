import type { CodPlaySnapshot } from 'codplay'
import type { OffsetPatch } from '../../../decor-editor/types'
import { frameWithRotationAtPathAnchor, motionPathPointAtProgress, normalizeAngleDegrees } from '../../../motion-editor/geometry'
import { resolveInitialPathRotation } from '../../../motion-editor/item-rotation/item-rotation'
import type { EditorScene, Item } from '../../commands/types'
import { frameToOffsetPatch, logicalFrameToPx, readLogicalFrame } from '../decor-edit/frame-projection'
import { resolveMotionOverlaySegments, resolveWaypointSplit } from '../decor-edit/motion-projection'
import { itemPlacedByCapsule, resolveEffectivePosePatch, resolveMotionPath, resolveTemporaryOffset } from '../decor-edit/decor-patches'
import { SegmentChain } from '../../../segment-model/segment-chain'
import type { CutCapture } from '../../../segment-model/segment-values'

type PoseInsertionInput = Readonly<{
  scene: EditorScene
  item: Item
  timeMs: number
  /** The logical state the player presents at `timeMs`. */
  snapshot: CodPlaySnapshot
  rootWidthPx: number
}>

/** Tells whether a keyframe added at `timeMs` has a pose to freeze: it lies between two poses its item owns. */
export function insertsPoseAt(scene: EditorScene, item: Item, timeMs: number): boolean {
  const around = SegmentChain.positions(scene, item).around(timeMs)
  return around !== null && !itemPlacedByCapsule(scene, item, timeMs, around.source.id)
}

/**
 * Captures what a keyframe added on the timeline at `timeMs` cuts (`SegmentOperations.cut`): the pose
 * the item presents there and the cut of its path, the same capture as the Selection Frame's when
 * it creates a keyframe between two others. Null when the item has no pose to freeze there (outside
 * its poses, placed by its capsule) or the player presents nothing for it. The style is never
 * captured: it keeps cascading. A tangent item keeps its constant rotation offset.
 */
export function resolvePoseInsertion(input: PoseInsertionInput): CutCapture | null {
  const { scene, item, timeMs, snapshot, rootWidthPx } = input
  const around = SegmentChain.positions(scene, item).around(timeMs)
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
  if (resolveMotionPath(scene, item, around.target.id) === undefined) return { pose: offset }

  // A curved trajectory is cut where the item is: the new keyframe takes the first arc, the next one keeps the second.
  const segment = resolveMotionOverlaySegments(scene, item, null, rootWidthPx, null, timeMs, {
    authorTimeMs: timeMs,
    frameTarget: null,
    displayFrame: null,
    authorFrame: null,
    parent: null,
    commitCandidate: null,
    frameOwnsEndpoint: false,
    gestureActive: false,
  }).segments.find((candidate) => candidate.active === true)
  const frame = readLogicalFrame(null, item.id, { offset })
  if (frame === null || segment?.splitProgress === undefined) return { pose: offset }
  // On a curved segment the snapshot's x and y are the straight interpolation: `move` owns the
  // trajectory. The item is on the arc, at the progress of that time, and its frame is put there.
  const onPath = motionPathPointAtProgress(segment.sourceGeometry.pathAnchor, segment.control, segment.targetGeometry.pathAnchor, segment.splitProgress)
  const sized = logicalFrameToPx(tangent ? { ...frame, rotate: resolveInitialPathRotation(scene, item) } : frame, rootWidthPx)
  const waypoint = frameWithRotationAtPathAnchor(sized, sized.rotate ?? 0, onPath)
  const { targetDocumentFrame, path } = resolveWaypointSplit(segment, waypoint)
  const { rotate: _rotate, rotationOrigin: _rotationOrigin, ...withoutRotation } = frameToOffsetPatch(targetDocumentFrame, rootWidthPx)
  return {
    pose: { ...(tangent ? withoutRotation : frameToOffsetPatch(targetDocumentFrame, rootWidthPx)), scale },
    ...(path === undefined ? {} : { path }),
  }
}

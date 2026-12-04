import { createMotionArcPath } from '../../../motion-editor/geometry'
import type { EditorScene, Item } from '../../commands/types'
import { resolveMotionOverlaySegments } from '../decor-edit/motion-projection'
import { SegmentChain } from '../../../segment-model/segment-chain'
import type { MergeCapture } from '../../../segment-model/segment-values'

/**
 * Captures what removing a keyframe of the trajectory merges (`SegmentOperations.merge`): the arc
 * through the anchors of its source, of itself and of its target, as the overlay draws them, so that
 * a cut then a merge gives the cut arc back. Null for a keyframe that is not between two others on
 * the trajectory, or around which both segments are straight.
 */
export function resolvePathMerge(scene: EditorScene, item: Item, keyframeId: string, rootWidthPx: number): MergeCapture | null {
  const keyframes = SegmentChain.positions(scene, item).keyframes
  const index = keyframes.findIndex((keyframe) => keyframe.id === keyframeId)
  const removed = keyframes[index]
  const target = keyframes[index + 1]
  if (index <= 0 || removed === undefined || target === undefined) return null
  if (scene.decors[removed.decorId]?.path === undefined && scene.decors[target.decorId]?.path === undefined) return null
  const segments = resolveMotionOverlaySegments(scene, item, null, rootWidthPx, null, removed.timeMs, {
    authorTimeMs: removed.timeMs,
    frameTarget: null,
    displayFrame: null,
    authorFrame: null,
    parent: null,
    commitCandidate: null,
    frameOwnsEndpoint: false,
    gestureActive: false,
  }).segments
  const incoming = segments.find((segment) => segment.targetKeyframeId === removed.id)
  const outgoing = segments.find((segment) => segment.sourceKeyframeId === removed.id)
  if (incoming === undefined || outgoing === undefined) return null
  const merged = createMotionArcPath(incoming.sourceGeometry.pathAnchor, incoming.targetGeometry.pathAnchor, outgoing.targetGeometry.pathAnchor)
  return { path: { targetKeyframeId: target.id, merged } }
}

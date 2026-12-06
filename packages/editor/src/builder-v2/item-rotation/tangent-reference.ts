import type { EditorScene, Item, Keyframe } from '../../app/commands/types'
import { resolveKeyframePoseStyle } from '../decor-resolution'
import { motionPathTangentAngle, normalizeAngleDegrees } from '../../motion-editor/geometry'
import { resolveInitialPathRotation, STRAIGHT_MOTION_PATH } from '../../motion-editor/item-rotation/item-rotation'

/** Physical context used only to prepare the transient motion capture geometry. */
export type MotionProjection = Readonly<{ rootWidthPx: number; pixelRatio: number }>

/** Resolves the incoming heading shared by both captures of the next free-position segment. */
export function resolveTangentReferenceAngle(
  scene: EditorScene,
  item: Item,
  source: Keyframe,
  destination: Keyframe,
): number | undefined {
  const initialAngle = resolveInitialPathRotation(scene, item)
  const tangent = resolveTangentSegmentAngle(scene, item, source, destination, 1)
  return tangent === undefined ? undefined : tangent + initialAngle
}

/**
 * Heading of a tangent item at `progress` of a position segment, as CodPlay orients it: the x/y path
 * tween moves the translation, so the heading is the path's tangent between the two translations.
 */
export function resolveTangentSegmentAngle(
  scene: EditorScene,
  item: Item,
  source: Keyframe,
  destination: Keyframe,
  progress: number,
): number | undefined {
  const [from, to] = [source, destination].map((keyframe) => keyframeTranslation(scene, item, keyframe))
  if (from === undefined || to === undefined) return undefined
  return motionPathTangentAngle(scene.decors[destination.decorId]?.path ?? STRAIGHT_MOTION_PATH, from, to, progress)
}

/**
 * Chooses the outgoing segment's starting offset so its displayed angle meets the end of the incoming
 * segment (`incomingSource` → `incomingTarget`, the last one that moves: a pause between them is
 * transparent), by the shortest turn; the offset then reaches the initial angle along the segment.
 */
export function resolveTangentJoinRotationOffset(
  scene: EditorScene,
  item: Item,
  incomingSource: Keyframe,
  incomingTarget: Keyframe,
  source: Keyframe,
  destination: Keyframe,
): number | undefined {
  const incomingAngle = resolveTangentReferenceAngle(scene, item, incomingSource, incomingTarget)
  const outgoingTangent = resolveTangentSegmentAngle(scene, item, source, destination, 0)
  if (incomingAngle === undefined || outgoingTangent === undefined) return undefined
  const initialAngle = resolveInitialPathRotation(scene, item)
  const outgoingAngle = outgoingTangent + initialAngle
  return initialAngle + normalizeAngleDegrees(incomingAngle - outgoingAngle)
}

/**
 * What a tangent item keeps of its segment's join where a keyframe cuts the segment
 * (`CutCapture.tangentJoin`): the angle it presents there, less the heading it will have at the end
 * of the first piece (`pathBefore` from its source to the cut translation) and its initial angle. The
 * first piece then ends at that angle and the second starts from it. Undefined for a manual item.
 */
export function resolveCutTangentJoin(
  scene: EditorScene,
  item: Item,
  source: Keyframe,
  cut: Readonly<{ x: number; y: number }>,
  pathBefore: string | undefined,
  presentedRotate: number | undefined,
): number | undefined {
  const from = keyframeTranslation(scene, item, source)
  if (item.rotationMode !== 'tangent' || presentedRotate === undefined || from === undefined) return undefined
  const heading = motionPathTangentAngle(pathBefore ?? STRAIGHT_MOTION_PATH, from, cut, 1)
  return heading === undefined ? undefined : normalizeAngleDegrees(presentedRotate - heading - resolveInitialPathRotation(scene, item))
}

/** The translation of an item at one of its keyframes, in logical lengths, when both axes are numeric. */
function keyframeTranslation(scene: EditorScene, item: Item, keyframe: Keyframe): Readonly<{ x: number; y: number }> | undefined {
  const { x, y } = resolveKeyframePoseStyle(scene, item, keyframe)
  return typeof x === 'number' && typeof y === 'number' ? { x, y } : undefined
}

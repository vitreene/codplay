/**
 * The pose properties the avatar writes every frame (TalkingHead
 * `posePropNames`, l. 333-340): everything a pose template sets, plus
 * everything a virtual morph can move. A property key is `Bone.quaternion`,
 * `Bone.position` or `Bone.scale`; the rotations of a template are stored as
 * quaternions.
 */
import { TH_POSES } from '../data/th-poses'
import { DELTA_PROP_KEYS } from './virtual-morph-deltas'

/** Key of a pose property for the template key it comes from (`Head.rotation` → `Head.quaternion`). */
export function poseKeyOf(templateKey: string): string {
  return templateKey.endsWith('.rotation') ? `${templateKey.slice(0, -'.rotation'.length)}.quaternion` : templateKey
}

/** Every pose property key, without duplicates. */
export const POSE_PROP_KEYS: readonly string[] = [
  ...new Set([
    ...Object.values(TH_POSES).flatMap((pose) => Object.keys(pose.props).map(poseKeyOf)),
    ...DELTA_PROP_KEYS,
  ]),
]

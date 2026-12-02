import type { ItemPoseState } from '../../../decor-editor/types'
import { itemHasTrajectory } from '../../commands/item-trajectory'
import { resolveKeyframeChannel } from '../../commands/types'
import type { EditorScene, Item } from '../../commands/types'
import type { Target } from './decor-target'

/**
 * What the pose tab can do for the item shown. The pose is edited on a pose keyframe, or on the
 * initial state of an item with none; between two keyframes the edit would need a keyframe of its
 * own, and a keyframe that carries only the decor has no pose to edit.
 */
export function poseEditState(scene: EditorScene, item: Item, target: Target): ItemPoseState {
  const trajectory = itemHasTrajectory(scene, item)
  if (target.isTemporary) {
    return { editable: false, reason: 'Entre deux keyframes : placer la tête sur un keyframe de pose pour régler la pose', trajectory }
  }
  const keyframe = target.keyframeId === null ? undefined : item.keyframes.find((candidate) => candidate.id === target.keyframeId)
  if (keyframe !== undefined && resolveKeyframeChannel(keyframe) === 'decor') {
    return { editable: false, reason: 'Ce keyframe ne porte que le décor : choisir un keyframe de pose', trajectory }
  }
  return { editable: true, reason: null, trajectory }
}

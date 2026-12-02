import type { ItemIdentity } from '../../../decor-editor/types'
import type { Item } from '../../commands/types'

/** Where the palette edits: the rank and time of the edited keyframe, or the playhead when the target is no keyframe. */
export function itemIdentity(item: Item, keyframeId: string | null, playheadMs: number): ItemIdentity {
  const keyframes = [...item.keyframes].sort((a, b) => a.timeMs - b.timeMs)
  const index = keyframeId === null ? -1 : keyframes.findIndex((keyframe) => keyframe.id === keyframeId)
  return {
    keyframeNumber: index < 0 ? null : index + 1,
    timeMs: index < 0 ? playheadMs : keyframes[index]!.timeMs,
  }
}

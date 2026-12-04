import { createId } from '../ids'
import { decorReferences, reassignDecorReferences, type DecorReference } from '../item-decor/decor-sharing'
import type { EditorScene, FreePose } from '../types'

/**
 * Writes the free placement of each pose of an item over what its offset already defines. A decor
 * used only by poses that take
 * the same placement is rewritten; otherwise those poses receive their own copy, so neither another
 * item nor another pose of this item changes.
 */
export function writeFreePoses(scene: EditorScene, itemId: string, poses: readonly FreePose[]): EditorScene {
  return poses.reduce((current, pose) => {
    const item = current.items.find((candidate) => candidate.id === itemId)!
    const decorId = pose.keyframeId === null
      ? item.initialDecorId
      : item.keyframes.find((keyframe) => keyframe.id === pose.keyframeId)!.decorId
    const placement = JSON.stringify(pose.offset)
    const samePlacement = (reference: DecorReference) => reference.kind !== 'root' && reference.itemId === itemId
      && poses.some((other) => other.keyframeId === (reference.kind === 'initial' ? null : reference.keyframeId)
        && JSON.stringify(other.offset) === placement)
    const references = decorReferences(current, decorId)
    const own = references.filter(samePlacement)
    // The pose defines what it captures; the rest of the offset the item defines there is kept.
    const decor = { ...current.decors[decorId]!, offset: { ...current.decors[decorId]!.offset, ...pose.offset } }
    if (own.length === references.length) return { ...current, decors: { ...current.decors, [decorId]: decor } }
    const copyId = createId('decor')
    return reassignDecorReferences({ ...current, decors: { ...current.decors, [copyId]: { ...decor, id: copyId } } }, own, copyId)
  }, scene)
}

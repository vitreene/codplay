import { createId } from '../ids'
import type { Decor, EditorScene } from '../types'
import { decorReferences, reassignDecorReferences } from './decor-sharing'

/**
 * Rewrites the decors of one item (its initial decor and its keyframe decors). `rewrite` returns the
 * same decor when nothing changes. A decor also used outside the item stays untouched for its other
 * users; the item receives its own rewritten copy. Returns the same scene when nothing changed.
 */
export function rewriteItemDecors(
  scene: EditorScene,
  itemId: string,
  rewrite: (decor: Decor, isInitial: boolean) => Decor,
): EditorScene {
  const item = scene.items.find((candidate) => candidate.id === itemId)!
  const decorIds = new Set([item.initialDecorId, ...item.keyframes.map((keyframe) => keyframe.decorId)])
  return [...decorIds].reduce((current, decorId) => {
    const decor = current.decors[decorId]
    if (decor === undefined) return current
    const rewritten = rewrite(decor, decorId === item.initialDecorId)
    if (rewritten === decor) return current
    const references = decorReferences(current, decorId)
    const own = references.filter((reference) => reference.kind !== 'root' && reference.itemId === itemId)
    if (own.length === references.length) return { ...current, decors: { ...current.decors, [decorId]: rewritten } }
    const copyId = createId('decor')
    const copied = { ...current, decors: { ...current.decors, [copyId]: { ...rewritten, id: copyId } } }
    return reassignDecorReferences(copied, own, copyId)
  }, scene)
}

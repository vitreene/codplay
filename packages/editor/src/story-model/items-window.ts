import type { EditorScene } from '../app/commands/types'
import { collectDescendantIds } from '../app/commands/base-commands'
import { resolveSceneBounds } from '../scene-bounds/scene-bounds'

/**
 * The span of time that first-level items cover in the story they are in, with their subtrees: from the earliest
 * instant to the latest, among their resolved bounds and every keyframe they have (an unavailable one included, so that
 * moving the items into another story never leaves a keyframe before its zero).
 */
export function itemsWindow(story: EditorScene, itemIds: readonly string[]): Readonly<{ startMs: number; endMs: number }> {
  const nodes = resolveSceneBounds(story).nodes
  const subtree = new Set(itemIds.flatMap((itemId) => [...collectDescendantIds(story, itemId)]))
  const instants = [
    ...itemIds.flatMap((itemId) => {
      const node = nodes.get(itemId)
      return node === undefined ? [] : [node.intro.timeMs, node.outro.timeMs]
    }),
    ...story.items.filter((item) => subtree.has(item.id)).flatMap((item) => item.keyframes.map((keyframe) => keyframe.timeMs)),
  ]
  return { startMs: Math.min(...instants), endMs: Math.max(...instants) }
}

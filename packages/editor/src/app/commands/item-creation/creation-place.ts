import type { EditorScene } from '../types'
import { childrenOf } from '../../../scene-bounds/scene-bounds'

/** Parent and neighbors of a new item, as `attachItem` takes them; without neighbors, above its siblings. */
export type CreationPlace = Readonly<{ parentId: string | null; afterItemId?: string; beforeItemId?: string }>

/**
 * Place of a new item: in the selected capsule, above its children, even when it is empty; otherwise
 * just above the selected item, in the same parent. Null without a single selected item: the new
 * item then goes on top, at the root.
 */
export function creationPlace(scene: EditorScene, selectedItemIds: readonly string[]): CreationPlace | null {
  const selected = selectedItemIds.length === 1 ? scene.items.find((item) => item.id === selectedItemIds[0]) : undefined
  if (selected === undefined) return null
  if (selected.type === 'capsule') return { parentId: selected.id }
  const siblings = childrenOf(scene.items, selected.parentId)
  const above = siblings[siblings.findIndex((item) => item.id === selected.id) + 1]
  return {
    parentId: selected.parentId,
    afterItemId: selected.id,
    ...(above === undefined ? {} : { beforeItemId: above.id }),
  }
}

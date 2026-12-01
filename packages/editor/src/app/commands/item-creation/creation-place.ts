import type { EditorScene } from '../types'
import { childrenOf } from '../../../scene-bounds/scene-bounds'

/** Parent and neighbors of a new item, as `attachItem` takes them. */
export type CreationPlace = Readonly<{ parentId: string | null; afterItemId: string; beforeItemId?: string }>

/**
 * Place of a new item: just above the selected one, in the same parent — so in its capsule when it is
 * in one. Null without a single selected item: the new item then goes on top, at the root.
 */
export function creationPlace(scene: EditorScene, selectedItemIds: readonly string[]): CreationPlace | null {
  const selected = selectedItemIds.length === 1 ? scene.items.find((item) => item.id === selectedItemIds[0]) : undefined
  if (selected === undefined) return null
  const siblings = childrenOf(scene.items, selected.parentId)
  const above = siblings[siblings.findIndex((item) => item.id === selected.id) + 1]
  return {
    parentId: selected.parentId,
    afterItemId: selected.id,
    ...(above === undefined ? {} : { beforeItemId: above.id }),
  }
}

import type { Content, EditorScene, Item } from './types'

/** Display label of an item: `Item.label` when set, otherwise derived (truncated text, source, type). Not the content: see the document model. */
export function itemDisplayLabel(item: Item, contents: Readonly<Record<string, Content>>): string {
  if (item.label) return item.label
  if (item.type === 'capsule') return item.capsule?.kind ?? 'capsule'
  const content = item.contentId ? contents[item.contentId] : undefined
  if (content?.text) return content.text.length > 24 ? `${content.text.slice(0, 24)}…` : content.text
  if (content?.source) return content.source.split('/').pop() ?? content.source
  return item.type
}

/**
 * Names an item: its label, as the timeline and the inspector show it. A blank label returns to the
 * display derived from its contents (`itemDisplayLabel`); the document keeps no empty label.
 */
export function setItemLabel(scene: EditorScene, args: { itemId: string; label: string }): EditorScene {
  const item = scene.items.find((candidate) => candidate.id === args.itemId)
  if (item === undefined) throw new Error(`setItemLabel: no item '${args.itemId}' in scene`)
  const label = args.label.trim()
  if ((item.label ?? '') === label) return scene
  const { label: _previous, ...unnamed } = item
  return { ...scene, items: scene.items.map((candidate) => candidate === item ? (label === '' ? unnamed : { ...unnamed, label }) : candidate) }
}

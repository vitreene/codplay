import type { Content, Item } from './types'

/** Display label of an item: `Item.label` when set, otherwise derived (truncated text, source, type). Not the content: see the document model. */
export function itemDisplayLabel(item: Item, contents: Readonly<Record<string, Content>>): string {
  if (item.label) return item.label
  if (item.type === 'capsule') return item.capsule?.kind ?? 'capsule'
  const content = item.contentId ? contents[item.contentId] : undefined
  if (content?.text) return content.text.length > 24 ? `${content.text.slice(0, 24)}…` : content.text
  if (content?.source) return content.source.split('/').pop() ?? content.source
  return item.type
}

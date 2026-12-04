/** Class shared by the root element of every item, capsules included. */
export const EDITOR_ITEM_CLASS = 'editor-item'

/**
 * Constant declarations common to every item, given once in the scene stylesheet. Every item has
 * the geometry of its border box: a border grows inwards. `box-sizing` is not inherited, so it is
 * declared on the items themselves, never on the scene root. Transformations and the pivot never
 * belong here: they are each item's declared properties (CodPlay transform contract).
 */
export const EDITOR_ITEM_STYLE_RULE = `.${EDITOR_ITEM_CLASS}{box-sizing:border-box}`

/**
 * Classes the Builder places on an item for its presentation, never authored: the Editor's own
 * (`editor-…`, the shared item class and the stacking order) and Capsule Automation's (`ac-…`, its
 * grid and cell classes, a prefix that package documents for every class it generates).
 */
export function isPlacementClass(token: string): boolean {
  return token.startsWith('editor-') || token.startsWith('ac-')
}

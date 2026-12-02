import { describe, expect, it } from 'vitest'
import { itemIdentity } from '../../src/app/bridges/decor-edit/item-identity'
import { itemDisplayLabel } from '../../src/app/commands/item-label'
import type { Content, EditorScene, Item } from '../../src/app/commands/types'

/** An item with keyframes given out of order, and a scene holding its content. */
function fixture(label?: string): { scene: EditorScene; item: Item } {
  const content: Content = { id: 'c1', type: 'text', text: 'Rapport de chantier' }
  const item = {
    id: 'i1', type: 'text', label, parentId: null, order: 'a', visible: true, contentId: 'c1', initialDecorId: 'd0',
    keyframes: [
      { id: 'k-late', timeMs: 4700, decorId: 'd2' },
      { id: 'k-early', timeMs: 0, decorId: 'd1' },
    ],
  } as Item
  const scene = { contents: { c1: content }, items: [item] } as unknown as EditorScene
  return { scene, item }
}

describe('item display label', () => {
  it('is the label when set, otherwise the text of the content, truncated', () => {
    expect(itemDisplayLabel(fixture('Titre').item, fixture().scene.contents)).toBe('Titre')
    expect(itemDisplayLabel(fixture().item, fixture().scene.contents)).toBe('Rapport de chantier')
    const long: Content = { id: 'c1', type: 'text', text: 'Une phrase beaucoup trop longue pour la tête' }
    expect(itemDisplayLabel(fixture().item, { c1: long })).toBe('Une phrase beaucoup trop…')
  })
})

describe('item identity', () => {
  it('ranks the edited keyframe among the item keyframes by time, and gives its time', () => {
    const { item } = fixture('Titre')
    expect(itemIdentity(item, 'k-late', 999)).toEqual({ keyframeNumber: 2, timeMs: 4700 })
    expect(itemIdentity(item, 'k-early', 999)).toEqual({ keyframeNumber: 1, timeMs: 0 })
  })

  it('gives the playhead time when the target is no keyframe', () => {
    const { item } = fixture()
    expect(itemIdentity(item, null, 1250)).toEqual({ keyframeNumber: null, timeMs: 1250 })
  })
})

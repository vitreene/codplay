import { describe, expect, it } from 'vitest'
import { runCommand } from '../../src/app/commands/facade'
import { itemDisplayLabel } from '../../src/app/commands/item-label'
import type { EditorScene } from '../../src/app/commands/types'

/** One text item, with its own contents and no label. */
function scene(): EditorScene {
  return {
    id: 'label',
    meta: { title: 'Label', durationMs: 1000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{ id: 'item', type: 'text', parentId: null, order: 'a', visible: true, contentId: 'content', initialDecorId: 'first', keyframes: [] }],
    contents: { content: { id: 'content', type: 'text', text: 'Mon texte' } },
    decors: { first: { id: 'first' } },
    zones: {},
    markerTracks: {},
  }
}

describe('setItemLabel: the name of an item', () => {
  it('names the item, which the display then shows, and trims what it is given', () => {
    const named = runCommand(scene(), { name: 'setItemLabel', args: { itemId: 'item', label: '  Titre  ' } })
    expect(named.items[0]!.label).toBe('Titre')
    expect(itemDisplayLabel(named.items[0]!, named.contents)).toBe('Titre')
  })

  it('returns to the name derived from the contents when the label is blank, keeping no empty label', () => {
    const named = runCommand(scene(), { name: 'setItemLabel', args: { itemId: 'item', label: 'Titre' } })
    const unnamed = runCommand(named, { name: 'setItemLabel', args: { itemId: 'item', label: ' ' } })
    expect(unnamed.items[0]).not.toHaveProperty('label')
    expect(itemDisplayLabel(unnamed.items[0]!, unnamed.contents)).toBe('Mon texte')
  })

  it('changes nothing when the name is the same, and fails for an unknown item', () => {
    const start = scene()
    expect(runCommand(start, { name: 'setItemLabel', args: { itemId: 'item', label: '' } })).toBe(start)
    expect(() => runCommand(start, { name: 'setItemLabel', args: { itemId: 'missing', label: 'x' } })).toThrow()
  })
})

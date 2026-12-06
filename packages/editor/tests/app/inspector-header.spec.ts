/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest'
import { render } from 'remix/component/test'
import { jsx } from 'remix/component/jsx-runtime'
import { InspectorHeader } from '../../src/app/layout/decor-inspector/inspector-header'
import type { InspectorHeader as InspectorHeaderState } from '../../src/app/layout/decor-inspector/decor-inspector-state'
import type { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'

/** The header of one item named `label` (empty: derived), as the inspector state gives it. */
function itemHeader(itemId: string, label: string): InspectorHeaderState {
  return { icon: 'block', title: label === '' ? 'bloc' : label, rename: { itemId, label, placeholder: label === '' ? 'bloc' : label } }
}

describe('inspector header: the name of the item is a field', () => {
  /** Mounts the header with an actions double that records the names written. */
  function mount(header: InspectorHeaderState) {
    const written: Array<{ itemId: string; label: string }> = []
    const actions = { setItemLabel: (args: { itemId: string; label: string }) => written.push(args) } as unknown as EditorActionsFacade
    const view = render(jsx(InspectorHeader, { header, actions }))
    view.root.flush()
    /** The inspector renders the header again, for any change of the controller (a seek, a selection). */
    const rerender = (next: InspectorHeaderState) => {
      view.root.render(jsx(InspectorHeader, { header: next, actions }))
      view.root.flush()
    }
    const input = () => view.container.querySelector<HTMLInputElement>('#editor-inspector-title')!
    /** Types as the author does: the value changes, then `input` is dispatched. */
    const type = (text: string) => {
      input().value = text
      input().dispatchEvent(new Event('input', { bubbles: true }))
      view.root.flush()
    }
    return { view, written, input, type, rerender }
  }

  it('shows the name and the glyph only: no type label, no framed button', () => {
    const { view, input } = mount(itemHeader('card', 'Card 1'))
    expect(input().value).toBe('Card 1')
    expect(view.container.textContent).not.toContain('Bloc')
    expect(view.container.querySelector('.editor-inspector-header__glyph svg')).not.toBeNull()
    view.cleanup()
  })

  it('keeps what is typed, which a render does not replace with the name of the document, and writes it when the field is left', () => {
    const { view, written, input, type } = mount(itemHeader('card', 'Card 1'))
    type('Carte rouge')
    expect(input().value).toBe('Carte rouge')
    expect(written).toEqual([])
    input().dispatchEvent(new Event('change', { bubbles: true }))
    expect(written).toEqual([{ itemId: 'card', label: 'Carte rouge' }])
    view.cleanup()
  })

  it('keeps what is typed when the inspector renders the header again, and writes it to its own item', () => {
    const { view, written, input, type, rerender } = mount(itemHeader('card', 'Card 1'))
    type('Carte rouge')
    rerender(itemHeader('card', 'Card 1'))
    expect(input().value).toBe('Carte rouge')
    // The selection moved to another item before the field was left: the name is still the first one's.
    rerender(itemHeader('badge', 'Badge'))
    expect(input().value).toBe('Badge')
    input().dispatchEvent(new Event('change', { bubbles: true }))
    expect(written).toEqual([{ itemId: 'card', label: 'Carte rouge' }])
    view.cleanup()
  })

  it('writes the name once, to the item it was typed for', () => {
    const { view, written, input, type } = mount(itemHeader('card', 'Card 1'))
    type('Carte rouge')
    input().dispatchEvent(new Event('change', { bubbles: true }))
    input().dispatchEvent(new Event('change', { bubbles: true }))
    expect(written).toHaveLength(1)
    view.cleanup()
  })

  it('leaves the name as it was on Escape: nothing is written', () => {
    const { view, written, input, type } = mount(itemHeader('card', 'Card 1'))
    type('Brouillon')
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    view.root.flush()
    input().dispatchEvent(new Event('change', { bubbles: true }))
    expect(written).toEqual([])
    expect(input().value).toBe('Card 1')
    view.cleanup()
  })

  it('tells the scene and a selection without making them a field', () => {
    const { view } = mount({ icon: 'capsule', title: 'Scène', subtitle: 'Démo' })
    expect(view.container.querySelector('input')).toBeNull()
    expect(view.container.querySelector('#editor-inspector-title')?.textContent).toBe('Scène')
    view.cleanup()
  })
})

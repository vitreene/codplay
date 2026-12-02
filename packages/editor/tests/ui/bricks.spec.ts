/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest'
import { render } from 'remix/component/test'
import { jsx } from 'remix/component/jsx-runtime'
import { IconButton, TabStrip, Tile } from '../../src/ui/bricks'
import { createTabStrip } from '../../src/ui/tab-strip'
import { createTile, setTileActive } from '../../src/ui/tile'

describe('tab strip', () => {
  const tabs = [{ id: 'grid', label: 'Grille', icon: 'grid' as const }, { id: 'timing', label: 'Lecture' }]

  it('draws each tab as a picto over its label and marks the active one for assistive tools', () => {
    const strip = createTabStrip(tabs, 'timing', () => {})
    const [grid, timing] = [...strip.querySelectorAll<HTMLButtonElement>('.ui-tab')]
    expect(strip.getAttribute('role')).toBe('tablist')
    expect(grid!.querySelector('.ui-tab__icon svg')).not.toBeNull()
    expect(grid!.querySelector('.ui-tab__label')?.textContent).toBe('Grille')
    expect(timing!.querySelector('.ui-tab__icon')).toBeNull()
    expect(timing!.classList.contains('ui-tab--active')).toBe(true)
    expect(grid!.getAttribute('aria-selected')).toBe('false')
    expect(timing!.getAttribute('aria-selected')).toBe('true')
  })

  it('tells which tab was chosen', () => {
    const chosen: string[] = []
    const strip = createTabStrip(tabs, 'grid', (id) => chosen.push(id))
    strip.querySelectorAll<HTMLButtonElement>('.ui-tab')[1]!.click()
    expect(chosen).toEqual(['timing'])
  })
})

describe('tile', () => {
  it('draws a picto over a label, titled by its label unless given a title', () => {
    const tile = createTile({ label: 'Couvrir', icon: 'fit-cover' }, () => {})
    expect(tile.querySelector('.ui-tile__icon svg')).not.toBeNull()
    expect(tile.querySelector('.ui-tile__label')?.textContent).toBe('Couvrir')
    expect(tile.title).toBe('Couvrir')
    expect(createTile({ label: 'Grille', icon: 'grid', title: 'Cases en lignes et colonnes' }, () => {}).title).toBe('Cases en lignes et colonnes')
  })

  it('calls back on click and shows whether it is the chosen one', () => {
    let clicks = 0
    const tile = createTile({ label: 'Grille', icon: 'grid' }, () => { clicks += 1 })
    tile.click()
    expect(clicks).toBe(1)
    setTileActive(tile, true)
    expect(tile.classList.contains('ui-tile--active')).toBe(true)
    expect(tile.getAttribute('aria-pressed')).toBe('true')
    setTileActive(tile, false)
    expect(tile.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('Remix bricks', () => {
  /** Mounts one brick and returns its container. */
  function mount(element: ReturnType<typeof jsx>) {
    const view = render(element)
    view.root.flush()
    return view
  }

  it('an icon button is named by its label, shows its picto and reports a press', () => {
    const pressed: string[] = []
    const view = mount(jsx(IconButton, { id: 'b', label: 'Annuler', icon: 'undo', onPress: () => pressed.push('b') }))
    const button = view.container.querySelector<HTMLButtonElement>('#b')!
    expect(button.getAttribute('aria-label')).toBe('Annuler')
    expect(button.title).toBe('Annuler')
    expect(button.querySelector('svg')).not.toBeNull()
    expect(button.hasAttribute('aria-pressed')).toBe(false)
    button.click()
    expect(pressed).toEqual(['b'])
    view.cleanup()
  })

  it('a disabled tile does not report a press, and its title carries the reason', () => {
    const pressed: string[] = []
    const view = mount(jsx(Tile, { id: 't', label: 'Bloc', icon: 'square', title: 'Charger une scène', disabled: true, onPress: () => pressed.push('t') }))
    const tile = view.container.querySelector<HTMLButtonElement>('#t')!
    tile.click()
    expect(pressed).toEqual([])
    expect(tile.title).toBe('Charger une scène')
    expect(tile.querySelector('.ui-tile__label')?.textContent).toBe('Bloc')
    view.cleanup()
  })

  it('a tab strip marks the active tab, links tabs to their panels and tells which was chosen', () => {
    const chosen: string[] = []
    const tabs = [{ id: 'a', label: 'A', icon: 'grid' as const }, { id: 'b', label: 'B' }]
    const view = mount(jsx(TabStrip, { tabs, active: 'b', label: 'Test', tabIdPrefix: 'tab', panelIdPrefix: 'panel', onSelect: (id: string) => chosen.push(id) }))
    const [first, second] = [...view.container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    expect([first!.id, first!.getAttribute('aria-controls')]).toEqual(['tab-a', 'panel-a'])
    expect([first!.getAttribute('aria-selected'), second!.getAttribute('aria-selected')]).toEqual(['false', 'true'])
    expect(second!.classList.contains('ui-tab--active')).toBe(true)
    first!.click()
    expect(chosen).toEqual(['a'])
    view.cleanup()
  })
})

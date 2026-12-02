/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest'
import { createDropdownField, createSegmentedField, createSliderField } from '../../src/ui/fields'
import { createTile, setTileActive } from '../../src/ui/tile'

describe('choice among a few options', () => {
  const options = [{ value: 'a', label: 'A', title: 'First' }, { value: 'b', label: 'B' }]

  it('lists the options as underlined words in a named group, the chosen one pressed', () => {
    const field = createSegmentedField({ label: 'Choix', options, selected: 'b', onSelect: () => {} })
    const group = field.querySelector('[role="group"]')!
    expect(group.classList.contains('ui-choice')).toBe(true)
    expect(group.getAttribute('aria-label')).toBe('Choix')
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('.ui-choice__option')]
    expect(buttons.map((button) => [button.textContent, button.getAttribute('aria-pressed'), button.title])).toEqual([['A', 'false', 'First'], ['B', 'true', '']])
  })

  it('tells which option was chosen', () => {
    const chosen: string[] = []
    const field = createSegmentedField({ label: 'Choix', options, selected: 'a', onSelect: (value) => chosen.push(value) })
    field.querySelector<HTMLButtonElement>('[data-value="b"]')!.click()
    expect(chosen).toEqual(['b'])
  })
})

describe('slider field', () => {
  it('shows its value in a pill, with its unit, and fills the track as a share of the range', () => {
    const field = createSliderField({ label: 'Durée', ariaLabel: 'Durée (ms)', unit: 'ms', value: 250, min: 0, max: 1000, step: 50, onCommit: () => {} })
    const range = field.querySelector<HTMLInputElement>('input[type="range"]')!
    expect(range.getAttribute('aria-label')).toBe('Durée (ms)')
    expect(field.querySelector('.ui-pill')!.textContent).toBe('250 ms')
    expect(Number(range.style.getPropertyValue('--fill'))).toBeCloseTo(0.25, 6)
  })

  it('follows the thumb while it moves and commits once, when it is released', () => {
    const committed: number[] = []
    const field = createSliderField({ label: 'Lignes', value: 2, min: 1, max: 8, step: 1, onCommit: (value) => committed.push(value) })
    const range = field.querySelector<HTMLInputElement>('input[type="range"]')!
    range.value = '5'
    range.dispatchEvent(new Event('input'))
    expect(field.querySelector('.ui-pill')!.textContent).toBe('5')
    expect(committed).toEqual([])
    range.dispatchEvent(new Event('change'))
    expect(committed).toEqual([5])
  })
})

describe('dropdown field', () => {
  it('shows its label over a dropdown with a chevron, and tells the choice', () => {
    const chosen: string[] = []
    const field = createDropdownField({ label: 'Entrée', ariaLabel: 'Transition d’entrée', options: [{ value: '', label: 'Par défaut' }, { value: 'fade', label: 'Fondu' }], selected: '', onSelect: (value) => chosen.push(value) })
    const select = field.querySelector<HTMLSelectElement>('select')!
    expect(select.getAttribute('aria-label')).toBe('Transition d’entrée')
    expect(field.querySelector('.ui-select__chevron svg')).not.toBeNull()
    select.value = 'fade'
    select.dispatchEvent(new Event('change'))
    expect(chosen).toEqual(['fade'])
  })
})

describe('tile of a grid', () => {
  it('draws a picto over a label, the chosen one marked for assistive tools', () => {
    const tile = createTile({ label: 'Grille', icon: 'capsule' }, () => {})
    expect(tile.querySelector('.ui-tile__icon svg')).not.toBeNull()
    expect(tile.querySelector('.ui-tile__label')?.textContent).toBe('Grille')
    setTileActive(tile, true)
    expect(tile.classList.contains('ui-tile--active')).toBe(true)
    expect(tile.getAttribute('aria-pressed')).toBe('true')
  })
})

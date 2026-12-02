/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import type { CapsuleDef } from '../../src/app/commands/types'
import { mountCapsuleDefinitionEditor } from '../../src/capsule-editor/mount'

afterEach(() => { document.body.replaceChildren() })

/** Mounts the capsule editor on a capsule of its own, recording the patches the author makes. */
function mount(capsule: CapsuleDef) {
  const host = document.createElement('div')
  document.body.append(host)
  const patches: Array<Partial<CapsuleDef>> = []
  const editor = mountCapsuleDefinitionEditor(host, () => ({ itemId: 'cap', capsule }), (_itemId, patch) => { patches.push(patch) }, () => {})
  editor.render()
  const tab = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('.ui-tab')].find((candidate) => candidate.textContent === label)!
  return { host, patches, editor, tab }
}

const GRILLE: CapsuleDef = { kind: 'grille', distribution: { mode: 'sequential' }, grid: { rows: 2, cols: 3 } }

describe('capsule editor — Grille and Lecture tabs', () => {
  it('offers the two tabs, the grid first, with the kind as one tile among six', () => {
    const { host, tab } = mount(GRILLE)
    expect([...host.querySelectorAll('.ui-tab')].map((candidate) => candidate.textContent)).toEqual(['Grille', 'Lecture'])
    expect(tab('Grille').classList.contains('ui-tab--active')).toBe(true)
    const tiles = [...host.querySelectorAll<HTMLButtonElement>('[data-capsule-kind]')]
    expect(tiles.map((tile) => tile.dataset.capsuleKind)).toEqual(['carousel', 'rangee', 'colonne', 'liste', 'grille', 'card'])
    expect(tiles.filter((tile) => tile.getAttribute('aria-pressed') === 'true').map((tile) => tile.dataset.capsuleKind)).toEqual(['grille'])
  })

  it('keeps the timing settings and the grid settings on their own tab', () => {
    const { host, tab } = mount(GRILLE)
    expect(host.querySelector('[aria-label="Lignes"], [aria-label="Colonnes"]')).not.toBeNull()
    expect(host.querySelector('[aria-label="Répartition"]')).toBeNull()
    tab('Lecture').click()
    expect(host.querySelector('[aria-label="Répartition"]')).not.toBeNull()
    expect(host.querySelector('[aria-label="Lignes"], [aria-label="Colonnes"]')).toBeNull()
    expect(host.querySelector('.capsule-editor__label')).toBeNull()
  })

  it('stays on the chosen tab when the controls are drawn again', () => {
    const { editor, tab } = mount(GRILLE)
    tab('Lecture').click()
    editor.render()
    expect(tab('Lecture').classList.contains('ui-tab--active')).toBe(true)
  })

  it('patches the kind of the capsule when its tile is chosen', () => {
    const { host, patches } = mount(GRILLE)
    host.querySelector<HTMLButtonElement>('[data-capsule-kind="rangee"]')!.click()
    expect(patches).toHaveLength(1)
    expect(patches[0]).toMatchObject({ kind: 'rangee' })
  })

  it('titles the sections of each tab as the canvases do', () => {
    const { host, tab } = mount(GRILLE)
    const titles = () => [...host.querySelectorAll('.ui-section-title')].map((title) => title.textContent)
    expect(titles()).toEqual(['Type', 'Grille'])
    tab('Lecture').click()
    expect(titles()).toEqual(['Affichage du contenu', 'Transitions'])
  })

  it('sets the tracks and the gutters with sliders that show their value in a pill, committed when released', () => {
    const { host, patches } = mount({ ...GRILLE, grid: { rows: 2, cols: 3, gap: { row: 1, col: 1 } } })
    const slider = host.querySelector<HTMLInputElement>('input[type="range"][aria-label="Lignes"]')!
    expect([slider.min, slider.max, slider.value]).toEqual(['1', '32', '2'])
    expect(slider.parentElement!.querySelector('.ui-pill')!.textContent).toBe('2')
    slider.value = '5'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    expect(slider.parentElement!.querySelector('.ui-pill')!.textContent).toBe('5')
    expect(patches).toHaveLength(0)
    slider.dispatchEvent(new Event('change', { bubbles: true }))
    expect(patches[0]).toMatchObject({ grid: { rows: 5, cols: 3, gap: { row: 1, col: 1 } } })
    expect(['Colonnes', 'Gouttière horizontale', 'Gouttière verticale'].every((label) => host.querySelector(`[aria-label="${label}"]`) !== null)).toBe(true)
  })

  it('offers the way to divide the time as underlined options, each with its hint', () => {
    const { host, tab } = mount(GRILLE)
    tab('Lecture').click()
    const options = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Répartition"] .ui-choice__option')]
    expect(options.map((option) => [option.textContent, option.getAttribute('aria-pressed')])).toEqual([['L’un après l’autre', 'true'], ['Décalé', 'false']])
    expect(options.every((option) => (option.title ?? '') !== '')).toBe(true)
  })

  it('does not repeat the grid in the panel: it shows on the capsule in the scene', () => {
    const { host } = mount(GRILLE)
    expect(host.querySelector('.capsule-editor__grid-preview')).toBeNull()
    expect(host.querySelector('[role="img"]')).toBeNull()
  })
})


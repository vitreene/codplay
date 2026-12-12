import { describe, expect, it } from 'vitest'
import { zoneOverlayState, type ZoneOverlayInputs } from '../../src/app/bridges/decor-edit/zone-overlay-state'

/** Nothing asks for the zones: the inputs from which each case departs. */
const BASE: ZoneOverlayInputs = {
  toolsOff: false, tracing: false, blockMovePreview: false, authoringMode: null, zonesVisible: false,
  hideZonesInBlockMode: false, capsuleGridEditing: false, hasZoneSurface: true, finePlacementGrid: true, onCapsule: false,
}
const HIDDEN = { grid: false, zones: false, labels: false }
const SHOWN = { grid: true, zones: true, labels: true }

/** What the zone overlay shows for each situation, and whether it answers the pointer. */
describe('the zone overlay, by situation', () => {
  const cases: ReadonlyArray<readonly [string, Partial<ZoneOverlayInputs>, Readonly<{ grid: boolean; zones: boolean; labels: boolean }>, boolean]> = [
    ['nothing asks for it', {}, HIDDEN, false],
    ['the author shows the zones', { zonesVisible: true }, SHOWN, false],
    ['the zone tool is in use', { authoringMode: 'zone' }, SHOWN, false],
    ['the settings panel edits the grid', { capsuleGridEditing: true }, SHOWN, false],
    ['the surface has no zone grid', { zonesVisible: true, hasZoneSurface: false }, HIDDEN, false],
    ['the block tool hides the zones the author showed', { authoringMode: 'block', zonesVisible: true, hideZonesInBlockMode: true }, HIDDEN, true],
    ['the block tool shows them when it does not hide them', { authoringMode: 'block', zonesVisible: true }, SHOWN, true],
    ['a block moves on the fine root grid: its tracks are the targets, the zones and labels step aside', { authoringMode: 'block', blockMovePreview: true }, { grid: true, zones: false, labels: false }, true],
    ['a block moves in a capsule: its cells are the targets, with its zones', { authoringMode: 'block', blockMovePreview: true, finePlacementGrid: false, onCapsule: true }, SHOWN, true],
    ['a block moves on a coarse root grid: the zones show, no grid', { authoringMode: 'block', blockMovePreview: true, finePlacementGrid: false }, { grid: false, zones: true, labels: true }, true],
    ['a block moves although the block tool hides the zones: the move shows them', { authoringMode: 'block', blockMovePreview: true, hideZonesInBlockMode: true }, { grid: true, zones: false, labels: false }, true],
    ['the editing tools are off: nothing shows and nothing answers', { zonesVisible: true, toolsOff: true }, HIDDEN, true],
    ['an item is being traced: the zones show as asked, the overlay does not answer', { zonesVisible: true, tracing: true }, SHOWN, true],
  ]

  it.each(cases)('%s', (_name, change, parts, inert) => {
    const state = zoneOverlayState({ ...BASE, ...change })
    expect({ grid: state.grid, zones: state.zones, labels: state.labels }).toEqual(parts)
    expect(state.inert).toBe(inert)
  })
})

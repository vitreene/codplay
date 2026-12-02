import { CAPSULE_TYPE } from '@codplay/capsule-automation'
import type { CapsuleDef, CapsuleKind } from '../app/commands/types'
import { CAPSULE_GRID_PREVIEW_VISIBLE, CAPSULE_GUTTER_STEP } from '../app/config/capsule-defaults'
import { effectiveCapsuleGrid, isManualCapsuleType } from './capsule-grid'
import { capsuleGridPreview, type CapsuleSize } from './capsule-grid-preview'
import { CAPSULE_KIND_LABELS, capsuleKindPlacesByRank, COLUMN_CAPSULE_KIND, EDITOR_CAPSULE_KINDS, isLineCapsuleKind } from './capsule-kinds'
import { capsuleKindPatch } from './capsule-timing-rules'
import { createCapsuleTimingSection } from './timing-section'
import type { IconName } from '../ui/icons'
import { createTabStrip } from '../ui/tab-strip'
import { createTile, setTileActive } from '../ui/tile'
import { createPanelBody, createSection, createSliderField } from '../ui/fields'
import { iconSvg } from '../ui/icons'
import './capsule-editor.css'

export type CapsuleEditorSelection = Readonly<{
  itemId: string
  capsule: CapsuleDef
  /** Size of the capsule on stage; absent when it is not rendered. */
  size?: CapsuleSize
}>

export type CapsuleDefinitionEditorHandle = Readonly<{
  render(): void
  setDisabled(disabled: boolean): void
  destroy(): void
}>

/** The picto of each kind, on its tile. */
const CAPSULE_KIND_ICONS: Record<CapsuleKind, IconName> = {
  [CAPSULE_TYPE.carousel]: 'carousel',
  [CAPSULE_TYPE.rangee]: 'row',
  [COLUMN_CAPSULE_KIND]: 'column',
  [CAPSULE_TYPE.liste]: 'lines',
  [CAPSULE_TYPE.grille]: 'capsule',
  [CAPSULE_TYPE.card]: 'card',
}

type CapsuleTab = 'grid' | 'timing'

const CAPSULE_TABS = [
  { id: 'grid', label: 'Grille', icon: 'capsule' },
  { id: 'timing', label: 'Lecture', icon: 'play' },
] as const

/** Tracks a grid may have, and the widest gutter its slider offers (cqw); a stored gutter beyond it stays reachable. */
const MAX_TRACKS = 32
const MAX_GUTTER = 10

/** Mounts controls for the selected capsule's static CapsuleDef in the existing Decor region. */
export function mountCapsuleDefinitionEditor(
  container: HTMLElement,
  getSelection: () => CapsuleEditorSelection | null,
  onPatch: (itemId: string, patch: Partial<CapsuleDef>) => void,
  onPlaceAutomatically: (itemId: string) => void,
): CapsuleDefinitionEditorHandle {
  const fieldset = document.createElement('fieldset')
  fieldset.className = 'capsule-editor'
  fieldset.id = 'capsule-definition-editor'
  container.appendChild(fieldset)
  let disabled = false
  let tab: CapsuleTab = 'grid'

  /** Rebuilds the capsule controls from the document-owned definition. */
  function render(): void {
    const selected = getSelection()
    container.hidden = selected === null
    if (selected === null) {
      fieldset.replaceChildren()
      return
    }

    const { itemId, capsule, size } = selected
    fieldset.disabled = disabled
    fieldset.replaceChildren(createTabStrip(CAPSULE_TABS, tab, (id) => {
      tab = id as CapsuleTab
      render()
    }))

    if (tab === 'timing') {
      fieldset.appendChild(createPanelBody(createCapsuleTimingSection(capsule, (patch) => onPatch(itemId, patch))))
      return
    }

    fieldset.appendChild(createPanelBody([createKindSection(itemId, capsule), ...createGridSection(itemId, capsule, size)]))
  }

  /** The kind is a choice among six tiles: its picto over its name, the chosen one marked. */
  function createKindSection(itemId: string, capsule: CapsuleDef): HTMLElement {
    const kinds = document.createElement('div')
    kinds.className = 'capsule-editor__kinds ui-tile-grid'
    kinds.setAttribute('role', 'group')
    kinds.setAttribute('aria-label', 'Type de capsule')
    for (const capsuleKind of EDITOR_CAPSULE_KINDS) {
      const tile = createTile({ label: CAPSULE_KIND_LABELS[capsuleKind], icon: CAPSULE_KIND_ICONS[capsuleKind] }, () => {
        onPatch(itemId, capsuleKindPatch(capsule, capsuleKind))
      })
      tile.dataset.capsuleKind = capsuleKind
      setTileActive(tile, capsuleKind === capsule.kind)
      kinds.appendChild(tile)
    }
    return createSection('Type', [kinds])
  }

  /** What shapes the grid: its preview, its tracks and gutters, and the return to the automatic places. */
  function createGridSection(itemId: string, capsule: CapsuleDef, size: CapsuleSize | undefined): HTMLElement[] {
    const kind = capsule.kind
    const grid = effectiveCapsuleGrid(kind, capsule.grid)
    const controls: HTMLElement[] = []

    if (isManualCapsuleType(kind)) {
      if (CAPSULE_GRID_PREVIEW_VISIBLE) {
        const preview = document.createElement('div')
        preview.className = 'capsule-editor__grid-preview'
        preview.setAttribute('role', 'img')
        preview.setAttribute('aria-label', `Grille de ${grid.rows} lignes et ${grid.cols} colonnes`)
        const { aspectRatio, layers } = capsuleGridPreview(grid, size)
        preview.style.aspectRatio = aspectRatio
        preview.style.backgroundImage = layers.join(', ')
        controls.push(preview)
      }

      const rowGap = grid.gap?.row ?? 0
      const colGap = grid.gap?.col ?? 0
      const gutter = (label: string, value: number, patch: (gap: number) => NonNullable<CapsuleDef['grid']>['gap']) => createSliderField({
        label, value, min: 0, max: Math.max(MAX_GUTTER, value), step: CAPSULE_GUTTER_STEP,
        onCommit: (gap) => onPatch(itemId, { grid: gridPatch(capsule, { gap: patch(gap) }) }),
      })
      const tracks = (label: string, axis: 'rows' | 'cols') => createSliderField({
        label, value: grid[axis], min: 1, max: Math.max(MAX_TRACKS, grid[axis]), step: 1,
        onCommit: (count) => onPatch(itemId, { grid: gridPatch(capsule, { [axis]: count }) }),
      })
      // A row counts its cells on `cols`, a column on `rows`; its gutter runs along the line.
      if (isLineCapsuleKind(kind)) {
        const axis = kind === CAPSULE_TYPE.rangee ? 'cols' : 'rows'
        controls.push(tracks('Cases', axis))
        controls.push(axis === 'cols' ? gutter('Gouttière', colGap, (col) => ({ row: rowGap, col })) : gutter('Gouttière', rowGap, (row) => ({ row, col: colGap })))
      } else {
        controls.push(tracks('Lignes', 'rows'), tracks('Colonnes', 'cols'))
        if (grid.rows <= MAX_TRACKS && grid.cols <= MAX_TRACKS) {
          controls.push(gutter('Gouttière horizontale', colGap, (col) => ({ row: rowGap, col })), gutter('Gouttière verticale', rowGap, (row) => ({ row, col: colGap })))
        }
      }
    }

    if (capsuleKindPlacesByRank(kind)) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'ui-outline-button'
      button.innerHTML = `${iconSvg('refresh')}Replacer automatiquement`
      button.title = 'Retire les cases choisies : chaque élément reprend la case de son ordre'
      button.addEventListener('click', () => onPlaceAutomatically(itemId))
      controls.push(button)
    }
    return controls.length === 0 ? [] : [createSection('Grille', controls)]
  }

  /** Applies a one-track change with the capsule's current dimensions and gaps. */
  function gridPatch(capsule: CapsuleDef, change: Partial<NonNullable<CapsuleDef['grid']>>): NonNullable<CapsuleDef['grid']> {
    const current = effectiveCapsuleGrid(capsule.kind, capsule.grid)
    const next = { ...current, ...change }
    if (next.rows > MAX_TRACKS || next.cols > MAX_TRACKS) return { rows: next.rows, cols: next.cols }
    const gap = next.gap
    return gap === undefined || gap.row === 0 && gap.col === 0
      ? { rows: next.rows, cols: next.cols }
      : { rows: next.rows, cols: next.cols, gap }
  }

  render()
  return {
    render,
    setDisabled(value): void {
      disabled = value
      fieldset.disabled = value
    },
    destroy(): void {
      fieldset.remove()
    },
  }
}

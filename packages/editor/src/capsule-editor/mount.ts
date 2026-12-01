import { CAPSULE_TYPE } from '@codplay/capsule-automation'
import type { CapsuleDef, CapsuleKind } from '../app/commands/types'
import { CAPSULE_GUTTER_STEP } from '../app/config/capsule-defaults'
import { effectiveCapsuleGrid, isManualCapsuleType } from './capsule-grid'
import { capsuleGridPreview, type CapsuleSize } from './capsule-grid-preview'
import { capsuleKindPlacesByRank, COLUMN_CAPSULE_KIND, EDITOR_CAPSULE_KINDS, isLineCapsuleKind } from './capsule-kinds'
import { capsuleKindPatch } from './capsule-timing-rules'
import { createCapsuleTimingSection } from './timing-section'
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

const CAPSULE_KIND_LABELS: Record<CapsuleKind, string> = {
  [CAPSULE_TYPE.carousel]: 'Carrousel',
  [CAPSULE_TYPE.rangee]: 'Rangée',
  [COLUMN_CAPSULE_KIND]: 'Colonne',
  [CAPSULE_TYPE.liste]: 'Liste',
  [CAPSULE_TYPE.grille]: 'Grille',
  [CAPSULE_TYPE.card]: 'Carte',
}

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
    const kind = capsule.kind
    const grid = effectiveCapsuleGrid(kind, capsule.grid)
    fieldset.replaceChildren()

    const legend = document.createElement('legend')
    legend.id = 'capsule-editor-title'
    legend.textContent = 'Capsule'
    fieldset.appendChild(legend)

    const kindLabel = document.createElement('label')
    kindLabel.className = 'capsule-editor__field'
    kindLabel.textContent = 'Type de capsule'
    const kindSelect = document.createElement('select')
    kindSelect.id = 'capsule-editor-kind'
    kindSelect.setAttribute('aria-label', 'Type de capsule')
    for (const capsuleKind of EDITOR_CAPSULE_KINDS) {
      const option = document.createElement('option')
      option.value = capsuleKind
      option.textContent = CAPSULE_KIND_LABELS[capsuleKind]
      option.selected = capsuleKind === kind
      kindSelect.appendChild(option)
    }
    kindSelect.addEventListener('change', () => {
      onPatch(itemId, capsuleKindPatch(capsule, kindSelect.value as CapsuleKind))
    })
    kindLabel.appendChild(kindSelect)
    fieldset.appendChild(kindLabel)
    fieldset.append(...createCapsuleTimingSection(capsule, (patch) => onPatch(itemId, patch)))

    if (capsuleKindPlacesByRank(kind)) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'capsule-editor__control-button'
      button.textContent = 'Replacer automatiquement'
      button.title = 'Retire les cases choisies : chaque élément reprend la case de son ordre'
      button.addEventListener('click', () => onPlaceAutomatically(itemId))
      fieldset.appendChild(button)
    }

    if (!isManualCapsuleType(kind)) return

    const gridLabel = document.createElement('p')
    gridLabel.className = 'capsule-editor__label'
    gridLabel.textContent = 'Grille'
    fieldset.appendChild(gridLabel)

    const preview = document.createElement('div')
    preview.className = 'capsule-editor__grid-preview'
    preview.setAttribute('role', 'img')
    preview.setAttribute('aria-label', `Grille de ${grid.rows} lignes et ${grid.cols} colonnes`)
    const { aspectRatio, layers } = capsuleGridPreview(grid, size)
    preview.style.aspectRatio = aspectRatio
    preview.style.backgroundImage = layers.join(', ')
    fieldset.appendChild(preview)

    // A row counts its cells on `cols`, a column on `rows`; its gutter runs along the line.
    if (isLineCapsuleKind(kind)) {
      const axis = kind === CAPSULE_TYPE.rangee ? 'cols' : 'rows'
      fieldset.appendChild(createTrackControl('Cases', grid[axis], (cells) => {
        onPatch(itemId, { grid: gridPatch(capsule, { [axis]: cells }) })
      }))
      const rowGap = grid.gap?.row ?? 0
      const colGap = grid.gap?.col ?? 0
      fieldset.appendChild(createGapControl('Gouttière', axis === 'cols' ? colGap : rowGap, (value) => {
        const gap = axis === 'cols' ? { row: rowGap, col: value } : { row: value, col: colGap }
        onPatch(itemId, { grid: gridPatch(capsule, { gap }) })
      }))
      return
    }

    fieldset.appendChild(createTrackControl('Lignes', grid.rows, (rows) => {
      onPatch(itemId, { grid: gridPatch(capsule, { rows }) })
    }))
    fieldset.appendChild(createTrackControl('Colonnes', grid.cols, (cols) => {
      onPatch(itemId, { grid: gridPatch(capsule, { cols }) })
    }))

    if (grid.rows <= 32 && grid.cols <= 32) {
      const rowGap = grid.gap?.row ?? 0
      const colGap = grid.gap?.col ?? 0
      fieldset.appendChild(createGapControl('Gouttière verticale', rowGap, (value) => {
        onPatch(itemId, { grid: gridPatch(capsule, { gap: { row: value, col: colGap } }) })
      }))
      fieldset.appendChild(createGapControl('Gouttière horizontale', colGap, (value) => {
        onPatch(itemId, { grid: gridPatch(capsule, { gap: { row: rowGap, col: value } }) })
      }))
    }
  }

  /** Applies a one-track change with the capsule's current dimensions and gaps. */
  function gridPatch(capsule: CapsuleDef, change: Partial<NonNullable<CapsuleDef['grid']>>): NonNullable<CapsuleDef['grid']> {
    const current = effectiveCapsuleGrid(capsule.kind, capsule.grid)
    const next = { ...current, ...change }
    if (next.rows > 32 || next.cols > 32) return { rows: next.rows, cols: next.cols }
    const gap = next.gap
    return gap === undefined || gap.row === 0 && gap.col === 0
      ? { rows: next.rows, cols: next.cols }
      : { rows: next.rows, cols: next.cols, gap }
  }

  /** Creates a row control with add/remove buttons and a direct track-count input. */
  function createTrackControl(label: string, initialValue: number, onChange: (value: number) => void): HTMLElement {
    const row = document.createElement('div')
    row.className = 'capsule-editor__field capsule-editor__track-field'
    const caption = document.createElement('span')
    caption.textContent = label
    row.appendChild(caption)
    const controls = document.createElement('span')
    controls.className = 'capsule-editor__stepper'
    const input = document.createElement('input')
    input.type = 'number'
    input.min = '1'
    input.step = '1'
    input.value = String(initialValue)
    input.setAttribute('aria-label', label)
    input.addEventListener('change', () => {
      const value = Math.max(1, Math.floor(Number(input.value)))
      if (Number.isFinite(value)) onChange(value)
    })
    controls.appendChild(createStepButton(`Retirer une piste : ${label.toLowerCase()}`, '−', () => {
      onChange(Math.max(1, initialValue - 1))
    }))
    controls.appendChild(input)
    controls.appendChild(createStepButton(`Ajouter une piste : ${label.toLowerCase()}`, '+', () => {
      onChange(initialValue + 1)
    }))
    row.appendChild(controls)
    return row
  }

  /** Creates a gutter field; the author edits a unitless number, stored in cqw. */
  function createGapControl(label: string, initialValue: number, onChange: (value: number) => void): HTMLElement {
    const row = document.createElement('label')
    row.className = 'capsule-editor__field'
    row.textContent = label
    const input = document.createElement('input')
    input.className = 'capsule-editor__number-field'
    input.type = 'number'
    input.min = '0'
    input.step = String(CAPSULE_GUTTER_STEP)
    input.value = String(initialValue)
    input.setAttribute('aria-label', label)
    input.addEventListener('change', () => {
      const value = Number(input.value)
      if (Number.isFinite(value) && value >= 0) onChange(value)
    })
    row.appendChild(input)
    return row
  }

  /** Creates one compact button used to add or remove a grid track. */
  function createStepButton(label: string, text: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = text
    button.setAttribute('aria-label', label)
    button.title = label
    button.addEventListener('click', onClick)
    return button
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

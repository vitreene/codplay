import type { DecorEditorController } from './controller'
import type { ActionField, InfoField, ItemAnimationField, PanelField, PanelId, ZonePlacementField } from './palette-panel'
import { findPanel } from './palette-panel'
import { cssColorAlpha, cssColorToHex, hexToCssOklch } from './color-adapter'
import { formatNumberForCssProperty, parseNumberFromCssValue } from './css-value-format'
import { buildPatchFromPath } from './path-patch'
import { mergePatch } from './merge'
import { iconSvg } from '../ui/icons'
import { formatModifiedCount, formatPosition } from './identity-view'
import { FONT_FAMILIES } from './fonts/font-catalogue'
import { createFontPicker } from './fonts/font-picker'
import { createTabStrip } from '../ui/tab-strip'
import { createTile, setTileActive } from '../ui/tile'

// ─── Palette container ────────────────────────────────────────────────────────
//
// Couche de RENDU — dupliquable/adaptable sans toucher au contrat (domaine,
// machine, contrôleur). Voir `specs/editor-v2-integration-spec.md`.

export interface DecorEditorPaletteHandle {
  element: HTMLElement
  render(): void
  destroy(): void
}

export function createDecorEditorPalette(controller: DecorEditorController): DecorEditorPaletteHandle {
  const el = document.createElement('div')
  el.classList.add('dedit-palette', 'dedit-palette--hidden')

  // Where the item is edited (keyframe or instant), and how many properties changed there.
  const position = document.createElement('div')
  position.classList.add('dedit-position')
  const where = document.createElement('span')
  where.classList.add('dedit-position__where')
  const modified = document.createElement('span')
  modified.classList.add('dedit-position__modified')
  position.append(where, modified)
  el.appendChild(position)

  const tabs = document.createElement('div')
  tabs.classList.add('dedit-tabs')
  el.appendChild(tabs)

  const panel = document.createElement('div')
  panel.classList.add('dedit-panel')
  el.appendChild(panel)

  // Rebuild uniquement quand la structure change (item, panneau actif, multi) —
  // sinon une mise à jour de valeurs recréerait les <input>, ce qui coupe le
  // picker couleur natif du navigateur en plein geste (voir retour utilisateur).
  let lastStructureKey = ''
  let currentUpdateValues: (() => void) | null = null

  function render(): void {
    const snapshot = controller.getSnapshot()
    const active = snapshot.value === 'active'
    el.classList.toggle('dedit-palette--hidden', !active)
    // Signal visuel « décor temporaire » (état live au playhead, pas encore un kf réel) — piloté
    // en donnée par `controller.isTemporary()` (`specs/editor-v2-integration-spec.md`),
    // le CSS (`dedit-palette--temporary`, fond plus clair) reste le seul endroit qui décide de la
    // présentation, jamais mêlé à la détection elle-même.
    el.classList.toggle('dedit-palette--temporary', controller.isTemporary())
    if (!active) return

    const config = controller.getPaletteConfig()
    const panelIds = controller.getPanelsForCurrentItems()
    const activePanelId = snapshot.context.activePanelId
    const multi = snapshot.context.items.length > 1
    const itemIds = snapshot.context.items.map(i => i.itemId).join(',')

    // The position follows the selection: one item, where it is edited; several, nothing.
    const [first] = snapshot.context.items
    const known = first?.identity
    position.hidden = known === undefined || multi
    if (first !== undefined && known !== undefined) {
      where.textContent = formatPosition(known, first.isTemporary === true)
      modified.textContent = formatModifiedCount(first.modifiedProperties.length)
    }

    const structureKey = `${itemIds}|${activePanelId}|${panelIds.join(',')}`
    if (structureKey !== lastStructureKey) {
      lastStructureKey = structureKey
      el.querySelector('.font-picker')?.remove()
      renderTabs(tabs, config, panelIds, activePanelId, id => controller.selectPanel(id))
      currentUpdateValues = renderActivePanel(panel, controller, config, activePanelId, multi)
    }
    // Toujours peupler les valeurs après (re)construction — sinon un champ garde
    // la valeur par défaut du navigateur jusqu'au prochain événement de la machine.
    currentUpdateValues?.()
  }

  const unsubscribe = controller.subscribe(() => render())

  return {
    element: el,
    render,
    destroy(): void {
      unsubscribe()
    },
  }
}

function renderTabs(
  container: HTMLElement,
  config: ReturnType<DecorEditorController['getPaletteConfig']>,
  panelIds: PanelId[],
  active: PanelId,
  onSelect: (panelId: PanelId) => void,
): void {
  const tabs = panelIds.flatMap(id => {
    const panelDef = findPanel(config, id)
    return panelDef ? [{ id, label: panelDef.label, icon: panelDef.icon }] : []
  })
  container.replaceChildren(createTabStrip(tabs, active, onSelect))
}

type FieldUpdater = () => void

/** Reconstruit la structure du panneau actif et retourne une fonction de mise à jour des valeurs seules. */
function renderActivePanel(
  container: HTMLElement,
  controller: DecorEditorController,
  config: ReturnType<DecorEditorController['getPaletteConfig']>,
  panelId: PanelId,
  multi: boolean,
): FieldUpdater {
  container.innerHTML = ''
  const panelDef = findPanel(config, panelId)
  if (!panelDef) return () => {}

  if (panelDef.kind === 'custom-code') {
    return renderCustomCodePanel(container, controller)
  }

  if (panelDef.kind === 'preset-list') {
    return renderPresetListPanel(container, controller)
  }

  // One group per section: its title, then its fields. A field without a section opens an untitled group.
  let section: string | undefined | null = null
  let group = container
  const groups: HTMLElement[] = []
  const needsPose = panelDef.needsPose === true
  const resetUpdaters: FieldUpdater[] = []
  const updates = panelDef.fields.map(field => {
    if (field.section !== section) {
      section = field.section
      group = document.createElement('section')
      group.classList.add('dedit-group')
      container.appendChild(group)
      groups.push(group)
      if (section !== undefined) {
        const heading = document.createElement('h3')
        heading.classList.add('ui-section-title', 'dedit-section')
        heading.textContent = section
        const resetPaths = 'sectionReset' in field ? field.sectionReset : undefined
        if (resetPaths === undefined) group.appendChild(heading)
        else {
          // The title, and at its right the RAZ of the section: it returns its values to inheritance.
          const head = document.createElement('div')
          head.classList.add('dedit-section-head')
          const reset = createResetButton(controller, resetPaths, needsPose, multi)
          head.append(heading, reset.button)
          group.appendChild(head)
          resetUpdaters.push(reset.update)
        }
      }
    }
    if (field.kind === 'zone-placement') return renderZonePlacementField(group, controller, field, multi)
    if (field.kind === 'info') return renderInfoField(group, controller, field)
    if (field.kind === 'item-animation') return renderItemAnimationField(group, controller, field, multi)
    return renderField(group, controller, needsPose ? { ...field, needsPose: true } : field, multi)
  })
  const actionUpdates = renderPanelActions(container, controller, panelDef.actions ?? [], needsPose, multi)
  return () => {
    updates.forEach(u => u())
    resetUpdaters.forEach(u => u())
    actionUpdates.forEach(u => u())
    // A section whose fields the palette does not offer here shows no title either.
    for (const each of groups) {
      const rows = [...each.querySelectorAll<HTMLElement>('.dedit-field')]
      each.hidden = rows.length > 0 && rows.every(row => row.hidden)
    }
  }
}

// ─── Generic field row (état mixte multi-sélection, marqueur d'écart) ──────────

function fieldRow(
  container: HTMLElement,
  label: string,
  path: string,
  multi: boolean,
  controller: DecorEditorController,
  buildControl: (control: HTMLElement) => FieldUpdater,
  showLabel = true,
): FieldUpdater {
  const row = document.createElement('div')
  row.classList.add('dedit-field')

  let labelEl: HTMLSpanElement | null = null
  if (showLabel) {
    labelEl = document.createElement('span')
    labelEl.classList.add('dedit-field__label')
    labelEl.textContent = label
    row.appendChild(labelEl)
  }

  const control = document.createElement('div')
  control.classList.add('dedit-field__control')
  row.dataset.decorPropertyPath = path
  control.dataset.decorPropertyPath = path
  row.appendChild(control)
  const updateControl = buildControl(control)

  // Contrôle « hériter » (contrat d’héritage) — discret, visible seulement s'il y a un écart
  // explicite sur cette propriété ; masqué en multi-sélection (contrat de multi-sélection).
  let stripBtn: HTMLButtonElement | null = null
  if (!multi) {
    stripBtn = document.createElement('button')
    stripBtn.type = 'button'
    stripBtn.classList.add('dedit-strip-btn', 'dedit-strip-btn--hidden')
    stripBtn.title = 'Hériter'
    stripBtn.textContent = '+'
    stripBtn.addEventListener('click', () => {
      controller.stripInherited(path)
      controller.notifyInteractionEnd()
    })
    row.appendChild(stripBtn)
  }

  container.appendChild(row)

  return () => {
    updateControl()
    const modified = controller.isPropertyModified(path)
    control.classList.toggle('dedit-field__control--modified', modified)
    // The amber dot after the label tells a value changed at this target.
    labelEl?.classList.toggle('dedit-field__label--modified', modified)
    if (stripBtn) stripBtn.classList.toggle('dedit-strip-btn--hidden', !controller.hasOwnPatch(path))
  }
}

/** Dispatch générique sur `field.kind` — point d'entrée unique, aucune fonction dédiée par panneau. */
function renderField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  switch (field.kind) {
    case 'color':
      return renderColorField(container, controller, field, multi)
    case 'number':
      return renderNumberField(container, controller, field, multi)
    case 'slider':
      return field.plain ? renderPlainSliderField(container, controller, field, multi) : renderSliderField(container, controller, field, multi)
    case 'boolean':
      return renderBooleanField(container, controller, field, multi)
    case 'select':
      return renderSelectField(container, controller, field, multi)
    case 'icon-select':
      return renderIconSelectField(container, controller, field, multi)
    case 'text':
      return renderTextField(container, controller, field, multi)
    case 'font':
      return renderFontField(container, controller, field, multi)
  }
}

/**
 * Renders the pre-designed animation of the keyframe shown (`Decor.animation`), on the rows of the
 * pose tab: the choice of the animation, a select (« none » removes it); once one is chosen, its
 * repetitions, dragged or typed, and the duration of one cycle in seconds, typed; empty, the cycle is
 * stretched over the interval up to the next pose keyframe.
 */
function renderItemAnimationField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: ItemAnimationField,
  multi: boolean,
): FieldUpdater {
  /** Builds one labelled row of the field, laid out like a row of the pose tab. */
  const line = (label: string, path: string, slider: boolean): { row: HTMLElement; control: HTMLElement } => {
    const row = document.createElement('div')
    row.classList.add('dedit-field')
    if (slider) row.classList.add('dedit-field--slider', 'dedit-field--inline')
    row.dataset.decorPropertyPath = path
    const name = document.createElement('span')
    name.classList.add('dedit-field__label')
    name.textContent = label
    const control = document.createElement('div')
    control.classList.add('dedit-field__control')
    row.append(name, control)
    container.appendChild(row)
    return { row, control }
  }

  const choice = line(field.label, 'animation', false)
  choice.row.title = field.help ?? ''
  const select = document.createElement('select')
  select.setAttribute('aria-label', field.label)
  for (const { name, label } of [{ name: '', label: field.none }, ...field.choices]) {
    const option = document.createElement('option')
    option.value = name
    option.textContent = label
    select.appendChild(option)
  }
  choice.control.appendChild(selectFrame(select))
  select.addEventListener('change', () => {
    const current = controller.getOwnAnimation()
    if (select.value === '') controller.stripInherited('animation')
    else controller.applyPathPatch('animation', { ...current, name: select.value, repetitions: current?.repetitions ?? 1 })
    controller.notifyInteractionEnd()
  })

  const repetitions = line('Répétitions', 'animation.repetitions', true)
  const range = document.createElement('input')
  range.type = 'range'
  range.classList.add('ui-range')
  range.min = '1'
  range.max = String(field.maxRepetitions)
  range.step = '1'
  range.setAttribute('aria-label', 'Répétitions')
  const count = document.createElement('input')
  count.type = 'text'
  count.inputMode = 'numeric'
  count.classList.add('dedit-pill', 'ui-pill', 'ui-pill--input')
  count.setAttribute('aria-label', 'Répétitions, valeur')
  repetitions.control.append(range, count)
  /** Writes a whole number of repetitions within the range. */
  const writeCount = (value: number): number => {
    const whole = Math.min(field.maxRepetitions, Math.max(1, Math.round(value)))
    controller.applyPathPatch('animation.repetitions', whole)
    return whole
  }
  const showFill = (): void => {
    range.style.setProperty('--fill', String((Number(range.value) - 1) / Math.max(1, field.maxRepetitions - 1)))
  }
  range.addEventListener('input', () => {
    count.value = String(writeCount(Number(range.value)))
    showFill()
  })
  range.addEventListener('change', () => controller.notifyInteractionEnd())
  count.addEventListener('change', () => {
    const typed = Number(count.value.replace(',', '.'))
    if (count.value.trim() === '' || !Number.isFinite(typed)) {
      count.value = range.value
      return
    }
    const whole = writeCount(typed)
    range.value = String(whole)
    count.value = String(whole)
    showFill()
    controller.notifyInteractionEnd()
  })

  const cycle = line('Cycle', 'animation.cycleMs', true)
  const seconds = document.createElement('input')
  seconds.type = 'text'
  seconds.inputMode = 'decimal'
  seconds.placeholder = 'auto'
  seconds.classList.add('dedit-pill', 'ui-pill', 'ui-pill--input')
  seconds.setAttribute('aria-label', 'Durée du cycle, en secondes')
  const unit = document.createElement('span')
  unit.classList.add('dedit-anim-unit')
  unit.textContent = 's'
  cycle.control.append(seconds, unit)
  seconds.addEventListener('change', () => {
    const typed = Number(seconds.value.replace(',', '.'))
    // Empty, the cycle is stretched over the interval.
    if (seconds.value.trim() === '' || !Number.isFinite(typed) || typed <= 0) controller.stripInherited('animation.cycleMs')
    else controller.applyPathPatch('animation.cycleMs', Math.round(typed * 1000))
    controller.notifyInteractionEnd()
  })

  return () => {
    const animation = multi ? undefined : controller.getOwnAnimation()
    choice.row.hidden = multi
    if (document.activeElement !== select) select.value = animation?.name ?? ''
    repetitions.row.hidden = animation === undefined
    cycle.row.hidden = animation === undefined
    if (animation === undefined) return
    if (document.activeElement !== range && document.activeElement !== count) {
      range.value = String(animation.repetitions)
      count.value = String(animation.repetitions)
    }
    showFill()
    if (document.activeElement !== seconds) {
      seconds.value = animation.cycleMs === undefined ? '' : String(animation.cycleMs / 1000)
    }
  }
}

/** Renders the zone/geometric placement switch without adding a redundant Decor property. */
function renderZonePlacementField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: ZonePlacementField,
  multi: boolean,
): FieldUpdater {
  const row = document.createElement('label')
  row.classList.add('dedit-field', 'dedit-field--switch')
  row.title = field.help ?? ''
  const label = document.createElement('span')
  label.classList.add('dedit-field__label')
  label.textContent = field.label
  row.appendChild(label)
  const control = document.createElement('div')
  control.classList.add('dedit-field__control')
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.classList.add('dedit-switch')
  control.appendChild(input)
  row.appendChild(control)
  input.addEventListener('change', () => {
    if (controller.getZonePlacementMode() === null) return
    controller.requestZonePlacement(input.checked)
    input.checked = controller.getZonePlacementMode() === 'zone'
    controller.notifyInteractionEnd()
  })
  container.appendChild(row)
  return () => {
    const mode = controller.getZonePlacementMode()
    row.hidden = multi || mode === null
    input.disabled = multi || mode === null
    input.checked = mode === 'zone'
  }
}

/**
 * Nom de propriété CSS ciblé par un chemin "style.<propriete>" — utilisé uniquement pour
 * choisir la règle de formatage numérique (`css-value-format.ts`), qui n'a de sens que pour
 * `style.*`. N'intervient pas dans l'écriture du patch (générique, cf `applyPathPatch`).
 */
function cssPropertyOf(path: string): string {
  return path.split('.').slice(1).join('.')
}

// ─── Field kinds ─────────────────────────────────────────────────────────────
//
// Chaque contrôle produit une chaîne CSS finale avant d'écrire dans le décor
// (jamais de valeur intermédiaire stockée) — cf modèle du décor et le principe posé
// par l'utilisateur : "la palette est responsable de produire la chaîne CSS
// finale complète".

function renderColorField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path } = field
  return fieldRow(container, field.label, path, multi, controller, control => {
    // The swatch button: the native input as the swatch, then the hex and the opacity; the whole label opens the picker.
    const swatch = document.createElement('label')
    swatch.classList.add('dedit-swatch')
    const input = document.createElement('input')
    input.type = 'color'
    const hexText = document.createElement('span')
    hexText.classList.add('dedit-swatch__hex')
    const alphaText = document.createElement('span')
    alphaText.classList.add('dedit-swatch__alpha')
    swatch.append(input, hexText, alphaText)
    control.appendChild(swatch)

    // Le picker natif émet 'input' en continu pendant le geste ; on applique le
    // patch sans jamais recréer cet <input> (cf commentaire dans render()) —
    // sinon le navigateur ferme le picker au premier changement de couleur.
    input.addEventListener('input', () => {
      controller.applyPathPatch(path, hexToCssOklch(input.value))
    })
    // 'change' est le seul signal natif de fin de geste sur un picker couleur — généralise le
    // flush de fin de phase (chantier 3) à cette édition continue, symétrique du CS.
    input.addEventListener('change', () => controller.notifyInteractionEnd())

    const applyResolvedValue = (): void => {
      const state = controller.resolveField<string | undefined>(path)
      const hasColor = state.kind === 'uniform' && state.value !== undefined
      const hex = state.kind === 'uniform' && state.value !== undefined ? toHexForPicker(state.value) : '#808080'
      input.dataset.colorState = state.kind === 'mixed' ? 'mixed' : hasColor ? 'set' : 'unset'
      input.title = state.kind === 'mixed'
        ? `Couleurs différentes — ${field.label}`
        : hasColor
          ? field.label
          : path === 'style.background-color'
            ? 'Aucun fond (transparent)'
            : 'Aucune couleur définie dans Decor'
      input.setAttribute('aria-label', input.title)
      control.parentElement?.classList.toggle('dedit-field--mixed', state.kind === 'mixed')
      hexText.textContent = state.kind === 'mixed' ? '—' : hasColor ? hex.slice(1).toUpperCase() : '—'
      alphaText.textContent = state.kind === 'uniform' && hasColor ? `${Math.round(cssColorAlpha(state.value!) * 100)} %` : ''
      // The value is never rewritten under the author's picker; its state (set, unset, mixed)
      // always follows the edit, so a first color shows on the swatch as soon as on the item.
      if (document.activeElement === input) return
      if (input.value.toLowerCase() !== hex.toLowerCase()) input.value = hex
    }

    // Un patch externe (undo…) peut survenir pendant que ce champ a
    // encore le focus — la valeur est alors différée (guard ci-dessus) mais rien d'autre ne
    // la redéclenche ensuite (perte de focus native ≠ notification machine) : sans ce handler,
    // la valeur reste figée sur l'ancien état jusqu'au prochain événement quelconque.
    input.addEventListener('blur', applyResolvedValue)

    return applyResolvedValue
  })
}

function toHexForPicker(cssColor: string): string {
  return cssColorToHex(cssColor) ?? '#808080'
}

function renderNumberField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path } = field
  const cssProperty = cssPropertyOf(path)
  return fieldRow(container, field.label, path, multi, controller, control => {
    const input = document.createElement('input')
    input.type = 'number'
    control.appendChild(input)
    input.addEventListener('change', () => {
      if (input.value === '') return
      controller.applyPathPatch(path, formatNumberForCssProperty(cssProperty, Number(input.value)))
      controller.notifyInteractionEnd()
    })
    return () => {
      if (document.activeElement === input) return
      const state = controller.resolveField<string | undefined>(path)
      const parsed = state.kind === 'uniform' && state.value !== undefined ? parseNumberFromCssValue(cssProperty, state.value) : undefined
      input.value = parsed !== undefined ? String(parsed) : ''
      input.placeholder = state.kind === 'mixed' ? '—' : ''
      control.parentElement?.classList.toggle('dedit-field--mixed', state.kind === 'mixed')
    }
  })
}

function renderSliderField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path } = field
  const cssProperty = cssPropertyOf(path)
  const min = field.min ?? 0
  const max = field.max ?? 100
  const step = field.step ?? 1
  return fieldRow(container, field.label, path, multi, controller, control => {
    // Label and pill on one line, the slider under them.
    control.parentElement?.classList.add('dedit-field--slider')
    const input = document.createElement('input')
    input.type = 'range'
    input.classList.add('ui-range')
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    control.appendChild(input)
    // The value read in a pill beside the slider, read-only: the slider sets it. No unit but the field's own.
    const readout = document.createElement('output')
    readout.classList.add('dedit-pill', 'ui-pill')
    control.appendChild(readout)
    // The filled part of the track follows the value (the track is drawn by `--fill`).
    const showFill = (): void => {
      input.style.setProperty('--fill', String((Number(input.value) - min) / (max - min)))
    }
    const showValue = (): void => {
      readout.textContent = field.unit === undefined ? input.value : `${input.value} ${field.unit}`
      showFill()
    }
    input.addEventListener('input', () => {
      controller.applyPathPatch(path, formatNumberForCssProperty(cssProperty, Number(input.value)))
      showValue()
    })
    // Symétrique du picker couleur — 'change' est le seul signal natif de fin de geste sur un curseur.
    input.addEventListener('change', () => controller.notifyInteractionEnd())
    return () => {
      // A value another field makes computed: the slider rests, and reads the computed value.
      const when = field.automaticWhen === undefined ? undefined : controller.resolveField<boolean | undefined>(field.automaticWhen)
      const automatic = when?.kind === 'uniform' && when.value === true
      input.disabled = automatic
      if (automatic) {
        const css = controller.getAutoStyle()?.[cssProperty]
        const computed = css === undefined ? undefined : parseNumberFromCssValue(cssProperty, String(css))
        if (computed === undefined) return
        input.value = String(computed)
        readout.textContent = field.unit === undefined ? String(Number(computed.toFixed(2))) : `${Number(computed.toFixed(2))} ${field.unit}`
        showFill()
        return
      }
      if (document.activeElement === input) return
      const state = controller.resolveField<string | undefined>(path)
      const parsed = state.kind === 'uniform' && state.value !== undefined ? parseNumberFromCssValue(cssProperty, state.value) : undefined
      const shown = parsed ?? (state.kind === 'uniform' ? field.fallback : undefined)
      if (shown !== undefined) input.value = String(shown)
      if (shown !== undefined) showValue()
      if (state.kind === 'mixed') readout.textContent = '—'
      control.parentElement?.classList.toggle('dedit-field--mixed', state.kind === 'mixed')
    }
  })
}

/** A fact about the item, read-only: its label and its value, hidden when the host does not know it. */
function renderInfoField(container: HTMLElement, controller: DecorEditorController, field: InfoField): FieldUpdater {
  const row = document.createElement('div')
  row.classList.add('dedit-field', 'dedit-info')
  const label = document.createElement('span')
  label.classList.add('dedit-field__label')
  label.textContent = field.label
  const value = document.createElement('span')
  value.classList.add('dedit-info__value')
  row.append(label, value)
  container.appendChild(row)
  return () => {
    const file = controller.getMediaFile()
    const text = file === undefined ? '' : field.show === 'file-name'
      ? file.name
      : file.width === null || file.height === null ? '' : `${file.width} × ${file.height} px`
    value.textContent = text
    value.title = text
    row.hidden = text === ''
  }
}

/** Whether the pose cannot be edited for what is shown, and the reason to give. */
function poseLock(controller: DecorEditorController, needsPose: boolean): { locked: boolean; reason: string } {
  const pose = controller.getPoseState()
  return { locked: needsPose && pose?.editable !== true, reason: pose?.reason ?? 'Un seul élément à la fois' }
}

/** Returns properties to inheritance (their explicit values leave the decor), as one edit. */
function resetPaths(controller: DecorEditorController, paths: readonly string[]): void {
  for (const path of paths) controller.stripInherited(path)
  controller.notifyInteractionEnd()
}

/** The RAZ button of a section: enabled when the item shown has a value of its own on one of the paths. */
function createResetButton(
  controller: DecorEditorController,
  paths: readonly string[],
  needsPose: boolean,
  multi: boolean,
): { button: HTMLButtonElement; update: FieldUpdater } {
  const button = document.createElement('button')
  button.type = 'button'
  button.classList.add('dedit-raz')
  button.textContent = 'RAZ'
  button.title = 'Retirer les valeurs posées : elles reviennent à l’héritage'
  button.addEventListener('click', () => resetPaths(controller, paths))
  return {
    button,
    update: () => {
      button.disabled = multi || poseLock(controller, needsPose).locked || !paths.some(path => controller.hasOwnPatch(path))
    },
  }
}

/** The actions of a panel, side by side on one line below its groups. */
function renderPanelActions(
  container: HTMLElement,
  controller: DecorEditorController,
  actions: readonly ActionField[],
  needsPose: boolean,
  multi: boolean,
): FieldUpdater[] {
  if (actions.length === 0) return []
  const footer = document.createElement('div')
  footer.classList.add('dedit-actions')
  container.appendChild(footer)
  return actions.map(action => renderActionField(footer, controller, action, needsPose, multi))
}

/** A link of the panel that is no property: stopping the item moving, or returning the whole pose to inheritance. */
function renderActionField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: ActionField,
  needsPose: boolean,
  multi: boolean,
): FieldUpdater {
  const button = document.createElement('button')
  button.type = 'button'
  button.classList.add('dedit-action')
  button.textContent = field.label
  button.addEventListener('click', () => {
    if (field.action === 'remove-trajectory') controller.requestRemoveTrajectory()
    else resetPaths(controller, field.paths ?? [])
  })
  container.appendChild(button)
  return () => {
    if (field.action === 'remove-trajectory') {
      const moves = !multi && controller.getPoseState()?.trajectory === true
      button.disabled = !moves
      button.title = moves ? field.help ?? '' : 'Cet item ne se déplace pas'
      return
    }
    const { locked, reason } = poseLock(controller, needsPose)
    button.disabled = multi || locked || !(field.paths ?? []).some(path => controller.hasOwnPatch(path))
    button.title = locked ? reason : field.help ?? ''
  }
}

/**
 * A slider on a plain number written as it is (a pose value), on one line: label, slider, pill, then the RAZ of
 * the row when the field has one. The slider sets it live, the pill takes it typed, and the field rests, with
 * its reason, where the pose cannot be edited.
 */
function renderPlainSliderField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path } = field
  const paths = [path, ...(field.mirrorPaths ?? [])]
  const min = field.min ?? 0
  const max = field.max ?? 100
  const step = field.step ?? 1
  const factor = field.factor ?? 1
  // Whole numbers only: what is shown is rounded, what is typed or dragged is a whole number.
  const shown = (value: number): number => Math.round(value * factor)
  const write = (shownValue: number): void => {
    const value = shownValue / factor
    controller.applyPatch(paths.reduce((patch, each) => mergePatch(patch, buildPatchFromPath(each, value)), {}))
  }
  const show = (value: number): string => String(shown(value))
  const reset = field.rowReset && createResetButton(controller, field.rowReset, field.needsPose === true, multi)
  return fieldRow(container, field.label, path, multi, controller, control => {
    control.parentElement?.classList.add('dedit-field--slider', 'dedit-field--inline')
    const input = document.createElement('input')
    input.type = 'range'
    input.classList.add('ui-range')
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    input.setAttribute('aria-label', field.label)
    const pill = document.createElement('input')
    pill.type = 'text'
    pill.inputMode = 'decimal'
    pill.classList.add('dedit-pill', 'ui-pill', 'ui-pill--input')
    pill.setAttribute('aria-label', `${field.label}, valeur`)
    control.append(input, pill)
    // The RAZ of the row takes the place of the inherit control, which it makes redundant.
    if (reset) {
      control.parentElement?.classList.add('dedit-field--reset')
      control.appendChild(reset.button)
    }
    const showFill = (): void => {
      input.style.setProperty('--fill', String(Math.min(1, Math.max(0, (Number(input.value) - min) / (max - min)))))
    }
    input.addEventListener('input', () => {
      write(Number(input.value))
      pill.value = input.value
      showFill()
    })
    // Symétrique du picker couleur — 'change' est le seul signal natif de fin de geste sur un curseur.
    input.addEventListener('change', () => controller.notifyInteractionEnd())
    pill.addEventListener('change', () => {
      const typed = Number(pill.value.replace(',', '.'))
      if (pill.value.trim() === '' || !Number.isFinite(typed)) {
        pill.value = input.value === '' ? '' : input.value
        return
      }
      const whole = Math.round(typed)
      write(whole)
      input.value = String(whole)
      pill.value = String(whole)
      showFill()
      controller.notifyInteractionEnd()
    })
    return () => {
      control.parentElement!.hidden = field.hiddenOnTangent === true && controller.getPoseState()?.tangent === true
      const { locked, reason } = poseLock(controller, field.needsPose === true)
      input.disabled = locked
      pill.disabled = locked
      control.parentElement!.title = locked ? reason : field.help ?? ''
      reset?.update()
      if (document.activeElement === input || document.activeElement === pill) return
      const state = controller.resolveField<number | undefined>(path)
      const value = state.kind === 'uniform' ? state.value ?? field.fallback : undefined
      pill.placeholder = '—'
      if (value === undefined) pill.value = ''
      else {
        input.value = String(shown(value))
        pill.value = show(value)
      }
      showFill()
      control.parentElement?.classList.toggle('dedit-field--mixed', state.kind === 'mixed')
    }
  })
}

/**
 * Deux formes exclusives, jamais mélangées (une icône ne porte pas aussi un label texte
 * dupliqué) : bouton-bascule icônisé sans label (ex. "B"/"I") si `field.icon` est fourni,
 * sinon case à cocher classique avec son label (ex. "Auto").
 */
function renderBooleanField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  return field.icon || field.glyph
    ? renderIconToggleField(container, controller, field, multi)
    : renderCheckboxField(container, controller, field, multi)
}

function renderIconToggleField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path, icon, glyph } = field
  const trueValue: string | boolean = field.trueValue ?? true
  const falseValue: string | boolean = field.falseValue ?? false
  return fieldRow(container, field.label, path, multi, controller, control => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.classList.add('dedit-toggle-btn', 'ui-segmented__option')
    if (glyph === undefined) btn.innerHTML = iconSvg(icon!)
    else {
      btn.textContent = glyph
      if (field.glyphStyle !== undefined) btn.classList.add(`dedit-toggle-btn--${field.glyphStyle}`)
    }
    btn.title = field.label
    control.appendChild(btn)
    btn.addEventListener('click', () => {
      const state = controller.resolveField<string | boolean | undefined>(path)
      const isActive = state.kind === 'uniform' && state.value === trueValue
      controller.applyPathPatch(path, isActive ? falseValue : trueValue)
      controller.notifyInteractionEnd()
    })
    return () => {
      const state = controller.resolveField<string | boolean | undefined>(path)
      btn.classList.toggle('dedit-toggle-btn--active', state.kind === 'uniform' && state.value === trueValue)
      btn.setAttribute('aria-pressed', String(state.kind === 'uniform' && state.value === trueValue))
      btn.classList.toggle('dedit-toggle-btn--mixed', state.kind === 'mixed')
    }
  }, false)
}

function renderCheckboxField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path } = field
  const trueValue: string | boolean = field.trueValue ?? true
  const falseValue: string | boolean = field.falseValue ?? false
  return fieldRow(container, field.label, path, multi, controller, control => {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.classList.add('dedit-switch')
    control.appendChild(input)
    control.parentElement?.classList.add('dedit-field--switch')
    if (field.help !== undefined) control.parentElement!.title = field.help
    input.addEventListener('change', () => {
      controller.applyPathPatch(path, input.checked ? trueValue : falseValue)
      controller.notifyInteractionEnd()
    })
    return () => {
      const state = controller.resolveField<string | boolean | undefined>(path)
      input.checked = state.kind === 'uniform' && state.value === trueValue
      input.indeterminate = state.kind === 'mixed'
      control.parentElement?.classList.toggle('dedit-field--mixed', state.kind === 'mixed')
    }
  }, true)
}

/** The select as a button: its value, then a chevron. */
function selectFrame(select: HTMLSelectElement): HTMLElement {
  const frame = document.createElement('div')
  frame.classList.add('ui-select')
  const chevron = document.createElement('span')
  chevron.classList.add('ui-select__chevron')
  chevron.innerHTML = iconSvg('chevron-down')
  frame.append(select, chevron)
  return frame
}

function renderSelectField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path, options = [], optionLabels = {} } = field
  return fieldRow(container, field.label, path, multi, controller, control => {
    const select = document.createElement('select')
    const blank = document.createElement('option')
    blank.value = ''
    select.appendChild(blank)
    for (const opt of options) {
      const optionEl = document.createElement('option')
      optionEl.value = opt
      optionEl.textContent = optionLabels[opt] ?? opt
      select.appendChild(optionEl)
    }
    control.appendChild(selectFrame(select))
    select.addEventListener('change', () => {
      if (select.value === '') return
      controller.applyPathPatch(path, select.value)
      controller.notifyInteractionEnd()
    })
    return () => {
      const state = controller.resolveField<string | undefined>(path)
      blank.textContent = state.kind === 'mixed' ? '(mixte)' : '—'
      if (document.activeElement !== select) {
        select.value = state.kind === 'uniform' && state.value !== undefined ? state.value : ''
      }
      control.parentElement?.classList.toggle('dedit-field--mixed', state.kind === 'mixed')
    }
  })
}

/**
 * La fonte : un bouton qui la montre dans sa propre fonte, puis le sélecteur de polices, une couche
 * sur la palette. Le choix écrit la même propriété que tout champ, par le même circuit.
 */
function renderFontField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path } = field
  return fieldRow(container, field.label, path, multi, controller, control => {
    const button = document.createElement('button')
    button.type = 'button'
    button.classList.add('dedit-font-button')
    const shown = document.createElement('span')
    shown.classList.add('dedit-font-button__name')
    const chevron = document.createElement('span')
    chevron.classList.add('ui-select__chevron')
    chevron.innerHTML = iconSvg('chevron-down')
    button.append(shown, chevron)
    control.appendChild(button)

    const readFamily = (): string | undefined => {
      const state = controller.resolveField<string | undefined>(path)
      return state.kind === 'uniform' ? state.value : undefined
    }
    button.addEventListener('click', () => {
      const palette = button.closest('.dedit-palette')
      if (palette === null) return
      const close = (): void => {
        picker.remove()
        button.focus()
      }
      const content = controller.resolveField<string | undefined>('text')
      const picker = createFontPicker({
        families: FONT_FAMILIES,
        current: readFamily(),
        sample: content.kind === 'uniform' ? content.value ?? '' : '',
        onChoose: family => {
          controller.applyPathPatch(path, family)
          controller.notifyInteractionEnd()
          close()
        },
        onClose: close,
      })
      palette.appendChild(picker)
      picker.querySelector('input')?.focus()
    })

    return () => {
      const state = controller.resolveField<string | undefined>(path)
      const family = readFamily()
      shown.textContent = state.kind === 'mixed' ? '—' : family ?? '—'
      shown.style.fontFamily = family === undefined ? '' : `'${family}'`
      control.parentElement?.classList.toggle('dedit-field--mixed', state.kind === 'mixed')
    }
  })
}

/** Groupe de boutons icônes sans label, exclusifs entre eux (ex. alignement gauche/centre/droite/justifié). */
function renderIconSelectField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path } = field
  const options = field.iconOptions ?? []
  return fieldRow(container, field.label, path, multi, controller, control => {
    control.classList.add('dedit-icon-select')
    // Options with a label are tiles in a grid; without, icon buttons in one segmented box.
    const tiles = options.some(opt => opt.label !== undefined)
    control.classList.toggle('dedit-icon-select--tiles', tiles)
    control.classList.toggle('ui-tile-grid', tiles)
    control.classList.toggle('ui-tile-grid--2', tiles && options.length === 2)
    control.classList.toggle('ui-segmented', !tiles)
    const choose = (value: string): void => {
      controller.applyPathPatch(path, value)
      controller.notifyInteractionEnd()
    }
    const buttons = options.map(opt => {
      // With a label the option is a tile (picto over label, as the tabs); without, an icon toggle.
      if (opt.label !== undefined) {
        const tile = createTile({ label: opt.label, icon: opt.icon }, () => choose(opt.value))
        control.appendChild(tile)
        return { btn: tile, value: opt.value, isTile: true }
      }
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.classList.add('dedit-toggle-btn', 'ui-segmented__option')
      btn.innerHTML = iconSvg(opt.icon)
      btn.title = opt.value
      btn.addEventListener('click', () => choose(opt.value))
      control.appendChild(btn)
      return { btn, value: opt.value, isTile: false }
    })
    return () => {
      const state = controller.resolveField<string | undefined>(path)
      const current = state.kind === 'uniform' ? state.value ?? field.fallbackValue : undefined
      for (const { btn, value, isTile } of buttons) {
        if (isTile) {
          setTileActive(btn, current === value)
          btn.classList.toggle('ui-tile--mixed', state.kind === 'mixed')
        } else {
          btn.classList.toggle('dedit-toggle-btn--active', current === value)
          btn.setAttribute('aria-pressed', String(current === value))
          btn.classList.toggle('dedit-toggle-btn--mixed', state.kind === 'mixed')
        }
      }
    }
  }, false)
}

function renderTextField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path } = field
  return fieldRow(container, field.label, path, multi, controller, control => {
    const input = document.createElement('textarea')
    input.rows = 2
    input.setAttribute('aria-label', field.label)
    control.appendChild(input)
    // Like any field: the text is applied as it is typed (the editor presents it by a simulated document), and the
    // validation (`change`) ends the interaction, which writes it.
    input.addEventListener('input', () => controller.applyPathPatch(path, input.value))
    input.addEventListener('change', () => {
      controller.applyPathPatch(path, input.value)
      controller.notifyInteractionEnd()
    })
    return () => {
      if (document.activeElement === input) return
      const state = controller.resolveField<string | undefined>(path)
      input.value = state.kind === 'uniform' && state.value !== undefined ? state.value : ''
      input.placeholder = state.kind === 'mixed' ? '(valeurs mixtes)' : ''
      control.parentElement?.classList.toggle('dedit-field--mixed', state.kind === 'mixed')
    }
  }, false)
}

// ─── Custom code panel — cas spécial, pas une liste de PanelField (contrat de palette) ────

function renderCustomCodePanel(container: HTMLElement, controller: DecorEditorController): FieldUpdater {
  const wrapper = document.createElement('div')
  wrapper.classList.add('dedit-custom')
  const textarea = document.createElement('textarea')
  container.appendChild(wrapper)
  wrapper.appendChild(textarea)

  textarea.addEventListener('change', () => {
    if (textarea.value === '') {
      // Effacer le mini-éditeur revient à l'hérité (contrat d’héritage) — pas de patch avec
      // chaîne vide, mais un stripInherited (no-op en multi-sélection, cf multi-sélection).
      controller.stripInherited('custom')
    } else {
      controller.applyPatch({ custom: textarea.value })
    }
    controller.notifyInteractionEnd()
  })

  return () => {
    const state = controller.resolveField<string | undefined>('custom')
    textarea.placeholder = state.kind === 'mixed' ? '(valeurs mixtes)' : ''
    const value = state.kind === 'uniform' && state.value !== undefined ? state.value : ''
    if (document.activeElement !== textarea && textarea.value !== value) textarea.value = value
  }
}

// ─── Preset list panel — cas spécial, une action par preset, pas un PanelField (contrat de palette) ──

function renderPresetListPanel(container: HTMLElement, controller: DecorEditorController): FieldUpdater {
  const wrapper = document.createElement('div')
  wrapper.classList.add('dedit-preset-list')
  for (const preset of controller.getPresets()) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.classList.add('dedit-preset-btn')
    btn.textContent = preset.name
    btn.addEventListener('click', () => {
      controller.applyPreset(preset.name)
      controller.notifyInteractionEnd()
    })
    wrapper.appendChild(btn)
  }
  container.appendChild(wrapper)
  return () => {}
}

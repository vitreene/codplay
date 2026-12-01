import type { DecorEditorController } from './controller'
import type { PanelField, PanelId, ZonePlacementField } from './palette-panel'
import { findPanel } from './palette-panel'
import { cssColorToHex, hexToCssOklch } from './color-adapter'
import { formatNumberForCssProperty, parseNumberFromCssValue } from './css-value-format'
import { iconSvg } from './icons'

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

    const structureKey = `${itemIds}|${activePanelId}|${panelIds.join(',')}`
    if (structureKey !== lastStructureKey) {
      lastStructureKey = structureKey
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
  container.innerHTML = ''
  for (const id of panelIds) {
    const panelDef = findPanel(config, id)
    if (!panelDef) continue
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.classList.add('dedit-tab')
    if (id === active) btn.classList.add('dedit-tab--active')
    btn.textContent = panelDef.label
    btn.addEventListener('click', () => onSelect(id))
    container.appendChild(btn)
  }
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

  const updates = panelDef.fields.map(field => field.kind === 'zone-placement'
    ? renderZonePlacementField(container, controller, field, multi)
    : renderField(container, controller, field, multi))
  return () => updates.forEach(u => u())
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

  if (showLabel) {
    const labelEl = document.createElement('span')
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
    control.classList.toggle('dedit-field__control--modified', controller.isPropertyModified(path))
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
      return renderSliderField(container, controller, field, multi)
    case 'boolean':
      return renderBooleanField(container, controller, field, multi)
    case 'select':
      return renderSelectField(container, controller, field, multi)
    case 'icon-select':
      return renderIconSelectField(container, controller, field, multi)
    case 'text':
      return renderTextField(container, controller, field, multi)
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
  row.classList.add('dedit-field')
  const label = document.createElement('span')
  label.classList.add('dedit-field__label')
  label.textContent = field.label
  row.appendChild(label)
  const control = document.createElement('div')
  control.classList.add('dedit-field__control')
  const input = document.createElement('input')
  input.type = 'checkbox'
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
    const input = document.createElement('input')
    input.type = 'color'
    control.appendChild(input)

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
    const input = document.createElement('input')
    input.type = 'range'
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    control.appendChild(input)
    // The value read beside the slider, when the field gives a unit for it.
    const readout = field.unit === undefined ? null : document.createElement('output')
    if (readout !== null) control.appendChild(readout)
    const showValue = (): void => {
      if (readout !== null) readout.textContent = `${input.value} ${field.unit}`
    }
    input.addEventListener('input', () => {
      controller.applyPathPatch(path, formatNumberForCssProperty(cssProperty, Number(input.value)))
      showValue()
    })
    // Symétrique du picker couleur — 'change' est le seul signal natif de fin de geste sur un curseur.
    input.addEventListener('change', () => controller.notifyInteractionEnd())
    return () => {
      if (document.activeElement === input) return
      const state = controller.resolveField<string | undefined>(path)
      const parsed = state.kind === 'uniform' && state.value !== undefined ? parseNumberFromCssValue(cssProperty, state.value) : undefined
      const shown = parsed ?? (state.kind === 'uniform' ? field.fallback : undefined)
      if (shown !== undefined) input.value = String(shown)
      if (shown !== undefined) showValue()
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
  return field.icon
    ? renderIconToggleField(container, controller, field, multi)
    : renderCheckboxField(container, controller, field, multi)
}

function renderIconToggleField(
  container: HTMLElement,
  controller: DecorEditorController,
  field: PanelField,
  multi: boolean,
): FieldUpdater {
  const { path, icon } = field
  const trueValue: string | boolean = field.trueValue ?? true
  const falseValue: string | boolean = field.falseValue ?? false
  return fieldRow(container, field.label, path, multi, controller, control => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.classList.add('dedit-toggle-btn')
    btn.innerHTML = iconSvg(icon!)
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
    control.appendChild(input)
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
    control.appendChild(select)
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
    const buttons = options.map(opt => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.classList.add('dedit-toggle-btn')
      btn.innerHTML = iconSvg(opt.icon)
      btn.title = opt.value
      btn.addEventListener('click', () => {
        controller.applyPathPatch(path, opt.value)
        controller.notifyInteractionEnd()
      })
      control.appendChild(btn)
      return { btn, value: opt.value }
    })
    return () => {
      const state = controller.resolveField<string | undefined>(path)
      for (const { btn, value } of buttons) {
        btn.classList.toggle('dedit-toggle-btn--active', state.kind === 'uniform' && state.value === value)
        btn.classList.toggle('dedit-toggle-btn--mixed', state.kind === 'mixed')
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
    const input = document.createElement('input')
    input.type = 'text'
    control.appendChild(input)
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
  })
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

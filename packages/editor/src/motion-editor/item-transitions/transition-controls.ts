import {
  DEFAULT_TRANSITION_LABEL,
  ITEM_TRANSITION_CHOICES,
  TRANSITION_CONTROL_LABELS,
  TRANSITION_CONTROL_OFFSET_PX,
  TRANSITION_CONTROL_SIZE_PX,
} from '../../app/config/item-transitions'
import { OVERLAY_LAYERS } from '../../app/config/overlay-layers'
import type { ChoosableTransitionKey } from '../../app/config/item-transitions'
import type { TransitionControlsState } from './transition-controls-state'

/** Which end of the item the control belongs to. */
export type TransitionRole = 'intro' | 'outro'

export type TransitionControlsCallbacks = Readonly<{
  /** The author chose a transition, or `null` to give the choice back to the capsule. */
  onChange: (role: TransitionRole, name: ChoosableTransitionKey | null) => void
}>

export interface TransitionControlsHandle {
  /** Places the controls and shows what the item has; null hides them. */
  set: (state: TransitionControlsState | null) => void
  /** Hides the controls during playback or host teardown. */
  setSuspended: (suspended: boolean) => void
  /** Removes the controls from the scene host. */
  destroy: () => void
}

const SVG_NS = 'http://www.w3.org/2000/svg'
/** Arrow towards a bar for the entry, from a bar for the exit. */
const ICON_PATH = { intro: 'M 3 12 H 15 M 11 8 L 15 12 L 11 16 M 20 5 V 19', outro: 'M 4 5 V 19 M 9 12 H 21 M 17 8 L 21 12 L 17 16' } as const

/**
 * One small control per end of the item, which opens the choice of its entry or exit transition.
 * The native choice list sits, transparent, over the icon: a click on the icon opens it.
 */
export function createTransitionControls(host: HTMLElement, callbacks: TransitionControlsCallbacks): TransitionControlsHandle {
  const doc = host.ownerDocument
  let state: TransitionControlsState | null = null
  let suspended = false

  const create = (role: TransitionRole) => {
    const element = doc.createElement('label')
    element.dataset.itemTransition = role
    element.dataset.editorOverlay = 'item-transition'
    element.dataset.explicit = 'false'
    element.title = TRANSITION_CONTROL_LABELS[role]
    element.hidden = true
    Object.assign(element.style, {
      position: 'absolute',
      boxSizing: 'border-box',
      width: `${TRANSITION_CONTROL_SIZE_PX}px`,
      height: `${TRANSITION_CONTROL_SIZE_PX}px`,
      zIndex: OVERLAY_LAYERS.transitionControl,
      pointerEvents: 'auto',
      touchAction: 'manipulation',
      color: '#e5e7eb',
      background: 'rgba(17, 24, 39, 0.94)',
      border: '1px solid rgba(245, 158, 11, 0.9)',
      borderRadius: '4px',
    })
    const icon = doc.createElementNS(SVG_NS, 'svg')
    icon.setAttribute('viewBox', '0 0 24 24')
    icon.setAttribute('width', '100%')
    icon.setAttribute('height', '100%')
    icon.setAttribute('fill', 'none')
    icon.setAttribute('stroke', 'currentColor')
    icon.setAttribute('stroke-width', '2')
    icon.setAttribute('stroke-linecap', 'round')
    icon.setAttribute('stroke-linejoin', 'round')
    icon.setAttribute('aria-hidden', 'true')
    const shape = doc.createElementNS(SVG_NS, 'path')
    shape.setAttribute('d', ICON_PATH[role])
    icon.appendChild(shape)
    const select = doc.createElement('select')
    select.setAttribute('aria-label', TRANSITION_CONTROL_LABELS[role])
    Object.assign(select.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', opacity: '0', cursor: 'pointer' })
    const byDefault = doc.createElement('option')
    byDefault.value = ''
    byDefault.textContent = DEFAULT_TRANSITION_LABEL
    select.appendChild(byDefault)
    for (const { name, label } of ITEM_TRANSITION_CHOICES) {
      const option = doc.createElement('option')
      option.value = name
      option.textContent = label
      select.appendChild(option)
    }
    // The pointer must not reach the scene underneath: the control is not an item.
    select.addEventListener('pointerdown', (event) => event.stopPropagation())
    select.addEventListener('change', () => callbacks.onChange(role, select.value === '' ? null : select.value as ChoosableTransitionKey))
    element.append(icon, select)
    host.appendChild(element)
    return { element, select }
  }

  const controls = { intro: create('intro'), outro: create('outro') }

  /** Puts each control at its trajectory end and shows the choice the item has. */
  function render(): void {
    for (const role of ['intro', 'outro'] as const) {
      const { element, select } = controls[role]
      const control = suspended ? null : state?.[role] ?? null
      element.hidden = control === null
      if (control === null) continue
      const { anchor } = control
      const size = TRANSITION_CONTROL_SIZE_PX
      // On the line of the point: the entry to its left, the exit to its right, each centered on it.
      element.style.left = `${role === 'intro' ? anchor.x - TRANSITION_CONTROL_OFFSET_PX - size : anchor.x + TRANSITION_CONTROL_OFFSET_PX}px`
      element.style.top = `${anchor.y - size / 2}px`
      element.dataset.explicit = String(control.value !== null)
      element.style.color = control.value === null ? '#e5e7eb' : '#ff6d00'
      if (doc.activeElement !== select) select.value = control.value ?? ''
    }
  }

  return {
    set(next): void {
      state = next
      render()
    },
    setSuspended(next): void {
      suspended = next
      render()
    },
    destroy(): void {
      controls.intro.element.remove()
      controls.outro.element.remove()
    },
  }
}

import './decor-editor.css'
import { createDecorEditorPalette } from './render'
import type { DecorEditorController } from './controller'

export interface MountDecorEditorOptions {
  /** Optional callback for the host when the palette view has been rendered. */
  onRender?: () => void
}

export interface DecorEditorMountHandle {
  /** Suspends the palette view while the player is in playback mode. */
  setPreviewSuspended(suspended: boolean): void
  destroy(): void
}

/** Mounts the decor editor palette without observing or mutating a player node. */
export function mountDecorEditor(
  container: HTMLElement,
  controller: DecorEditorController,
  options: MountDecorEditorOptions = {},
): DecorEditorMountHandle {
  const palette = createDecorEditorPalette(controller)
  container.appendChild(palette.element)
  let previewSuspended = false

  /** Applies the palette-only presentation after each controller update. */
  function render(): void {
    palette.render()
    groupTypoIconFields(palette.element)
    palette.element.style.visibility = previewSuspended ? 'hidden' : ''
    options.onRender?.()
  }

  const unsubscribeController = controller.subscribe(render)
  return {
    setPreviewSuspended(suspended): void {
      previewSuspended = suspended
      palette.element.style.visibility = suspended ? 'hidden' : ''
    },
    destroy(): void {
      unsubscribeController()
      container.innerHTML = ''
    },
  }
}

/** In a section, groups the three unlabeled icon controls (bold, italic, alignment) into one row of two boxes. */
function groupTypoIconFields(paletteEl: HTMLElement): void {
  for (const group of paletteEl.querySelectorAll<HTMLElement>('.dedit-panel .dedit-group')) {
    const rows = Array.from(group.querySelectorAll<HTMLElement>(':scope > .dedit-field'))
    const [bold, italic, align] = rows.filter((row) => !row.querySelector('.dedit-field__label'))
    if (!bold || !italic || !align) continue
    const wrapper = document.createElement('div')
    wrapper.classList.add('dedit-icon-row')
    const toggles = document.createElement('div')
    toggles.classList.add('dedit-segmented', 'ui-segmented')
    bold.before(wrapper)
    toggles.append(bold, italic)
    wrapper.append(toggles, align)
  }
}

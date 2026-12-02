import './ui.css'
import { iconSvg, type IconName } from './icons'

/** Marks a tile as the chosen one, or not. */
export function setTileActive(tile: HTMLElement, active: boolean): void {
  tile.classList.toggle('ui-tile--active', active)
  tile.setAttribute('aria-pressed', String(active))
}

/** An option as one cell of a tile grid: its picto over its label. */
export function createTile(spec: Readonly<{ label: string; icon: IconName; title?: string }>, onClick: () => void): HTMLButtonElement {
  const tile = document.createElement('button')
  tile.type = 'button'
  tile.className = 'ui-tile'
  tile.title = spec.title ?? spec.label
  const icon = document.createElement('span')
  icon.className = 'ui-tile__icon'
  icon.innerHTML = iconSvg(spec.icon)
  const label = document.createElement('span')
  label.className = 'ui-tile__label'
  label.textContent = spec.label
  tile.append(icon, label)
  tile.setAttribute('aria-pressed', 'false')
  tile.addEventListener('click', onClick)
  return tile
}

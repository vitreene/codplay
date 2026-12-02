import './ui.css'
import { iconSvg, type IconName } from './icons'

export type TabSpec = Readonly<{ id: string; label: string; icon?: IconName }>

/**
 * A strip of tabs, one active: each a picto over its label, the format of every tab and tile of the
 * panels (picto 18 px, label 11 px). The caller owns what a tab shows.
 */
export function createTabStrip(tabs: readonly TabSpec[], active: string, onSelect: (id: string) => void): HTMLElement {
  const strip = document.createElement('div')
  strip.className = 'ui-tab-strip'
  strip.setAttribute('role', 'tablist')
  for (const tab of tabs) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = tab.id === active ? 'ui-tab ui-tab--active' : 'ui-tab'
    button.setAttribute('role', 'tab')
    button.setAttribute('aria-selected', String(tab.id === active))
    if (tab.icon !== undefined) {
      const icon = document.createElement('span')
      icon.className = 'ui-tab__icon'
      icon.innerHTML = iconSvg(tab.icon)
      button.appendChild(icon)
    }
    const label = document.createElement('span')
    label.className = 'ui-tab__label'
    label.textContent = tab.label
    button.appendChild(label)
    button.addEventListener('click', () => onSelect(tab.id))
    strip.appendChild(button)
  }
  return strip
}

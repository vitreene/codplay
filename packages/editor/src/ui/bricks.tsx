import { on, unsafeHTML, type Handle } from 'remix/component'
import './ui.css'
import { iconSvg, type IconName } from './icons'
import type { TabSpec } from './tab-strip'

/*
 * Remix renderings of the common bricks. `tab-strip.ts` and `tile.ts` build the same elements for
 * the DOM panels; both write the `ui-*` classes of `ui.css`, which owns every style.
 */

type IconButtonProps = Readonly<{
  id: string
  label: string
  icon: IconName
  onPress: () => void
  disabled?: boolean
  /** Present for a toggle: its pressed state. */
  pressed?: boolean
  className?: string
}>

/** A button that shows only a picto; its label is the accessible name and the hint. */
export function IconButton(handle: Handle<IconButtonProps>) {
  return () => {
    const { id, label, icon, onPress, disabled, pressed, className } = handle.props
    return <button
      id={id}
      type="button"
      className={className ?? 'ui-icon-button'}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      disabled={disabled}
      innerHTML={unsafeHTML(iconSvg(icon))}
      mix={on('click', onPress)}
    />
  }
}

type TileProps = Readonly<{
  id: string
  label: string
  icon: IconName
  onPress: () => void
  disabled?: boolean
  /** Hint, which carries the reason when the tile is disabled. */
  title?: string
}>

/** An action as one cell of a tile grid: its picto over its label. */
export function Tile(handle: Handle<TileProps>) {
  return () => {
    const { id, label, icon, onPress, disabled, title } = handle.props
    return <button
      id={id}
      type="button"
      className="ui-tile"
      title={title ?? label}
      disabled={disabled}
      mix={on('click', onPress)}
    >
      <span className="ui-tile__icon" innerHTML={unsafeHTML(iconSvg(icon))} />
      <span className="ui-tile__label">{label}</span>
    </button>
  }
}

type TabStripProps = Readonly<{
  tabs: readonly TabSpec[]
  active: string
  onSelect: (id: string) => void
  label: string
  /** Gives each tab the id `<tabIdPrefix>-<tab id>` and its panel `<panelIdPrefix>-<tab id>`. */
  tabIdPrefix: string
  panelIdPrefix: string
  /** Added to the strip, for a place that sets its own format. */
  className?: string
}>

/** A strip of tabs, one active: each a picto over its label. */
export function TabStrip(handle: Handle<TabStripProps>) {
  return () => {
    const { tabs, active, onSelect, label, tabIdPrefix, panelIdPrefix, className } = handle.props
    return <div className={className === undefined ? 'ui-tab-strip' : `ui-tab-strip ${className}`} role="tablist" aria-label={label}>
      {tabs.map((tab) => <button
        id={`${tabIdPrefix}-${tab.id}`}
        key={tab.id}
        type="button"
        role="tab"
        aria-selected={tab.id === active}
        aria-controls={`${panelIdPrefix}-${tab.id}`}
        className={tab.id === active ? 'ui-tab ui-tab--active' : 'ui-tab'}
        mix={on('click', () => onSelect(tab.id))}
      >
        {tab.icon !== undefined && <span className="ui-tab__icon" innerHTML={unsafeHTML(iconSvg(tab.icon))} />}
        <span className="ui-tab__label">{tab.label}</span>
      </button>)}
    </div>
  }
}

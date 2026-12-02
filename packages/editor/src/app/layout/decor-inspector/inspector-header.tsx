import { unsafeHTML, type Handle } from 'remix/component'
import { iconSvg } from '../../../ui/icons'
import type { InspectorHeader as InspectorHeaderState } from './decor-inspector-state'

type InspectorHeaderProps = Readonly<{ header: InspectorHeaderState | null }>

/** The head of the inspector: a glyph, the type of what is edited, and its name. */
export function InspectorHeader(handle: Handle<InspectorHeaderProps>) {
  return () => {
    const { header } = handle.props
    if (header === null) return <div id="editor-inspector-header" hidden />
    return <div id="editor-inspector-header" className="editor-inspector-header">
      <div
        className={header.glyph === undefined ? 'editor-inspector-header__glyph' : 'editor-inspector-header__glyph editor-inspector-header__glyph--serif'}
        aria-hidden="true"
        innerHTML={header.icon === undefined ? undefined : unsafeHTML(iconSvg(header.icon))}
      >{header.glyph}</div>
      <div className="editor-inspector-header__text">
        <div id="editor-inspector-title" className="editor-inspector-header__title">{header.title}</div>
        <div id="editor-inspector-subtitle" className="editor-inspector-header__subtitle">{header.subtitle}</div>
      </div>
    </div>
  }
}

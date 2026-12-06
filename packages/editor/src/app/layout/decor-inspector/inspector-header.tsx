import { on, unsafeHTML, type Handle } from 'remix/component'
import { iconSvg } from '../../../ui/icons'
import type { EditorActionsFacade } from '../../facades/editor-actions-facade'
import type { InspectorHeader as InspectorHeaderState } from './decor-inspector-state'

type InspectorHeaderProps = Readonly<{ header: InspectorHeaderState | null; actions: EditorActionsFacade }>

/**
 * The head of the inspector: the glyph of what is edited, and its name. An item's name is a field,
 * written when the author leaves it or presses Enter (one Undo step), and left as it was by Escape;
 * empty, the name derived from the item's contents shows as its placeholder.
 *
 * The field shows the document's name, which a keystroke does not change: the text being typed is
 * kept here, with the item it was typed for, so that a render does not give the document's name back
 * and the name is written to that item even if the selection has moved when the field is left.
 */
export function InspectorHeader(handle: Handle<InspectorHeaderProps>) {
  let draft: Readonly<{ itemId: string; text: string }> | null = null

  /** Writes the name being typed, once. */
  const commit = (): void => {
    if (draft === null) return
    const { itemId, text } = draft
    draft = null
    handle.props.actions.setItemLabel({ itemId, label: text })
    void handle.update()
  }

  return () => {
    const { header } = handle.props
    if (header === null) return <div id="editor-inspector-header" hidden />
    const { rename } = header
    return <div id="editor-inspector-header" className="editor-inspector-header">
      <div
        className={header.glyph === undefined ? 'editor-inspector-header__glyph' : 'editor-inspector-header__glyph editor-inspector-header__glyph--serif'}
        aria-hidden="true"
        innerHTML={header.icon === undefined ? undefined : unsafeHTML(iconSvg(header.icon))}
      >{header.glyph}</div>
      <div className="editor-inspector-header__text">
        {rename === undefined
          ? <div id="editor-inspector-title" className="editor-inspector-header__title">{header.title}</div>
          : <input
            id="editor-inspector-title"
            className="editor-inspector-header__name"
            type="text"
            aria-label="Nom de l’élément"
            autocomplete="off"
            spellcheck={false}
            value={draft !== null && draft.itemId === rename.itemId ? draft.text : rename.label}
            placeholder={rename.placeholder}
            mix={[
              on<HTMLInputElement, 'input'>('input', (event) => {
                draft = { itemId: rename.itemId, text: event.currentTarget.value }
                void handle.update()
              }),
              on<HTMLInputElement, 'change'>('change', commit),
              on<HTMLInputElement, 'keydown'>('keydown', (event) => {
                if (event.key === 'Enter') event.currentTarget.blur()
                if (event.key !== 'Escape') return
                draft = null
                event.currentTarget.value = rename.label
                event.currentTarget.blur()
                void handle.update()
              }),
            ]}
          />}
        {header.subtitle !== undefined && <div id="editor-inspector-subtitle" className="editor-inspector-header__subtitle">{header.subtitle}</div>}
      </div>
    </div>
  }
}

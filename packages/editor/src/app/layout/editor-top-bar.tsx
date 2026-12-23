import { on, unsafeHTML, type Handle } from 'remix/component'
import type { Actor } from 'xstate'
import type { EditorScene } from '../commands/types'
import type { controllerMachine } from '../controller/controller-machine'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import type { DocumentHistoryState } from '../history/document-history'
import type { MediaCatalogue } from '../media/media-catalogue'
import { MEDIA_ACCEPT } from '../media/media-config'
import type { EditorScenePersistence } from '../persistence/editor-scene-persistence'
import { IconButton } from '../../ui/bricks'
import { iconSvg } from '../../ui/icons'
import { sceneMenuState, topBarMenus, type MenuCommand } from './menu-state'

type EditorTopBarProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  actions: EditorActionsFacade
  persistence: EditorScenePersistence
  media: MediaCatalogue
  scene: EditorScene | null
  history: DocumentHistoryState
}>

/** The bar above the page: the application, its menus, the current scene with its save status, undo and redo. */
export function EditorTopBar(handle: Handle<EditorTopBarProps>) {
  const { controller, actions, persistence, media } = handle.props
  let openMenu: string | null = null

  const closeMenu = (): void => {
    if (openMenu === null) return
    openMenu = null
    void handle.update()
  }
  // A menu closes on a press outside it and on Escape.
  const onDocumentPointerDown = (event: PointerEvent): void => {
    if (event.target instanceof Element && event.target.closest('#editor-main-menu') !== null) return
    closeMenu()
  }
  const onDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || openMenu === null) return
    // Consumed: closing the menu is all this Escape does.
    event.preventDefault()
    closeMenu()
  }
  document.addEventListener('pointerdown', onDocumentPointerDown, true)
  document.addEventListener('keydown', onDocumentKeyDown)
  handle.signal.addEventListener('abort', () => {
    document.removeEventListener('pointerdown', onDocumentPointerDown, true)
    document.removeEventListener('keydown', onDocumentKeyDown)
  }, { once: true })

  /** Opens the file chooser of the media import, as the media bin does, for the current scene. */
  const importMedia = (sceneId: string): void => {
    const field = document.createElement('input')
    field.type = 'file'
    field.multiple = true
    field.accept = MEDIA_ACCEPT
    field.addEventListener('change', () => void media.importFiles(sceneId, Array.from(field.files ?? [])))
    field.click()
  }

  return () => {
    const { scene, history } = handle.props
    const catalogue = sceneMenuState(scene, controller.getSnapshot(), persistence)
    const menus = topBarMenus(catalogue, history, scene !== null)

    const run = (command: MenuCommand): void => {
      closeMenu()
      if (command === 'new-scene') actions.createScene()
      else if (command === 'import-media') scene !== null && importMedia(scene.id)
      else if (command === 'delete-scene') scene !== null && actions.deleteScene(scene.id)
      else if (command === 'undo') actions.undo()
      else actions.redo()
    }

    return <header id="editor-top-bar" className="editor-top-bar">
      <div id="editor-brand" className="editor-top-bar__brand">
        <span className="editor-top-bar__logo" aria-hidden="true" innerHTML={unsafeHTML(iconSvg('play'))} />
        <span>CodPlay Editor</span>
      </div>
      <nav id="editor-main-menu" className="editor-top-bar__menus" aria-label="Menu principal">
        {menus.map((menu) => <div key={menu.id} className="editor-menu">
          <button
            id={`editor-menu-${menu.id}`}
            type="button"
            className={openMenu === menu.id ? 'editor-menu__button editor-menu__button--open' : 'editor-menu__button'}
            aria-haspopup="menu"
            aria-expanded={openMenu === menu.id}
            mix={on('click', () => {
              openMenu = openMenu === menu.id ? null : menu.id
              void handle.update()
            })}
          >{menu.label}</button>
          {openMenu === menu.id && <div id={`editor-menu-${menu.id}-popup`} className="editor-menu__popup" role="menu" aria-label={menu.label}>
            {menu.groups.flatMap((group, index) => [
              ...(index === 0 ? [] : [<div key={`separator-${index}`} className="editor-menu__separator" role="separator" />]),
              ...group.map((entry) => <button
                id={`editor-menu-item-${entry.command}`}
                key={entry.command}
                type="button"
                role="menuitem"
                className={entry.danger === true ? 'editor-menu__item editor-menu__item--danger' : 'editor-menu__item'}
                disabled={entry.disabled}
                mix={on('click', () => run(entry.command))}
              >
                <span className="editor-menu__icon" aria-hidden="true" innerHTML={unsafeHTML(iconSvg(entry.icon))} />
                <span className="editor-menu__label">{entry.label}</span>
                {entry.keys !== undefined && <span className="editor-menu__keys">{entry.keys}</span>}
              </button>),
            ])}
          </div>}
        </div>)}
      </nav>
      <div id="editor-scene-heading" className="editor-top-bar__scene">
        <span id="editor-scene-title" className="editor-top-bar__title">{scene?.meta.title ?? 'Aucune scène'}</span>
        <span id="editor-persistence-status" className={`editor-persistence-status editor-persistence-status--${catalogue.status.kind}`} role="status">
          <span className="editor-persistence-status__dot" aria-hidden="true" />{catalogue.status.message}
        </span>
        {catalogue.status.ephemeralSourceCount > 0 && <span id="editor-ephemeral-media-status" role="note">
          Sources média temporaires : {catalogue.status.ephemeralSourceCount}
        </span>}
      </div>
      <div id="editor-top-bar-actions" className="editor-top-bar__actions" role="group" aria-label="Historique">
        <IconButton id="editor-undo" label="Annuler" icon="undo" disabled={!history.canUndo} onPress={() => actions.undo()} />
        <IconButton id="editor-redo" label="Rétablir" icon="redo" disabled={!history.canRedo} onPress={() => actions.redo()} />
      </div>
    </header>
  }
}

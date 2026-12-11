/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'remix/component/test'
import { jsx } from 'remix/component/jsx-runtime'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { EditorTopBar } from '../../src/app/layout/editor-top-bar'
import { MediaCatalogue } from '../../src/app/media/media-catalogue'
import { EditorScenePersistence } from '../../src/app/persistence/editor-scene-persistence'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'

describe('top bar', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let view: ReturnType<typeof render>
  const persistence = new EditorScenePersistence()
  const media = new MediaCatalogue({ fetch: async () => Response.json({ media: [] }), readSize: async () => null, ensureSceneSaved: async () => undefined })

  beforeEach(() => {
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    actions.loadScene(createEmptyEditorScene('Ma scène'))
    view = render(bar())
    view.root.flush()
  })

  afterEach(() => {
    view.cleanup()
    actions.destroy()
    controller.stop()
  })

  /** Renders the bar from the controller and history snapshots, as AppLayout does. */
  function bar() {
    return jsx(EditorTopBar, { controller, actions, persistence, media, scene: controller.getSnapshot().context.scene, history: actions.getHistoryState() })
  }
  const rerender = () => {
    view.root.render(bar())
    view.root.flush()
  }
  const button = (id: string) => view.container.querySelector<HTMLButtonElement>(`#${id}`)!
  /** Opens a menu the way the author does and returns its entries by id. */
  const openMenu = (id: 'file' | 'edit') => {
    button(`editor-menu-${id}`).click()
    view.root.flush()
    return [...view.container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
  }

  it('names the application and the current scene, with its save status', () => {
    expect(view.container.querySelector('#editor-brand')?.textContent).toContain('CodPlay Editor')
    expect(view.container.querySelector('#editor-scene-title')?.textContent).toBe('Ma scène')
    expect(view.container.querySelector('#editor-persistence-status')?.getAttribute('role')).toBe('status')
  })

  it('offers undo and redo as picto buttons, named for assistive tools', () => {
    expect(['editor-undo', 'editor-redo'].map((id) => button(id).getAttribute('aria-label'))).toEqual(['Annuler', 'Rétablir'])
    expect(['editor-undo', 'editor-redo'].every((id) => button(id).querySelector('svg') !== null)).toBe(true)
  })

  it('enables undo after an edit, undoes it, then enables redo', () => {
    expect([button('editor-undo').disabled, button('editor-redo').disabled]).toEqual([true, true])
    const itemsBefore = controller.getSnapshot().context.scene?.items
    actions.runCommand({ name: 'createItem', args: { itemId: 'born', geometry: {}, introTimeMs: 0 } })
    rerender()
    expect(button('editor-undo').disabled).toBe(false)
    button('editor-undo').click()
    rerender()
    expect([button('editor-undo').disabled, button('editor-redo').disabled]).toEqual([true, false])
    expect(controller.getSnapshot().context.scene?.items).toEqual(itemsBefore)
  })

  it('lists the menus File and Edit, closed at first', () => {
    const menus = [...view.container.querySelectorAll<HTMLButtonElement>('#editor-main-menu > .editor-menu > button')]
    expect(menus.map((menu) => [menu.textContent, menu.getAttribute('aria-expanded')])).toEqual([['Fichier', 'false'], ['Édition', 'false']])
    expect(view.container.querySelector('[role="menu"]')).toBeNull()
  })

  it('opens the File menu with the scene entries, the one that cannot run disabled', () => {
    const entries = openMenu('file')
    expect(button('editor-menu-file').getAttribute('aria-expanded')).toBe('true')
    expect(entries.map((entry) => [entry.querySelector('.editor-menu__label')?.textContent, entry.disabled])).toEqual([
      ['Nouvelle scène', false],
      ['Importer des médias…', false],
      ['Supprimer la scène', true],
    ])
    expect(view.container.querySelectorAll('[role="separator"]')).toHaveLength(2)
  })

  it('opens the Edit menu with the history entries and the keystroke that works', () => {
    const entries = openMenu('edit')
    expect(entries.map((entry) => [entry.querySelector('.editor-menu__label')?.textContent, entry.querySelector('.editor-menu__keys')?.textContent, entry.disabled]))
      .toEqual([['Annuler', '⌘Z', true], ['Rétablir', '⇧⌘Z', true]])
  })

  it('runs an entry and closes the menu', () => {
    const before = controller.getSnapshot().context.scene?.id
    openMenu('file')
    button('editor-menu-item-new-scene').click()
    rerender()
    expect(controller.getSnapshot().context.scene?.id).not.toBe(before)
    expect(view.container.querySelector('[role="menu"]')).toBeNull()
  })

  it('closes the open menu on Escape and on a press outside it, not on a press inside', () => {
    openMenu('file')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    view.root.flush()
    expect(view.container.querySelector('[role="menu"]')).toBeNull()

    openMenu('file')
    button('editor-menu-file').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    view.root.flush()
    expect(view.container.querySelector('[role="menu"]')).not.toBeNull()
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    view.root.flush()
    expect(view.container.querySelector('[role="menu"]')).toBeNull()
  })
})

/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'remix/component/test'
import { jsx } from 'remix/component/jsx-runtime'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { EditorMenuRegion } from '../../src/app/layout/editor-menu-region'
import { MediaCatalogue } from '../../src/app/media/media-catalogue'
import { EditorScenePersistence } from '../../src/app/persistence/editor-scene-persistence'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'

describe('tabs of the editor menu', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let views: Array<ReturnType<typeof render>>

  beforeEach(() => {
    views = []
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    actions.loadScene(createEmptyEditorScene('Menu'))
  })

  afterEach(() => {
    views.forEach((view) => view.cleanup())
    actions.destroy()
    controller.stop()
  })

  /** Mounts the menu as AppLayout does. */
  function mountMenu() {
    const view = render(jsx(EditorMenuRegion, {
      controller,
      actions,
      persistence: new EditorScenePersistence(),
      media: new MediaCatalogue({ fetch: async () => Response.json({ media: [] }), readSize: async () => null, ensureSceneSaved: async () => undefined }),
      scene: controller.getSnapshot().context.scene,
    }))
    view.root.flush()
    views.push(view)
    return view
  }
  const tabs = (view: ReturnType<typeof render>) => [...view.container.querySelectorAll<HTMLElement>('[role="tab"]')]
  const visiblePanels = (view: ReturnType<typeof render>) => [...view.container.querySelectorAll<HTMLElement>('[role="tabpanel"]')].filter((panel) => !panel.hidden).map((panel) => panel.id)
  const choose = (view: ReturnType<typeof render>, id: string) => {
    view.container.querySelector<HTMLElement>(`#editor-menu-tab-${id}`)!.click()
    view.root.flush()
  }

  it('separates the stories, the scenes, the creation and the media bin, and opens on the stories', () => {
    const view = mountMenu()
    expect(tabs(view).map((tab) => [tab.textContent, tab.getAttribute('aria-selected')])).toEqual([['Scène', 'true'], ['Scènes', 'false'], ['Créer', 'false'], ['Chutier', 'false']])
    expect(visiblePanels(view)).toEqual(['editor-menu-panel-stories'])
    const inside = (panel: string, selector: string) => view.container.querySelector(`#editor-menu-panel-${panel} ${selector}`) !== null
    expect(inside('stories', '#editor-story-list')).toBe(true)
    expect(inside('scene', '#editor-scene-list')).toBe(true)
    expect(inside('scene', '#editor-create-scene')).toBe(true)
    expect(inside('create', '#editor-create-block')).toBe(true)
    expect(inside('create', '#editor-create-text')).toBe(true)
    expect(inside('create', '#editor-create-capsule')).toBe(true)
    expect(inside('bin', '#editor-media-bin')).toBe(true)
    expect(inside('scene', '#editor-create-block')).toBe(false)
    expect(view.container.querySelector('#editor-undo')).toBeNull()
  })

  it('shows the panel of the chosen tab only', () => {
    const view = mountMenu()
    choose(view, 'create')
    expect(visiblePanels(view)).toEqual(['editor-menu-panel-create'])
    expect(tabs(view).map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true', 'false'])
    choose(view, 'bin')
    expect(visiblePanels(view)).toEqual(['editor-menu-panel-bin'])
  })

  it('keeps the same media bin when the author comes back to it', () => {
    const view = mountMenu()
    choose(view, 'bin')
    const bin = view.container.querySelector('#editor-media-bin')
    choose(view, 'create')
    choose(view, 'bin')
    expect(view.container.querySelector('#editor-media-bin')).toBe(bin)
  })

  it('offers the four creations as tiles, a picto over a label', () => {
    const view = mountMenu()
    const tiles = [...view.container.querySelectorAll<HTMLButtonElement>('#editor-item-actions .ui-tile')]
    expect(tiles.map((tile) => tile.querySelector('.ui-tile__label')?.textContent)).toEqual(['Bloc', 'Texte', 'Capsule', 'Story'])
    expect(tiles.every((tile) => tile.querySelector('.ui-tile__icon svg') !== null)).toBe(true)
  })
})

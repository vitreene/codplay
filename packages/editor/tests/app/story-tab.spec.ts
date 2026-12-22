/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'remix/component/test'
import { jsx } from 'remix/component/jsx-runtime'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { editedSceneOf } from '../../src/app/controller/edited-scene'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { EditorMenuRegion } from '../../src/app/layout/editor-menu-region'
import { storyTabState } from '../../src/app/layout/story-tab/story-tab-state'
import { MediaCatalogue } from '../../src/app/media/media-catalogue'
import { EditorScenePersistence } from '../../src/app/persistence/editor-scene-persistence'
import { ROOT_PLACEMENT_GRID } from '../../src/app/commands/root-placement-commands'
import { STORY_BLOCK_GEOMETRY } from '../../src/story-model/constants'
import { emptyRootScene } from '../story-model/new-scene-fixture'
import { storyScene } from '../story-model/story-scene-fixture'

/** The root of a story where items are created: the fine grid, like the root of a new story. */
const STORY_ROOT = {
  kind: 'card' as const,
  distribution: { mode: 'stagger' as const, staggerInMs: 0, staggerOutMs: 0 },
  grid: { ...ROOT_PLACEMENT_GRID['fine-grid'] },
}

describe('« Scène » tab — the stories of the scene', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let views: Array<ReturnType<typeof render>>

  beforeEach(() => {
    views = []
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
  })

  afterEach(() => {
    views.forEach((view) => view.cleanup())
    actions.destroy()
    controller.stop()
  })

  const context = () => controller.getSnapshot().context

  /** Mounts the menu as AppLayout does, and renders it again after each change of the controller. */
  function mountMenu() {
    const props = () => ({
      controller,
      actions,
      persistence: new EditorScenePersistence(),
      media: new MediaCatalogue({ fetch: async () => Response.json({ media: [] }), readSize: async () => null, ensureSceneSaved: async () => undefined }),
      scene: editedSceneOf(context()),
      getAuthorTimeMs: () => 0,
    })
    const view = render(jsx(EditorMenuRegion, props()))
    view.root.flush()
    views.push(view)
    return {
      view,
      /** Presses a control, then lets the menu read the controller again. */
      press(selector: string) {
        view.container.querySelector<HTMLElement>(selector)!.click()
        view.root.render(jsx(EditorMenuRegion, props()))
        view.root.flush()
      },
      rows: () => [...view.container.querySelectorAll<HTMLElement>('#editor-story-list .editor-scene-option')].map((row) => [row.textContent, row.getAttribute('aria-current')]),
    }
  }

  it('lists the layout then the stories, the edited one highlighted, and names an unused story', () => {
    actions.loadScene({ ...storyScene(), stories: { ...storyScene().stories, 'story-3': { id: 'story-3', label: 'Story 3' } } })
    const menu = mountMenu()
    expect(menu.rows()).toEqual([['Layout', 'false'], ['Story 1', 'true'], ['Story 2', 'false'], ['Story 3non utilisée', 'false']])
  })

  it('opens the story the author chooses', () => {
    actions.loadScene(storyScene())
    const menu = mountMenu()
    menu.press('#editor-story-option-story-2')
    expect(context().editedStoryId).toBe('story-2')
    expect(menu.rows().map(([, current]) => current)).toEqual(['false', 'false', 'true'])
    menu.press('#editor-story-option-scene-layout')
    expect(context().editedStoryId).toBe('scene-layout')
  })

  it('creates a story, a copy of one, and edits the new story', () => {
    actions.loadScene(storyScene())
    const menu = mountMenu()
    menu.press('#editor-new-story')
    expect(Object.keys(context().scene!.stories!)).toHaveLength(3)
    expect(context().editedStoryId).not.toBe('story-1')
    expect(context().scene!.stories![context().editedStoryId!]!.label).toBe('Story 3')

    menu.press('#editor-story-duplicate-story-1')
    expect(Object.values(context().scene!.stories!).map((story) => story.label)).toContain('Story 1 (copie)')
    expect(menu.view.container.querySelector('#editor-story-duplicate-scene-layout')).toBeNull()
  })

  it('switches between the scene and the graph with one button, which says what it does', () => {
    actions.loadScene(storyScene())
    const menu = mountMenu()
    const button = () => menu.view.container.querySelector<HTMLButtonElement>('#editor-story-graph-toggle')!
    expect(button().textContent?.trim()).toBe('Graphe des stories')
    expect(button().title).toContain('graphe des stories')
    expect(button().disabled).toBe(false)
    menu.press('#editor-story-graph-toggle')
    expect(controller.getSnapshot().matches('graph')).toBe(true)
    expect(button().textContent?.trim()).toBe('Scène')
    menu.press('#editor-story-graph-toggle')
    expect(controller.getSnapshot().matches('graph')).toBe(false)
    expect(button().textContent?.trim()).toBe('Graphe des stories')
  })

  it('has no graph to open for a scene without stories', () => {
    actions.loadScene(emptyRootScene('Sans stories'))
    const menu = mountMenu()
    expect(menu.view.container.querySelector<HTMLButtonElement>('#editor-story-graph-toggle')!.disabled).toBe(true)
  })

  it('locks the switching and the creation while the player runs or an item is being traced', () => {
    expect(storyTabState(storyScene(), 'story-1', true).locked).toBe(true)
    actions.loadScene(storyScene())
    const menu = mountMenu()
    expect(menu.view.container.querySelector<HTMLButtonElement>('#editor-new-story')!.disabled).toBe(false)
  })

  it('only says so for a scene without stories, and creates no story block there', () => {
    actions.loadScene(emptyRootScene('Sans stories'))
    const menu = mountMenu()
    expect(menu.view.container.querySelector('#editor-story-empty')).not.toBeNull()
    expect(menu.view.container.querySelector<HTMLButtonElement>('#editor-new-story')!.disabled).toBe(true)
    expect(menu.view.container.querySelector<HTMLButtonElement>('#editor-create-story')!.disabled).toBe(true)
  })

  it('creates an empty story block in the edited story from the creation tab', () => {
    const scene = storyScene()
    actions.loadScene({ ...scene, stories: { ...scene.stories, 'story-1': { ...scene.stories!['story-1']!, rootCapsule: STORY_ROOT } } })
    const menu = mountMenu()
    menu.press('#editor-menu-tab-create')
    menu.press('#editor-create-story')
    const [created] = context().selection.itemIds
    expect(context().failure).toBeNull()
    const block = context().scene!.items.find((item) => item.id === created)!
    expect(block).toMatchObject({ type: 'story', storyId: 'story-1', storyBlock: { storyId: null } })
    // The block is born over the whole scene, with a geometry of its own like any item.
    expect(context().scene!.decors[block.initialDecorId]!.offset).toMatchObject({ translate: { x: 0, y: 0 }, width: 100, height: STORY_BLOCK_GEOMETRY.height })
  })
})

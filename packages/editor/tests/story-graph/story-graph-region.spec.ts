/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'remix/component/test'
import { jsx } from 'remix/component/jsx-runtime'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { StoryGraphRegion } from '../../src/app/story-graph/story-graph-region'
import { storyScene } from '../story-model/story-scene-fixture'

/** Lets the graph draw: Rete adds its nodes and links one after the other, asynchronously. */
async function drawn(): Promise<void> {
  for (let turn = 0; turn < 60; turn += 1) await new Promise((resolve) => setTimeout(resolve, 5))
}

describe('the graph region, in the real controller', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let view: ReturnType<typeof render>

  beforeEach(() => {
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    actions.loadScene(storyScene())
  })

  afterEach(() => {
    view.cleanup()
    actions.destroy()
    controller.stop()
  })

  /** Mounts the region as AppLayout does, and reads the controller again after each change. */
  function mount() {
    const props = () => ({ controller, actions, scene: controller.getSnapshot().context.scene, open: controller.getSnapshot().matches('graph') })
    view = render(jsx(StoryGraphRegion, props()))
    view.root.flush()
    return () => { view.root.render(jsx(StoryGraphRegion, props())); view.root.flush() }
  }

  it('draws nothing while the scene is shown', () => {
    mount()
    expect(view.container.querySelector('#editor-story-graph')).toBeNull()
  })

  it('draws a node for the layout and each story, and a link from each block to the story it shows', async () => {
    const refresh = mount()
    actions.showStoryGraph(true)
    refresh()
    await drawn()
    expect([...view.container.querySelectorAll('.story-graph-node')].map((node) => node.id)).toEqual([
      'story-graph-node-scene-layout', 'story-graph-node-story-1', 'story-graph-node-story-2',
    ])
    // Rete hosts each node and each link in an element of its own; a link is drawn once the layout gives the position
    // of its two ports, which jsdom has not (Safari checks the drawing).
    expect(view.container.querySelector('.story-graph-canvas > div')!.children).toHaveLength(5)
    // The layout shows its block, the stories theirs; the story no block shows is told so.
    expect(view.container.querySelector('#story-graph-block-block-1')).not.toBeNull()
    expect(view.container.querySelector('#story-graph-node-kind-scene-layout')?.textContent).toBe('LAYOUT')
    expect(view.container.querySelector('#editor-story-graph-hint')?.textContent).toContain('Chaque lien relie un bloc')
  })

  it('opens the story the author clicks in the scene, and closes the graph', async () => {
    const refresh = mount()
    actions.showStoryGraph(true)
    refresh()
    await drawn()
    view.container.querySelector<HTMLButtonElement>('#story-graph-node-open-story-2')!.click()
    expect(controller.getSnapshot().context.editedStoryId).toBe('story-2')
    expect(controller.getSnapshot().matches('graph')).toBe(false)
    refresh()
    expect(view.container.querySelector('#editor-story-graph')).toBeNull()
  })

  it('gives the scene back with its button, changing nothing in the document', async () => {
    const refresh = mount()
    const before = controller.getSnapshot().context.scene
    actions.showStoryGraph(true)
    refresh()
    await drawn()
    view.container.querySelector<HTMLButtonElement>('#editor-story-graph-back')!.click()
    expect(controller.getSnapshot().matches('graph')).toBe(false)
    expect(controller.getSnapshot().context.scene).toBe(before)
    expect(controller.getSnapshot().context.editedStoryId).toBe('story-1')
  })
})

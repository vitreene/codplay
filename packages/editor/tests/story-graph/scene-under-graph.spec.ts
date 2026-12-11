// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { createSceneSelectionHandler } from '../../src/app/bridges/scene-selection'
import type { EditorPlayerPresentationFrame } from '../../src/app/commands/editor-player-command-facade'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { EDITOR_V2_STORY_ID } from '../../src/builder-v2/types'
import { emptyRootScene } from '../story-model/new-scene-fixture'

/** A primary press of the pointer, as the scene selection reads it. */
function press(clientX: number, clientY: number): PointerEvent {
  const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX, clientY })
  Object.defineProperties(event, { isPrimary: { value: true }, pointerId: { value: 1 }, buttons: { value: 1 } })
  return event as unknown as PointerEvent
}

describe('the scene under the graph of the stories', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let region: HTMLElement
  let handler: (event: PointerEvent) => void

  beforeEach(() => {
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    actions.loadScene(emptyRootScene())
    actions.runCommand({ name: 'createItem', args: { geometry: {} } })
    const itemId = controller.getSnapshot().context.scene!.items[0]!.id
    actions.clearSelection()

    region = document.createElement('section')
    region.id = 'editor-scene-region'
    Object.defineProperties(region, {
      clientWidth: { configurable: true, value: 400 },
      clientHeight: { configurable: true, value: 400 },
      getBoundingClientRect: {
        configurable: true,
        value: () => ({ x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 400, width: 400, height: 400, toJSON: () => ({}) }),
      },
    })
    document.body.append(region)
    const presentation: EditorPlayerPresentationFrame = {
      timeMs: 0,
      playerTimeMs: 0,
      items: [{
        itemId: `${EDITOR_V2_STORY_ID}:${itemId}`,
        pose: { origin: { x: 100, y: 100 }, matrix: { a: 1, b: 0, c: 0, d: 1 }, localWidth: 100, localHeight: 100 },
        representation: 'source',
        progress: 0,
      }],
    }
    handler = createSceneSelectionHandler(controller, actions, { getSceneHost: () => region, presentation: { get: () => presentation } })
    document.addEventListener('pointerdown', handler, true)
  })

  afterEach(() => {
    document.removeEventListener('pointerdown', handler, true)
    region.remove()
    actions.destroy()
    controller.stop()
  })

  const selected = () => controller.getSnapshot().context.selection.itemIds

  it('selects the item under the pointer while the scene is shown', () => {
    region.dispatchEvent(press(150, 150))
    expect(selected()).toHaveLength(1)
  })

  it('selects nothing, and clears nothing, while the graph is shown: a click on it is not a click on the scene', () => {
    const itemId = controller.getSnapshot().context.scene!.items[0]!.id
    actions.selectItem([itemId])
    actions.showStoryGraph(true)
    const graph = document.createElement('div')
    graph.id = 'editor-story-graph'
    region.append(graph)

    graph.dispatchEvent(press(150, 150))
    expect(selected()).toEqual([itemId])
    graph.dispatchEvent(press(350, 350))
    expect(selected()).toEqual([itemId])
  })

  it('selects nothing from the scene either, when nothing was selected', () => {
    actions.showStoryGraph(true)
    region.dispatchEvent(press(150, 150))
    expect(selected()).toEqual([])
  })
})

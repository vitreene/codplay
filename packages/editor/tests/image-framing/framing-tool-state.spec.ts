import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import type { EditorScene } from '../../src/app/commands/types'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'

/** Two images, so that a selection can change from one to the other. */
function scene(): EditorScene {
  const image = (id: string, order: string) => ({
    id, type: 'image' as const, parentId: null, order, visible: true, contentId: `${id}-content`, initialDecorId: `${id}-decor`,
    keyframes: [{ id: `${id}-in`, timeMs: 0, decorId: `${id}-decor`, channel: 'pose' as const }],
  })
  return {
    id: 'framing-tool',
    meta: { title: 'Framing tool', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    items: [image('first', 'a'), image('second', 'b')],
    contents: {
      'first-content': { id: 'first-content', type: 'image', source: '/media/first.png' },
      'second-content': { id: 'second-content', type: 'image', source: '/media/second.png' },
    },
    decors: {
      root: { id: 'root' },
      'first-decor': { id: 'first-decor', offset: { translate: { x: 10, y: 10 }, width: 30, height: 20 } },
      'second-decor': { id: 'second-decor', offset: { translate: { x: 50, y: 10 }, width: 30, height: 20 } },
    },
    zones: {},
    markerTracks: {},
  }
}

describe('image framing tool of the controller', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  const framing = () => actor.getSnapshot().context.imageFraming

  beforeEach(() => {
    actor = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(actor)
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
  })

  afterEach(() => {
    actions.destroy()
    actor.stop()
  })

  it('is off at first, and toggles from the facade', () => {
    expect(framing()).toBe(false)
    actions.selectItem(['first'])
    actions.toggleImageFraming()
    expect(framing()).toBe(true)
    actions.toggleImageFraming()
    expect(framing()).toBe(false)
  })

  it('ends when another item is selected, or the selection is cleared', () => {
    actions.selectItem(['first'])
    actions.toggleImageFraming()
    actions.selectItem(['second'])
    expect(framing()).toBe(false)

    actions.toggleImageFraming()
    actions.clearSelection()
    expect(framing()).toBe(false)
  })

  it('needs an item to frame', () => {
    actions.toggleImageFraming()
    expect(framing()).toBe(false)
  })

  it('is never part of the document: no history step, no scene change', () => {
    actions.selectItem(['first'])
    const before = actor.getSnapshot().context.scene
    actions.toggleImageFraming()
    expect(actor.getSnapshot().context.scene).toBe(before)
    expect(actions.getHistoryState().canUndo).toBe(false)
  })
})

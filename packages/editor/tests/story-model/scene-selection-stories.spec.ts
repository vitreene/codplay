// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { createSceneSelectionHandler } from '../../src/app/bridges/scene-selection'
import { storyScene } from './story-scene-fixture'

/** A primary press, as the stage receives it, with the Alt and Shift keys as asked. */
function press(keys: Readonly<{ alt?: boolean; shift?: boolean }> = {}): PointerEvent {
  const event = new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 50, clientY: 50, altKey: keys.alt ?? false, shiftKey: keys.shift ?? false })
  Object.defineProperties(event, { isPrimary: { value: true }, pointerId: { value: 1 }, buttons: { value: 1 } })
  return event as unknown as PointerEvent
}

describe('clicking on the scene while a document with stories is edited', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let handler: ((event: PointerEvent) => void) | undefined
  afterEach(() => {
    if (handler !== undefined) document.removeEventListener('pointerdown', handler, true)
    delete (document as { elementsFromPoint?: unknown }).elementsFromPoint
    actor?.stop()
    document.body.replaceChildren()
    actor = handler = undefined
  })

  /** The stage with one element per `[runtime id, opacity]`, top of the stack first, and the controller on the fixture. */
  function stage(stack: ReadonlyArray<readonly [string, string]>) {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: storyScene() })
    const region = document.createElement('section')
    region.id = 'editor-scene-region'
    document.body.append(region)
    // The elements are nested like the persos of the player: the first one is the innermost of the stack list.
    const elements = stack.map(([id, opacity]) => {
      const element = document.createElement('div')
      element.setAttribute('data-item-id', `story-main:${id}`)
      element.style.opacity = opacity
      region.append(element)
      return element
    })
    // jsdom lays nothing out: the stack that the browser computes under the pointer is given.
    ;(document as { elementsFromPoint?: unknown }).elementsFromPoint = () => [...elements, region]
    handler = createSceneSelectionHandler(actor, new EditorActionsFacade(actor), {
      getSceneHost: () => region,
      presentation: { get: () => null },
    })
    document.addEventListener('pointerdown', handler, true)
    return { elements, selected: () => actor!.getSnapshot().context.selection.itemIds }
  }

  it('selects the item that is shown under a block of another story that is on top', () => {
    const { elements, selected } = stage([['block-1', '0'], ['text-1', '1']])
    elements[0]!.dispatchEvent(press())
    expect(selected()).toEqual(['text-1'])
  })

  it('goes through the items that are not shown at that time, whatever the story they belong to', () => {
    const { elements, selected } = stage([['block-1', '1'], ['text-2', '0'], ['block-2', '0'], ['text-1', '1']])
    elements[0]!.dispatchEvent(press())
    expect(selected()).toEqual(['text-1'])
  })

  it('takes an item for hidden when an ancestor is hidden, since the opacity multiplies', () => {
    const { elements, selected } = stage([['text-1', '1'], ['extra', '1']])
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { itemId: 'extra', geometry: {} } } })
    // `text-1` is fully opaque itself, but sits in a hidden parent: it shows nothing, `extra` below does.
    const hiddenParent = document.createElement('div')
    hiddenParent.style.opacity = '0'
    elements[0]!.parentElement!.append(hiddenParent)
    hiddenParent.append(elements[0]!)
    elements[0]!.dispatchEvent(press())
    expect(selected()).toEqual(['extra'])
  })

  it('still selects an item of the edited story when nothing else is shown there', () => {
    const { elements, selected } = stage([['text-1', '0']])
    elements[0]!.dispatchEvent(press())
    expect(selected()).toEqual(['text-1'])
  })

  it('never selects a story block by the pointer, even when it is the only thing under it', () => {
    const { elements, selected } = stage([['block-2', '1']])
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['text-1'] })
    elements[0]!.dispatchEvent(press())
    // The block takes no selection; a click on what is not an item clears it, as anywhere else.
    expect(selected()).toEqual([])
  })

  it('selects the item under a story block that is above it and shown', () => {
    const { elements, selected } = stage([['block-2', '1'], ['text-1', '1']])
    elements[0]!.dispatchEvent(press())
    expect(selected()).toEqual(['text-1'])
  })

  it('does not select the block of a nested story when its content, edited elsewhere, is what lies under the pointer', () => {
    const { elements, selected } = stage([['text-2', '1'], ['block-2', '1']])
    elements[0]!.dispatchEvent(press())
    expect(selected()).toEqual([])
  })

  it('selects nothing when only items of other stories are under the pointer', () => {
    const { elements, selected } = stage([['text-2', '1'], ['block-1', '1']])
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['text-1'] })
    elements[0]!.dispatchEvent(press())
    expect(selected()).toEqual([])
  })
})

describe('Alt-click cycles through the items stacked under the pointer, the story blocks included', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let handler: ((event: PointerEvent) => void) | undefined
  afterEach(() => {
    if (handler !== undefined) document.removeEventListener('pointerdown', handler, true)
    delete (document as { elementsFromPoint?: unknown }).elementsFromPoint
    actor?.stop()
    document.body.replaceChildren()
    actor = handler = undefined
  })

  /**
   * The stage over story 1: its `block-2` (which holds story 2) over `text-1`, with `extra` under both. `hidden`
   * names an element that is not shown at that time. The first element is the topmost.
   */
  function stage(hidden: readonly string[] = []) {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: storyScene() })
    actor.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { itemId: 'extra', geometry: {} } } })
    const region = document.createElement('section')
    region.id = 'editor-scene-region'
    document.body.append(region)
    const elements = ['block-2', 'text-1', 'extra'].map((id) => {
      const element = document.createElement('div')
      element.setAttribute('data-item-id', `story-main:${id}`)
      element.style.opacity = hidden.includes(id) ? '0' : '1'
      region.append(element)
      return element
    })
    // The cs of the selected item is above the scene, in the overlay layer.
    const frameBody = document.createElement('div')
    frameBody.setAttribute('data-selection-frame', 'text-1')
    const frameHandle = document.createElement('div')
    frameBody.append(frameHandle)
    region.append(frameBody)
    ;(document as { elementsFromPoint?: unknown }).elementsFromPoint = () => [frameHandle, frameBody, ...elements, region]
    handler = createSceneSelectionHandler(actor, new EditorActionsFacade(actor), {
      getSceneHost: () => region,
      presentation: { get: () => null },
    })
    document.addEventListener('pointerdown', handler, true)
    return { elements, frameBody, frameHandle, selected: () => actor!.getSnapshot().context.selection.itemIds }
  }

  it('starts at the top of the stack when nothing of it is selected, and the block is a candidate there', () => {
    const { elements, selected } = stage()
    elements[2]!.dispatchEvent(press({ alt: true }))
    expect(selected()).toEqual(['block-2'])
  })

  it('goes down the stack at each Alt-click, then back to the top', () => {
    const { elements, selected } = stage()
    const seen = [1, 2, 3, 4].map(() => {
      elements[2]!.dispatchEvent(press({ alt: true }))
      return selected()[0]
    })
    expect(seen).toEqual(['block-2', 'text-1', 'extra', 'block-2'])
  })

  it('goes up the stack with Alt+Shift', () => {
    const { elements, selected } = stage()
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['text-1'] })
    elements[2]!.dispatchEvent(press({ alt: true, shift: true }))
    expect(selected()).toEqual(['block-2'])
    elements[2]!.dispatchEvent(press({ alt: true, shift: true }))
    expect(selected()).toEqual(['extra'])
  })

  it('skips what is not shown at that time', () => {
    const { elements, selected } = stage(['text-1'])
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['block-2'] })
    elements[2]!.dispatchEvent(press({ alt: true }))
    expect(selected()).toEqual(['extra'])
  })

  it('cycles from the frame of the selected item, which lies over the stack, but leaves its handles to their own Alt-click', () => {
    const { frameBody, frameHandle, selected } = stage()
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['text-1'] })
    frameBody.dispatchEvent(press({ alt: true }))
    expect(selected()).toEqual(['extra'])
    frameHandle.dispatchEvent(press({ alt: true }))
    expect(selected()).toEqual(['extra'])
  })

  it('does not let a plain click reach the block: it only takes the Alt-click', () => {
    const { elements, selected } = stage()
    // The press lands on the block, the topmost element: the item under it takes it.
    elements[0]!.dispatchEvent(press())
    expect(selected()).toEqual(['text-1'])
  })
})

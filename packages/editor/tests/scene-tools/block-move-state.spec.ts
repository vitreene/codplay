/** @vitest-environment jsdom */

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import type { EditorScene } from '../../src/app/commands/types'
import { createToolWorld, waitTurns, type ToolWorld } from './tool-world'

beforeAll(() => {
  if (typeof HTMLElement.prototype.setPointerCapture !== 'function') {
    HTMLElement.prototype.setPointerCapture = function (): void {}
    HTMLElement.prototype.hasPointerCapture = function (): boolean { return false }
    HTMLElement.prototype.releasePointerCapture = function (): void {}
  }
})

describe('moving a block, in the controller', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy(); actor?.stop(); actor = actions = undefined })

  function started() {
    actor = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(actor)
    return actions
  }
  const tagged = () => actor!.getSnapshot().hasTag('blockMove')

  it('is a state from the press on the move control: a press that moves nothing leaves it by the release', () => {
    const facade = started()
    facade.pressBlockMove()
    expect([tagged(), actor!.getSnapshot().matches('blockMovePressed')]).toEqual([true, true])
    facade.releaseBlockMove()
    expect([tagged(), actor!.getSnapshot().matches('idle')]).toEqual([false, true])
  })

  it('goes on as an editing gesture when the block moves, and the release that follows the commit changes nothing', () => {
    const facade = started()
    facade.pressBlockMove()
    facade.beginAuthorGesture()
    expect(actor!.getSnapshot().matches({ editing: 'blockMove' })).toBe(true)
    expect(tagged()).toBe(true)
    // The history reads the same state: a block move is an editing gesture, undo and redo wait for it.
    expect(actor!.getSnapshot().matches('editing')).toBe(true)

    facade.endAuthorGesture()
    expect(actor!.getSnapshot().matches('idle')).toBe(true)
    facade.releaseBlockMove()
    expect(actor!.getSnapshot().matches('idle')).toBe(true)
    expect(tagged()).toBe(false)
  })

  it('leaves a plain editing gesture without the tag', () => {
    const facade = started()
    facade.beginAuthorGesture()
    expect(actor!.getSnapshot().matches({ editing: 'free' })).toBe(true)
    expect(tagged()).toBe(false)
    facade.pressBlockMove()
    expect(actor!.getSnapshot().matches({ editing: 'free' })).toBe(true)
  })

  it('is left when the author plays', () => {
    const facade = started()
    facade.pressBlockMove()
    actor!.send({ type: 'TELCO_ACTION_REQUEST' })
    expect(actor!.getSnapshot().matches('playing')).toBe(true)
    expect(tagged()).toBe(false)
  })
})

/** A fine root grid, one free block. */
function fineGridScene(): EditorScene {
  return {
    id: 'move',
    meta: { title: 'Déplacement', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
    items: [{ id: 'item', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'decor', keyframes: [] }],
    contents: {},
    decors: { decor: { id: 'decor', offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 } } },
    zones: {},
    markerTracks: {},
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 90, cols: 160 } },
  }
}

describe('the zone overlay, while a block is moved', () => {
  let world: ToolWorld | undefined
  afterEach(() => { world?.destroy(); world = undefined })

  const gridShown = (): boolean => {
    const grid = world!.sceneRoot.querySelector<HTMLElement>('[data-zone-editor-grid-background]')
    return grid !== null && grid.style.display !== 'none'
  }

  it('shows the targets from the press, and hides them when the gesture ends', async () => {
    world = await createToolWorld(fineGridScene(), 'item')
    world.actor.send({ type: 'SET_AUTHORING_MODE', mode: 'block' })
    await waitTurns()
    expect(gridShown()).toBe(false)

    world.actions.pressBlockMove()
    await waitTurns()
    expect(gridShown()).toBe(true)

    world.actions.releaseBlockMove()
    await waitTurns()
    expect(gridShown()).toBe(false)
  })
})

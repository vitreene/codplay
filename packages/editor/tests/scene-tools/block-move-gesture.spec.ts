/** @vitest-environment jsdom */

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { EditorScene } from '../../src/app/commands/types'
import { createToolWorld, waitTurns, type ToolWorld } from './tool-world'

beforeAll(() => {
  if (typeof HTMLElement.prototype.setPointerCapture !== 'function') {
    HTMLElement.prototype.setPointerCapture = function (): void {}
    HTMLElement.prototype.hasPointerCapture = function (): boolean { return false }
    HTMLElement.prototype.releasePointerCapture = function (): void {}
  }
})

/** A grid capsule with one child, which the capsule places: the child is moved by the move control of a block. */
function capsuleChildScene(): EditorScene {
  const base = { visible: true, contentId: null, initialDecorId: 'decor', keyframes: [] }
  return {
    id: 'move-gesture',
    meta: { title: 'Geste', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
    items: [
      { ...base, id: 'capsule', type: 'capsule', parentId: null, order: 'a', capsule: { kind: 'grille', distribution: { mode: 'sequential' }, grid: { rows: 2, cols: 2 } } },
      { ...base, id: 'child', type: 'bloc', parentId: 'capsule', order: 'a' },
    ],
    contents: {},
    decors: { decor: { id: 'decor', offset: { translate: { x: 0, y: 0 }, width: 100, height: 56 } } },
    zones: {},
    markerTracks: {},
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
  }
}

/** Pointer events with the fields the gesture sessions read. */
function pointer(type: string, clientX: number, clientY: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY })
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true }, buttons: { value: type === 'pointerup' ? 0 : 1 } })
  return event
}

describe('the move gesture of a block, on the real control', () => {
  let world: ToolWorld | undefined
  afterEach(() => { world?.destroy(); world = undefined })

  async function pressedControl() {
    world = await createToolWorld(capsuleChildScene(), 'child')
    world.actor.send({ type: 'SET_AUTHORING_MODE', mode: 'block' })
    await waitTurns()
    const control = world.sceneRoot.querySelector<HTMLElement>('#editor-block-move-control')!
    Object.defineProperty(world.sceneRoot, 'clientWidth', { configurable: true, value: 800 })
    Object.defineProperty(world.sceneRoot, 'clientHeight', { configurable: true, value: 450 })
    return control
  }

  it('shows the targets from the press, and the machine is free again after a press that moved nothing', async () => {
    const control = await pressedControl()
    expect(control.style.display).not.toBe('none')
    control.dispatchEvent(pointer('pointerdown', 100, 100))
    await waitTurns()
    expect(world!.actor.getSnapshot().hasTag('blockMove')).toBe(true)
    control.dispatchEvent(pointer('pointerup', 100, 100))
    await waitTurns()
    expect(world!.actor.getSnapshot().matches('idle')).toBe(true)
  })

  it('becomes an editing gesture when the block moves, and the machine is free again once Escape and the release have come', async () => {
    const control = await pressedControl()
    control.dispatchEvent(pointer('pointerdown', 100, 100))
    control.dispatchEvent(pointer('pointermove', 160, 100))
    await waitTurns()
    expect(world!.actor.getSnapshot().matches({ editing: 'blockMove' })).toBe(true)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    control.dispatchEvent(pointer('pointerup', 160, 100))
    await waitTurns()
    expect(world!.actor.getSnapshot().matches('idle')).toBe(true)
  })

  it('is free again when the pointer cancels the move, and Play is accepted', async () => {
    const control = await pressedControl()
    control.dispatchEvent(pointer('pointerdown', 100, 100))
    control.dispatchEvent(pointer('pointermove', 160, 100))
    await waitTurns()
    expect(world!.actor.getSnapshot().matches({ editing: 'blockMove' })).toBe(true)

    control.dispatchEvent(pointer('pointercancel', 160, 100))
    await waitTurns()
    expect(world!.actor.getSnapshot().matches('idle')).toBe(true)
    world!.actor.send({ type: 'TELCO_ACTION_REQUEST' })
    expect(world!.actor.getSnapshot().matches('playing')).toBe(true)
  })

  it('is free again when a move is cancelled after another move was committed', async () => {
    const control = await pressedControl()
    control.dispatchEvent(pointer('pointerdown', 100, 100))
    control.dispatchEvent(pointer('pointermove', 500, 300))
    control.dispatchEvent(pointer('pointerup', 500, 300))
    await waitTurns()
    expect(world!.actor.getSnapshot().matches('idle')).toBe(true)

    const again = world!.sceneRoot.querySelector<HTMLElement>('#editor-block-move-control')!
    again.dispatchEvent(pointer('pointerdown', 100, 100))
    again.dispatchEvent(pointer('pointermove', 160, 100))
    again.dispatchEvent(pointer('pointercancel', 160, 100))
    await waitTurns()
    expect(world!.actor.getSnapshot().matches('idle')).toBe(true)
  })
})

/** @vitest-environment jsdom */

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { EditorScene } from '../../src/app/commands/types'
import { createToolWorld, waitTurns, type ToolReading, type ToolWorld } from './tool-world'

beforeAll(() => {
  if (typeof HTMLElement.prototype.setPointerCapture !== 'function') {
    HTMLElement.prototype.setPointerCapture = function (): void {}
    HTMLElement.prototype.hasPointerCapture = function (): boolean { return false }
    HTMLElement.prototype.releasePointerCapture = function (): void {}
  }
})

/** A scene with a root grid and one free block, which the author has selected. */
function blockScene(): EditorScene {
  return {
    id: 'tools',
    meta: { title: 'Outils', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
    items: [{ id: 'item', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'decor', keyframes: [] }],
    contents: {},
    decors: { decor: { id: 'decor', offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 } } },
    zones: {},
    markerTracks: {},
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
  }
}

const ACTIVE: ToolReading = {
  selectionFrame: 'active', motionOverlay: 'active', zoneOverlay: 'active', palette: 'active',
  capsuleEditor: 'active', creationCommands: 'active', pointerSelection: 'active',
}
const SUSPENDED: ToolReading = {
  selectionFrame: 'suspended', motionOverlay: 'suspended', zoneOverlay: 'suspended', palette: 'suspended',
  capsuleEditor: 'suspended', creationCommands: 'suspended', pointerSelection: 'suspended',
}

/** Puts the real machine in one state, as the author does. */
const STATES: Readonly<Record<string, (world: ToolWorld) => void>> = {
  idle: () => {},
  playing: (world) => world.actor.send({ type: 'TELCO_ACTION_REQUEST' }),
  creating: (world) => world.actions.beginItemCreation('bloc', 'transform'),
  'zone mode': (world) => world.actor.send({ type: 'SET_AUTHORING_MODE', mode: 'zone' }),
  'editing gesture': (world) => world.actor.send({ type: 'AUTHOR_GESTURE_START', hold: null }),
  graph: (world) => world.actions.showStoryGraph(true),
}

/**
 * What each tool of the scene does in each state of the controller, read in the DOM through the real machine and the
 * real bridges. The first rows fix what the application does today; the graph row is what it must do.
 */
describe('the tools of the scene, by state of the controller', () => {
  let world: ToolWorld | undefined
  afterEach(() => { world?.destroy(); world = undefined })

  /** The state of the machine, put in place, then the tools read once the bridges have followed. */
  async function readIn(state: string): Promise<ToolReading> {
    world = await createToolWorld(blockScene(), 'item')
    STATES[state]!(world)
    await waitTurns()
    return world.read()
  }

  it('idle: every tool works', async () => {
    expect(await readIn('idle')).toEqual(ACTIVE)
  })

  it('playing: the frame, the overlays, the palette and the capsule editor stop, and so do the creation commands; a press on the scene still selects', async () => {
    expect(await readIn('playing')).toEqual({ ...SUSPENDED, pointerSelection: 'active' })
  })

  it('creating: the frame becomes the drawing surface and the overlays stop; the palette and the capsule editor keep working', async () => {
    expect(await readIn('creating')).toEqual({
      ...SUSPENDED, palette: 'active', capsuleEditor: 'active',
    })
  })

  it('zone mode: the frame and the trajectory overlay stop, the zone overlay works; creation stays available, the press on the scene does not select', async () => {
    expect(await readIn('zone mode')).toEqual({
      ...ACTIVE, selectionFrame: 'suspended', motionOverlay: 'suspended', pointerSelection: 'suspended',
    })
  })

  it('editing gesture: nothing changes for the tools', async () => {
    expect(await readIn('editing gesture')).toEqual(ACTIVE)
  })

  it('the tools come back when the graph is closed, and when playing stops', async () => {
    world = await createToolWorld(blockScene(), 'item')
    world.actions.showStoryGraph(true)
    await waitTurns()
    expect(world.read()).toEqual(SUSPENDED)
    world.actions.showStoryGraph(false)
    await waitTurns()
    expect(world.read()).toEqual(ACTIVE)

    world.actor.send({ type: 'TELCO_ACTION_REQUEST' })
    await waitTurns()
    expect(world.read().selectionFrame).toBe('suspended')
    world.actor.send({ type: 'TELCO_PAUSE_REQUEST' })
    world.actor.send({ type: 'PLAYBACK_HANDED_OFF', timelineMs: 0 })
    await waitTurns()
    expect(world.actor.getSnapshot().matches('idle')).toBe(true)
    expect(world.read()).toEqual(ACTIVE)
  })

  it('graph: it replaces the scene, so every tool of the scene is suspended', async () => {
    expect(await readIn('graph')).toEqual(SUSPENDED)
  })
})

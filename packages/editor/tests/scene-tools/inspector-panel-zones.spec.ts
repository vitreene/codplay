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

/** A root with a grid and a grid capsule, which the author selects. */
function capsuleScene(): EditorScene {
  return {
    id: 'capsule-panel',
    meta: { title: 'Capsule', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
    items: [{
      id: 'capsule', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'decor', keyframes: [],
      capsule: { kind: 'grille', distribution: { mode: 'sequential' }, grid: { rows: 2, cols: 2 } },
    }],
    contents: {},
    decors: { decor: { id: 'decor', offset: { translate: { x: 10, y: 10 }, width: 60, height: 40 } } },
    zones: {},
    markerTracks: {},
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
  }
}

describe('the zone overlay, which follows the panel of the inspector held by the controller', () => {
  let world: ToolWorld | undefined
  afterEach(() => { world?.destroy(); world = undefined })

  const gridShown = (): boolean => {
    const grid = world!.sceneRoot.querySelector<HTMLElement>('[data-zone-editor-grid-background]')
    return grid !== null && grid.style.display !== 'none'
  }

  it('shows the grid of the capsule while its settings are shown, and hides it when the palette is chosen', async () => {
    world = await createToolWorld(capsuleScene(), 'capsule')
    expect(world.actor.getSnapshot().context.inspector).toEqual({ target: 'capsule', panel: 'capsule' })
    expect(gridShown()).toBe(true)

    world.actions.setInspectorPanel('decor')
    await waitTurns()
    expect(gridShown()).toBe(false)

    world.actions.setInspectorPanel('capsule')
    await waitTurns()
    expect(gridShown()).toBe(true)
  })
})

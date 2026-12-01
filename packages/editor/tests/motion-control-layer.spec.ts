/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../src/app/controller/controller-machine'
import { EditorCoordinationBridge } from '../src/app/bridges/editor-coordination-bridge'
import { createDecorEditorBridge } from '../src/app/bridges/decor-editor-bridge'
import { createScenePlayerBridge } from '../src/app/bridges/scene-player-bridge'
import { EditorPlayerCommandFacade } from '../src/app/commands/editor-player-command-facade'
import type { EditorScene } from '../src/app/commands/types'
import { OVERLAY_LAYERS } from '../src/app/config/overlay-layers'
import { EditorActionsFacade } from '../src/app/facades/editor-actions-facade'

/** One text moving between two poses, so that its trajectory has a curve handle. */
function scene(): EditorScene {
  return {
    id: 'motion-control-layer',
    meta: { title: 'Curve handle', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    items: [{
      id: 'item', type: 'text', parentId: null, order: 'a', visible: true, contentId: 'content', initialDecorId: 'first',
      keyframes: [
        { id: 'first-kf', timeMs: 0, decorId: 'first', channel: 'pose' },
        { id: 'middle-kf', timeMs: 2500, decorId: 'middle', channel: 'pose' },
        { id: 'last-kf', timeMs: 5000, decorId: 'last', channel: 'pose' },
      ],
    }],
    contents: { content: { id: 'content', type: 'text', text: 'item' } },
    decors: {
      root: { id: 'root' },
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 30, height: 30 } },
      middle: { id: 'middle', offset: { translate: { x: 35, y: 40 }, width: 30, height: 30 } },
      last: { id: 'last', offset: { translate: { x: 60, y: 30 }, width: 30, height: 30 } },
    },
    zones: {},
    markerTracks: {},
  }
}

describe('layers of the editing overlays', () => {
  it('stacks, from back to front: the trajectory, the Selection Frame, then the actions on the trajectory, the curve handle last', () => {
    const layers = OVERLAY_LAYERS
    const frontToBack = [layers.motionOverlay, layers.selectionFrame, layers.orientationToggle, layers.transitionControl, layers.imageFraming, layers.easingCursor, layers.motionControl].map(Number)
    expect(frontToBack).toEqual([...frontToBack].sort((a, b) => a - b))
    expect(new Set(Object.values(layers)).size).toBe(Object.values(layers).length)
  })

  describe('on a selected item', () => {
    let actor: ReturnType<typeof createActor<typeof controllerMachine>>
    let actions: EditorActionsFacade
    let coordination: EditorCoordinationBridge
    let sceneBridge: ReturnType<typeof createScenePlayerBridge>
    let decorBridge: ReturnType<typeof createDecorEditorBridge>
    let host: HTMLElement

    beforeEach(async () => {
      vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
      actor = createActor(controllerMachine).start()
      actions = new EditorActionsFacade(actor)
      actor.send({ type: 'SCENE_LOADED', scene: scene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      host = document.createElement('div')
      Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      const panel = document.createElement('div')
      document.body.append(host, panel)
      sceneBridge = createScenePlayerBridge(host, actor, coordination)
      decorBridge = createDecorEditorBridge(panel, actor, coordination, actions)
      for (let turn = 0; turn < 16; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0))
    })

    afterEach(() => {
      decorBridge.destroy()
      actions.destroy()
      sceneBridge.destroy()
      coordination.destroy()
      actor.stop()
      document.body.replaceChildren()
      vi.unstubAllGlobals()
    })

    it('puts the curve handle above the Selection Frame, in the same stack, so that it can be grabbed over the item', async () => {
      actions.selectItem(['item'], 'middle-kf')
      actor.send({ type: 'SEEK', timelineMs: 2500 })
      for (let turn = 0; turn < 48; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0))

      const frame = host.querySelector<HTMLElement>('[data-selection-frame="v2"]')!
      const control = host.querySelector<HTMLElement>('[data-motion-path-control]')!
      // Same parent, so the z-index of both decides what a pointer reaches.
      expect(control.parentElement).toBe(frame.parentElement)
      expect(Number(control.style.zIndex)).toBeGreaterThan(Number(frame.style.zIndex))
    })
  })
})

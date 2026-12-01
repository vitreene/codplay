/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorCoordinationBridge } from '../../src/app/bridges/editor-coordination-bridge'
import { createDecorEditorBridge } from '../../src/app/bridges/decor-editor-bridge'
import { createScenePlayerBridge } from '../../src/app/bridges/scene-player-bridge'
import { EditorPlayerCommandFacade } from '../../src/app/commands/editor-player-command-facade'
import type { EditorScene } from '../../src/app/commands/types'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'

/** A block that stays in place: its two keyframes share one pose, so it has no trajectory. */
function stillScene(): EditorScene {
  return {
    id: 'transition-bridge',
    meta: { title: 'Still item', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
    items: [{
      id: 'still', type: 'text', parentId: null, order: 'a', visible: true, contentId: 'content', initialDecorId: 'pose',
      keyframes: [
        { id: 'kf-in', timeMs: 0, decorId: 'pose', channel: 'pose' },
        { id: 'kf-out', timeMs: 5000, decorId: 'pose', channel: 'pose' },
      ],
    }],
    contents: { content: { id: 'content', type: 'text', text: 'Still' } },
    decors: { root: { id: 'root' }, pose: { id: 'pose', offset: { translate: { x: 20, y: 20 }, width: 30, height: 20 } } },
    zones: {},
    markerTracks: {},
  }
}

describe('transition controls on a selected item', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let coordination: EditorCoordinationBridge
  let sceneBridge: ReturnType<typeof createScenePlayerBridge>
  let decorBridge: ReturnType<typeof createDecorEditorBridge>
  let host: HTMLElement
  const turns = async (count = 40) => { for (let turn = 0; turn < count; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)) }

  beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    actor = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(actor)
    actor.send({ type: 'SCENE_LOADED', scene: stillScene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    host = document.createElement('div')
    host.style.width = '800px'
    Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
    const panel = document.createElement('div')
    document.body.append(host, panel)
    sceneBridge = createScenePlayerBridge(host, actor, coordination)
    decorBridge = createDecorEditorBridge(panel, actor, coordination, actions)
    await turns()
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

  const control = (role: string) => host.querySelector<HTMLElement>(`[data-item-transition="${role}"]`)!

  it('are hidden without a selection, and shown for the entry and the exit once the item is selected, with no trajectory', async () => {
    expect(control('intro').hidden).toBe(true)
    actions.selectItem(['still'])
    actor.send({ type: 'SEEK', timelineMs: 0 })
    await turns()
    expect(control('intro').hidden).toBe(false)
    expect(control('outro').hidden).toBe(false)
    expect(control('intro').querySelector('select')!.value).toBe('')
    expect(control('intro').querySelector('option')!.textContent).toBe('Par défaut')
  })

  it('write the chosen transition on the item and show it again from the document, with one Undo step', async () => {
    actions.selectItem(['still'])
    actor.send({ type: 'SEEK', timelineMs: 0 })
    await turns()
    const select = control('intro').querySelector('select')!
    select.value = 'fade'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await turns()
    expect(actor.getSnapshot().context.scene!.items[0]!.keyframes[0]!.transitionIn).toEqual({ kind: 'named', name: 'fade', durationMs: 300 })
    expect(control('intro').dataset.explicit).toBe('true')

    actions.undo()
    await turns()
    expect(actor.getSnapshot().context.scene!.items[0]!.keyframes[0]!.transitionIn).toBeUndefined()
    expect(control('intro').dataset.explicit).toBe('false')
  })

  it('go away when the selection is cleared', async () => {
    actions.selectItem(['still'])
    actor.send({ type: 'SEEK', timelineMs: 0 })
    await turns()
    actions.clearSelection()
    await turns()
    expect(control('intro').hidden).toBe(true)
  })
})

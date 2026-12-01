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

/** One text moving between two poses, so that its trajectory has a segment to ease. */
function movingScene(): EditorScene {
  return {
    id: 'easing-bridge',
    meta: { title: 'Easing cursor', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
    items: [{
      id: 'mover', type: 'text', parentId: null, order: 'a', visible: true, contentId: 'content', initialDecorId: 'start',
      keyframes: [
        { id: 'kf-start', timeMs: 0, decorId: 'start', channel: 'pose' },
        { id: 'kf-end', timeMs: 5000, decorId: 'end', channel: 'pose' },
      ],
    }],
    contents: { content: { id: 'content', type: 'text', text: 'Mover' } },
    decors: {
      root: { id: 'root' },
      start: { id: 'start', offset: { translate: { x: 10, y: 10 }, width: 30, height: 30 } },
      end: { id: 'end', offset: { translate: { x: 60, y: 40 }, width: 30, height: 30 } },
    },
    zones: {},
    markerTracks: {},
  }
}

/** A pointer event carrying the fields the gesture session reads. */
function pointerEvent(type: string, clientX: number, clientY: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'buttons', { value: type === 'pointerup' ? 0 : 1 })
  return event
}

describe('easing cursor on a selected item', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let coordination: EditorCoordinationBridge
  let sceneBridge: ReturnType<typeof createScenePlayerBridge>
  let decorBridge: ReturnType<typeof createDecorEditorBridge>
  let host: HTMLElement
  const turns = async (count = 40) => { for (let turn = 0; turn < count; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)) }

  beforeEach(async () => {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    HTMLElement.prototype.setPointerCapture = () => undefined
    HTMLElement.prototype.hasPointerCapture = () => false
    HTMLElement.prototype.releasePointerCapture = () => undefined
    actor = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(actor)
    actor.send({ type: 'SCENE_LOADED', scene: movingScene() })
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

  const cursor = () => host.querySelector<HTMLElement>('[data-easing-cursor]')!
  const ticks = () => [...host.querySelectorAll<SVGElement>('[data-easing-tick]')]
  const endKeyframe = () => actor.getSnapshot().context.scene!.items[0]!.keyframes[1]!

  /** Selects the item on its last keyframe so that the segment arriving there is the active one. */
  async function selectSegment(): Promise<void> {
    actions.selectItem(['mover'], 'kf-end')
    actor.send({ type: 'SEEK', timelineMs: 5000 })
    await turns()
  }

  it('is hidden without a selection, and shown on the active segment once the item is selected', async () => {
    expect(cursor().style.display).toBe('none')
    await selectSegment()
    expect(cursor().style.display).toBe('')
    expect(cursor().dataset.explicit).toBe('false')
  })

  it('writes the chosen curve on the keyframe the segment ends at, with one Undo step, and shows it again from the document', async () => {
    await selectSegment()
    const arrival = ticks()[7]!
    const x = Number(arrival.getAttribute('cx'))
    const y = Number(arrival.getAttribute('cy'))
    const bounds = cursor().getBoundingClientRect()
    cursor().dispatchEvent(pointerEvent('pointerdown', bounds.left, bounds.top))
    cursor().dispatchEvent(pointerEvent('pointermove', x, y))
    cursor().dispatchEvent(pointerEvent('pointerup', x, y))
    await turns()

    expect(endKeyframe().transitionIn).toMatchObject({ kind: 'interpolated', easing: 'out(4)' })
    expect(cursor().dataset.explicit).toBe('true')

    actions.undo()
    await turns()
    expect(endKeyframe().transitionIn).toBeUndefined()
    expect(cursor().dataset.explicit).toBe('false')
  })

  it('leaves the document untouched for a click that does not move the cursor', async () => {
    await selectSegment()
    const before = endKeyframe().transitionIn
    cursor().dispatchEvent(pointerEvent('pointerdown', 0, 0))
    cursor().dispatchEvent(pointerEvent('pointerup', 0, 0))
    await turns()
    expect(endKeyframe().transitionIn).toEqual(before)
  })

  it('goes away when the selection is cleared', async () => {
    await selectSegment()
    actions.clearSelection()
    await turns()
    expect(cursor().style.display).toBe('none')
  })
})

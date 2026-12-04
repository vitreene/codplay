/** @vitest-environment jsdom */

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../src/app/controller/controller-machine'
import { EditorCoordinationBridge } from '../src/app/bridges/editor-coordination-bridge'
import { createScenePlayerBridge } from '../src/app/bridges/scene-player-bridge'
import { createDecorEditorBridge } from '../src/app/bridges/decor-editor-bridge'
import { EditorPlayerCommandFacade } from '../src/app/commands/editor-player-command-facade'
import { EditorActionsFacade } from '../src/app/facades/editor-actions-facade'
import type { EditorScene } from '../src/app/commands/types'

/** One item with two pose keyframes at two places, in a scene of this file's own. */
function poseScene(lastOffset: Record<string, unknown> = { translate: { x: 50, y: 40 } }): EditorScene {
  return {
    id: 'pose-tab',
    meta: { title: 'Pose tab', durationMs: 5_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{
      id: 'item',
      type: 'bloc',
      parentId: null,
      order: 'a',
      visible: true,
      contentId: null,
      initialDecorId: 'first',
      keyframes: [
        { id: 'first-kf', timeMs: 0, decorId: 'first' },
        { id: 'last-kf', timeMs: 5_000, decorId: 'last', transitionIn: { kind: 'interpolated', durationMs: 5_000, easing: 'linear' } },
      ],
    }],
    contents: {},
    decors: {
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 } },
      last: { id: 'last', offset: { translate: { x: 50, y: 40 }, width: 30, height: 20, rotate: 20, ...lastOffset } },
    },
    zones: {},
    markerTracks: {},
  } as EditorScene
}

/** Lets the asynchronous V2 scene bridge finish binding and acknowledging one seek. */
async function waitTurns(count = 16): Promise<void> {
  for (let i = 0; i < count; i += 1) await Promise.resolve()
}

beforeAll(() => {
  if (typeof HTMLElement.prototype.setPointerCapture !== 'function') {
    HTMLElement.prototype.setPointerCapture = function (): void {}
    HTMLElement.prototype.hasPointerCapture = function (): boolean { return false }
    HTMLElement.prototype.releasePointerCapture = function (): void {}
  }
})

describe('the Pose tab of the Decor palette, through the real bridge', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>>
  let coordination: EditorCoordinationBridge
  let sceneBridge: ReturnType<typeof createScenePlayerBridge>
  let decorBridge: ReturnType<typeof createDecorEditorBridge>
  let actions: EditorActionsFacade
  let panel: HTMLElement
  let originalResizeObserver: typeof ResizeObserver

  afterEach(() => {
    decorBridge.destroy()
    actions.destroy()
    sceneBridge.destroy()
    coordination.destroy()
    actor.stop()
    globalThis.ResizeObserver = originalResizeObserver
    document.body.replaceChildren()
  })

  /** Mounts the bridges on the scene, selects the item and opens the Pose tab at one time. */
  async function open(timeMs: number, scene = poseScene()) {
    originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class { observe(): void {} disconnect(): void {} } as unknown as typeof ResizeObserver
    actor = createActor(controllerMachine)
    actor.start()
    actions = new EditorActionsFacade(actor)
    actor.send({ type: 'SCENE_LOADED', scene })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const sceneRoot = document.createElement('div')
    Object.defineProperty(sceneRoot, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    panel = document.createElement('div')
    document.body.append(sceneRoot, panel)
    sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
    decorBridge = createDecorEditorBridge(panel, actor, coordination, new EditorActionsFacade(actor))
    await waitTurns()
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item'] })
    actor.send({ type: 'SEEK', timelineMs: timeMs })
    await waitTurns()
    ;[...panel.querySelectorAll<HTMLButtonElement>('.dedit-tabs .ui-tab')].find((tab) => tab.textContent === 'Pose')!.click()
    await waitTurns()
  }

  const row = (path: string) => panel.querySelector<HTMLElement>(`.dedit-field[data-decor-property-path="${path}"]`)!
  const slider = (path: string) => row(path).querySelector<HTMLInputElement>('input[type="range"]')!
  const pill = (path: string) => row(path).querySelector<HTMLInputElement>('input.ui-pill')!
  /** The action link of the panel with this label. */
  const action = (label: string) => [...panel.querySelectorAll<HTMLButtonElement>('.dedit-actions .dedit-action')].find((candidate) => candidate.textContent === label)!
  const scene = () => actor.getSnapshot().context.scene!
  const decorOf = (keyframeId: string) => scene().decors[scene().items[0]!.keyframes.find((keyframe) => keyframe.id === keyframeId)!.decorId]!
  /** Types a value in a pill as the author does. */
  const type = async (path: string, value: string) => {
    pill(path).value = value
    pill(path).dispatchEvent(new Event('change', { bubbles: true }))
    await waitTurns()
  }

  it('offers the Pose tab with its groups, one line per value, and its actions on one line; and reads the pose of the keyframe where the head is', async () => {
    await open(5_000)
    expect([...panel.querySelectorAll('.dedit-panel .ui-section-title')].map((title) => title.textContent)).toEqual(['Position', 'Taille'])
    expect([...panel.querySelectorAll('.dedit-field--inline')].map((line) => line.getAttribute('data-decor-property-path'))).toEqual(['offset.translate.x', 'offset.translate.y', 'offset.width', 'offset.height', 'offset.rotate', 'offset.turns', 'offset.scale.x'])
    expect([...panel.querySelectorAll('.dedit-actions .dedit-action')].map((link) => link.textContent)).toEqual(['Tout remettre à zéro', 'Retirer la trajectoire'])
    expect([pill('offset.translate.x').value, pill('offset.translate.y').value, pill('offset.width').value, pill('offset.rotate').value]).toEqual(['50', '40', '30', '20'])
    expect(slider('offset.translate.x').disabled).toBe(false)
  })

  it('writes a value typed in the pill to the keyframe, in one Undo step, and keeps the others', async () => {
    await open(5_000)
    await type('offset.translate.x', '31')
    expect(decorOf('last-kf').offset).toMatchObject({ translate: { x: 31, y: 40 }, width: 30, height: 20, rotate: 20 })
    expect(actions.getHistoryState()).toEqual({ canUndo: true, canRedo: false })
    actions.undo()
    await waitTurns()
    expect(decorOf('last-kf').offset?.translate).toEqual({ x: 50, y: 40 })
  })

  it('writes whole numbers only: a typed fraction is rounded, a stored one is shown rounded', async () => {
    await open(5_000, poseScene({ translate: { x: 50.4, y: 40 } }))
    expect(pill('offset.translate.x').value).toBe('50')
    await type('offset.translate.y', '12,6')
    expect(decorOf('last-kf').offset?.translate).toEqual({ x: 50.4, y: 13 })
  })

  it('shows the scale in percent and writes one scale to both axes', async () => {
    await open(5_000)
    expect(pill('offset.scale.x').value).toBe('100')
    await type('offset.scale.x', '150')
    expect(decorOf('last-kf').offset?.scale).toEqual({ x: 1.5, y: 1.5 })
  })

  it('refuses a typed value that is not a number, and leaves the document as it was', async () => {
    await open(5_000)
    const before = scene()
    await type('offset.translate.x', 'abc')
    expect(scene()).toBe(before)
    expect(pill('offset.translate.x').value).toBe('50')
  })

  it('rests between two keyframes, and says why', async () => {
    await open(2_500)
    for (const path of ['offset.translate.x', 'offset.width', 'offset.rotate']) {
      expect(slider(path).disabled).toBe(true)
      expect(pill(path).disabled).toBe(true)
      expect(row(path).title).toContain('Entre deux keyframes')
    }
  })

  it('returns the values of a group to inheritance with its RAZ, and only that group', async () => {
    await open(5_000)
    const reset = [...panel.querySelectorAll<HTMLButtonElement>('.dedit-section-head')].find((head) => head.querySelector('h3')!.textContent === 'Position')!.querySelector<HTMLButtonElement>('.dedit-raz')!
    expect(reset.disabled).toBe(false)
    reset.click()
    await waitTurns()
    expect(decorOf('last-kf').offset?.translate).toBeUndefined()
    expect(decorOf('last-kf').offset).toMatchObject({ width: 30, height: 20, rotate: 20 })
  })

  it('returns one value to inheritance with the RAZ at the end of its row, scale on both axes', async () => {
    await open(5_000, poseScene({ scale: { x: 1.5, y: 1.5 } }))
    const reset = row('offset.scale.x').querySelector<HTMLButtonElement>('.dedit-raz')!
    expect(reset.disabled).toBe(false)
    reset.click()
    await waitTurns()
    expect(decorOf('last-kf').offset?.scale).toBeUndefined()
    expect(decorOf('last-kf').offset).toMatchObject({ width: 30, height: 20, rotate: 20 })
  })

  it('returns the whole pose to inheritance with the general reset', async () => {
    await open(5_000)
    action('Tout remettre à zéro').click()
    await waitTurns()
    expect(decorOf('last-kf').offset ?? {}).toEqual({})
  })

  it('stops the item moving with « Retirer la trajectoire », from any keyframe, and then rests', async () => {
    await open(2_500)
    const button = action('Retirer la trajectoire')
    expect(button.disabled).toBe(false)
    button.click()
    await waitTurns()
    expect(decorOf('last-kf').offset).toMatchObject({ translate: { x: 10, y: 10 }, width: 30, rotate: 20 })
    expect(button.disabled).toBe(true)
    expect(actions.getHistoryState().canUndo).toBe(true)
  })
})

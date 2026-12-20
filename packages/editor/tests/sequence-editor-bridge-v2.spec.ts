/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createActor } from 'xstate'
import type { CodPlaySnapshot } from 'codplay'
import { EditorActionsFacade } from '../src/app/facades/editor-actions-facade'
import { createSequenceEditorBridge } from '../src/app/bridges/sequence-editor-bridge'
import { EditorCoordinationBridge } from '../src/app/bridges/editor-coordination-bridge'
import { EditorPlayerCommandFacade } from '../src/app/commands/editor-player-command-facade'
import { controllerMachine } from '../src/app/controller/controller-machine'
import type { EditorScene } from '../src/app/commands/types'
import { editRegistryKey } from '../src/app/bridges/decor-edit/decor-edit-session-machine'
import { modificationsFromDecorPatch } from '../src/decor-editor/modified-properties'
import type { DecorPatch } from '../src/decor-editor/types'
import { emptyCatalogue } from './app/media/empty-catalogue-fixture'
import { MediaCatalogue } from '../src/app/media/media-catalogue'

/** Records a temporary Decor edit in the session registry: the candidate of its time (M6b). */
function temporaryEdit(coordination: EditorCoordinationBridge, itemId: string, timeMs: number, patch: DecorPatch): void {
  coordination.editSession.send({ type: 'REGISTRY_SET', key: editRegistryKey(itemId, timeMs), state: { base: {}, modifications: modificationsFromDecorPatch({}, patch), temporary: true } })
}

function scene(): EditorScene {
  return {
    id: 'sequence-bridge-v2',
    meta: { title: 'Sequence bridge V2', durationMs: 1000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{
      id: 'item-1', type: 'text', parentId: null, order: 'a', visible: true, contentId: null,
      initialDecorId: 'decor-initial',
      keyframes: [
        { id: 'kf-a', timeMs: 0, decorId: 'decor-a' },
        { id: 'kf-b', timeMs: 1000, decorId: 'decor-b' },
      ],
    }],
    contents: {},
    decors: {
      'decor-initial': { id: 'decor-initial', style: { color: 'black' } },
      'decor-a': { id: 'decor-a', style: { color: 'black' }, offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 } },
      'decor-b': { id: 'decor-b', style: { color: 'white' }, offset: { translate: { x: 50, y: 50 }, width: 20, height: 20 } },
    },
    zones: {},
    markerTracks: {},
  }
}

/** Creates the minimal pointer payload used by the timeline scrub release test. */
function pointerEvent(type: 'pointerdown' | 'pointerup', clientX: number): MouseEvent {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY: 14 })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'buttons', { value: type === 'pointerup' ? 0 : 1 })
  return event
}

describe('sequence-editor bridge V2 — capture de preview temporaire', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let coordination: EditorCoordinationBridge | undefined
  let bridge: { destroy(): void } | undefined

  afterEach(() => {
    bridge?.destroy()
    coordination?.destroy()
    actor?.stop()
    document.body.replaceChildren()
    bridge = undefined
    coordination = undefined
    actor = undefined
  })

  it('remplit le décor frais du keyframe et le sélectionne même si le temps preview est 12,5 ms avant le pas', () => {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const container = document.createElement('div')
    document.body.append(container)
    const originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    bridge = createSequenceEditorBridge(container, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
    globalThis.ResizeObserver = originalResizeObserver

    temporaryEdit(coordination, 'item-1', 487.5, {
      style: { color: 'red' },
      offset: { translate: { x: 32, y: 18 }, width: 24, height: 22 },
    })

    const row = container.querySelector<HTMLElement>('.seq-row[data-track-id="item-1"]')
    if (!row) throw new Error('sequence row missing')
    Object.defineProperty(row, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, right: 1000, bottom: 28, width: 1000, height: 28 }),
    })
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 45, clientY: 14, detail: 2 }))

    const committed = actor.getSnapshot().context.scene
    const created = committed?.items[0]?.keyframes.find((keyframe) => keyframe.id !== 'kf-a' && keyframe.id !== 'kf-b')
    expect(created).toBeDefined()
    expect(created?.timeMs).toBe(500)
    expect(created?.decorId).toMatch(/^decor-/)
    expect(committed?.decors[created!.decorId]).toMatchObject({
      style: { color: 'red' },
      offset: { translate: { x: 32, y: 18 }, width: 24, height: 22 },
    })
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'], keyframeId: created?.id })
    expect(coordination.decorPreview.getForKeyframe('item-1', created!.timeMs)).toBeNull()
  })

  it('sans cadre de scène à mesurer, ne fige ni le style ni la pose interpolés : le KF garde le décor adjacent', () => {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
    const facade = new EditorPlayerCommandFacade()
    const snapshot: CodPlaySnapshot = {
      timeMs: 500,
      states: [{
        target: { storyId: 'story-main', persoId: 'item-1' },
        state: {
          style: {
            color: 'purple',
            opacity: 0.5,
            x: { kind: 'length', unit: 'cqw', value: 30 },
            y: { kind: 'length', unit: 'cqw', value: 30 },
            width: { kind: 'length', unit: 'cqw', value: 20 },
            height: { kind: 'length', unit: 'cqw', value: 20 },
          },
        },
      }],
    }
    vi.spyOn(facade, 'getSnapshot').mockReturnValue(snapshot)
    coordination = new EditorCoordinationBridge(actor, facade)
    const container = document.createElement('div')
    document.body.append(container)
    const originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    bridge = createSequenceEditorBridge(container, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
    globalThis.ResizeObserver = originalResizeObserver

    const row = container.querySelector<HTMLElement>('.seq-row[data-track-id="item-1"]')
    if (!row) throw new Error('sequence row missing')
    Object.defineProperty(row, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, right: 1000, bottom: 28, width: 1000, height: 28 }),
    })
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 45, clientY: 14, detail: 2 }))

    const committed = actor.getSnapshot().context.scene
    const created = committed?.items[0]?.keyframes.find((keyframe) => keyframe.id !== 'kf-a' && keyframe.id !== 'kf-b')
    expect(created).toBeDefined()
    expect(created?.timeMs).toBe(500)
    expect(created?.decorId).toBe('decor-a')
    expect(committed?.decors[created!.decorId]).toEqual(scene().decors['decor-a'])
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: [] })
  })

  it('sans cadre de scène pour figer une pose, n’attend pas de snapshot : le KF est créé tout de suite', () => {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
    const facade = new EditorPlayerCommandFacade()
    const staleSnapshot: CodPlaySnapshot = {
      timeMs: 0,
      states: [{
        target: { storyId: 'story-main', persoId: 'item-1' },
        state: { style: { color: 'stale' } },
      }],
    }
    const targetSnapshot: CodPlaySnapshot = {
      timeMs: 500,
      states: [{
        target: { storyId: 'story-main', persoId: 'item-1' },
        state: { style: { color: 'purple' } },
      }],
    }
    const progress = vi.spyOn(facade, 'getProgress').mockReturnValue({ timelineMs: 0, durationMs: 1000, playerTimeMs: 0 })
    const getSnapshot = vi.spyOn(facade, 'getSnapshot').mockReturnValue(staleSnapshot)
    coordination = new EditorCoordinationBridge(actor, facade)
    const container = document.createElement('div')
    document.body.append(container)
    const originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    bridge = createSequenceEditorBridge(container, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
    globalThis.ResizeObserver = originalResizeObserver

    const row = container.querySelector<HTMLElement>('.seq-row[data-track-id="item-1"]')
    if (!row) throw new Error('sequence row missing')
    Object.defineProperty(row, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, right: 1000, bottom: 28, width: 1000, height: 28 }),
    })
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 45, clientY: 14, detail: 2 }))
    expect(actor.getSnapshot().context.scene?.items[0]?.keyframes).toHaveLength(3)

    progress.mockReturnValue({ timelineMs: 500, durationMs: 1000, playerTimeMs: 500 })
    getSnapshot.mockReturnValue(targetSnapshot)
    actor.send({ type: 'SEEK_APPLIED' })

    const committed = actor.getSnapshot().context.scene
    const created = committed?.items[0]?.keyframes.find((keyframe) => keyframe.id !== 'kf-a' && keyframe.id !== 'kf-b')
    expect(created).toBeDefined()
    expect(created?.decorId).toBe('decor-a')
    expect(committed?.decors[created!.decorId]).toEqual(scene().decors['decor-a'])
  })

  it('répercute une navigation d’overlay dans le playhead auteur du sequence-editor', () => {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const container = document.createElement('div')
    document.body.append(container)
    const originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    bridge = createSequenceEditorBridge(container, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
    globalThis.ResizeObserver = originalResizeObserver

    coordination.requestAuthorSeek(700)

    expect(container.querySelector<HTMLElement>('.seq-toolbar__time')?.textContent).toBe('0.7 s')
    expect(actor.getSnapshot().context.scene).toEqual(scene())
  })

  it('dérive la sélection KF au relâchement du scrub, sans la dériver pendant le déplacement', async () => {
    // The release is notified once the click is delivered, in the next task.
    const released = () => new Promise<void>((resolve) => setTimeout(resolve))
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const container = document.createElement('div')
    document.body.append(container)
    const originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      bridge = createSequenceEditorBridge(container, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
    } finally {
      globalThis.ResizeObserver = originalResizeObserver
    }

    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'], keyframeId: 'kf-a' })
    const ruler = container.querySelector<HTMLElement>('.seq-ruler-wrapper')
    if (!ruler) throw new Error('sequence ruler missing')
    Object.defineProperty(ruler, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 0, top: 0, right: 1000, bottom: 28, width: 1000, height: 28 }),
    })

    // Default zoom is 0.08 px/ms and the ruler margin is 6 px: x=46 is 500 ms, between both KFs.
    ruler.dispatchEvent(pointerEvent('pointerdown', 46))
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'], keyframeId: 'kf-a' })
    window.dispatchEvent(pointerEvent('pointerup', 46))
    await released()
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'] })

    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'], keyframeId: 'kf-a' })
    // x=83 is 962.5 ms, inside the 50 ms tolerance of kf-b at 1000 ms.
    ruler.dispatchEvent(pointerEvent('pointerdown', 83))
    window.dispatchEvent(pointerEvent('pointerup', 83))
    await released()
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'], keyframeId: 'kf-b' })
  })

  it('demande une seule fois l’analyse du son du master, au chargement puis après chaque commit', async () => {
    const asked: string[] = []
    const catalogue = new MediaCatalogue({
      fetch: async (input) => {
        asked.push(String(input))
        return Response.json({ analysis: { waveform: { durationSec: 1, points: 1, min: [-0.5], max: [0.5] } } })
      },
      readSize: async () => null,
      ensureSceneSaved: async () => undefined,
    })
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: { ...scene(), masterTrack: { ranges: [{ id: 'range-1', mediaId: 'm-voice', source: '/api/media/m-voice.mp3', startMs: 0, durationMs: 1000 }] } } })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const container = document.createElement('div')
    document.body.append(container)
    const originalResizeObserver = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      bridge = createSequenceEditorBridge(container, actor, coordination, new EditorActionsFacade(actor), catalogue)
    } finally {
      globalThis.ResizeObserver = originalResizeObserver
    }
    await expect.poll(() => asked).toEqual(['/api/media-analysis/m-voice'])

    actor.send({ type: 'RUN_COMMAND', command: { name: 'setSceneDuration', args: { durationMs: 900 } } })
    await new Promise((resolve) => setTimeout(resolve))
    expect(asked).toEqual(['/api/media-analysis/m-voice'])
  })
})

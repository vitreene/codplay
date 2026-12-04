/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../src/app/controller/controller-machine'
import { EditorCoordinationBridge } from '../src/app/bridges/editor-coordination-bridge'
import { createDecorEditorBridge } from '../src/app/bridges/decor-editor-bridge'
import { patchToContentArgs } from '../src/app/bridges/decor-edit/decor-commands'
import { patchToDecorArgs } from '../src/decor-editor/patch-to-decor-args'
import { resolveCurrentPatch } from '../src/app/bridges/decor-edit/decor-patches'
import { createScenePlayerBridge } from '../src/app/bridges/scene-player-bridge'
import { EditorPlayerCommandFacade } from '../src/app/commands/editor-player-command-facade'
import type { EditorScene } from '../src/app/commands/types'
import { EditorActionsFacade } from '../src/app/facades/editor-actions-facade'
import { DEFAULT_PALETTE } from '../src/decor-editor/default-palette'
import { panelsForType } from '../src/decor-editor/palette-panel'

const SOURCE = '/api/media/media-1.png'

/** jsdom loads no image: this one answers the preload as the network would. */
class NetworkImage extends EventTarget {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  set src(_url: string) {
    queueMicrotask(() => this.onload?.())
  }
}

/** One image and one text at the root, to see which of them offers the framing. */
function scene(): EditorScene {
  const item = (id: string, type: 'image' | 'text', order: string): EditorScene['items'][number] => ({
    id, type, parentId: null, order, visible: true, contentId: `${id}-content`, initialDecorId: `${id}-decor`,
    keyframes: [{ id: `${id}-in`, timeMs: 0, decorId: `${id}-decor`, channel: 'pose' }],
  })
  const decor = (id: string, x: number) => ({ id, offset: { translate: { x, y: 10 }, width: 30, height: 20 } })
  return {
    id: 'media-fit-palette',
    meta: { title: 'Framing', durationMs: 3000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    items: [item('picture', 'image', 'a'), item('words', 'text', 'b')],
    contents: {
      'picture-content': { id: 'picture-content', type: 'image', source: SOURCE, mediaId: 'media-1' },
      'words-content': { id: 'words-content', type: 'text', text: 'Bonjour' },
    },
    decors: { 'root-decor': { id: 'root-decor' }, 'picture-decor': decor('picture-decor', 10), 'words-decor': decor('words-decor', 50) },
    zones: {},
    markerTracks: {},
  }
}

describe('framing field of the Décor', () => {
  it('is offered for an image and a video, not for the other items, with its choices worded', () => {
    expect(panelsForType('image', DEFAULT_PALETTE)).toContain('media')
    expect(panelsForType('video', DEFAULT_PALETTE)).toContain('media')
    for (const type of ['bloc', 'text', 'capsule'] as const) expect(panelsForType(type, DEFAULT_PALETTE)).not.toContain('media')
    expect(DEFAULT_PALETTE.panels.find((panel) => panel.id === 'media')).toMatchObject({
      fields: [{
        path: 'mediaFit',
        kind: 'icon-select',
        fallbackValue: 'cover',
        iconOptions: [{ value: 'cover', label: 'Couvrir' }, { value: 'contain', label: 'Contenir' }],
      }, { kind: 'info', show: 'file-name' }, { kind: 'info', show: 'file-dimensions' }],
    })
  })

  it('is written in the content of the item, never in its decor', () => {
    const existing = { id: 'c', type: 'image' as const, source: SOURCE, mediaId: 'media-1' }
    expect(patchToDecorArgs({ mediaFit: 'contain' })).toBeNull()
    expect(patchToContentArgs({ mediaFit: 'contain' }, existing, 'image')).toEqual({ type: 'image', source: SOURCE, mediaId: 'media-1', mediaFit: 'contain' })
  })

  it('shows Couvrir for an image whose framing was never chosen, and what was chosen otherwise', () => {
    const image = { id: 'c', type: 'image' as const, source: SOURCE }
    expect(resolveCurrentPatch({ id: 'd' }, image).mediaFit).toBe('cover')
    expect(resolveCurrentPatch({ id: 'd' }, { ...image, mediaFit: 'contain' }).mediaFit).toBe('contain')
    expect(resolveCurrentPatch({ id: 'd' }, { id: 't', type: 'text' as const, text: 'x' })).not.toHaveProperty('mediaFit')
  })

  describe('chosen in the palette', () => {
    let actor: ReturnType<typeof createActor<typeof controllerMachine>>
    let actions: EditorActionsFacade
    let coordination: EditorCoordinationBridge
    let sceneBridge: ReturnType<typeof createScenePlayerBridge>
    let decorBridge: ReturnType<typeof createDecorEditorBridge>
    let sceneRoot: HTMLElement
    let panel: HTMLElement
    const waitTurns = async (count = 24) => { for (let turn = 0; turn < count; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)) }

    beforeEach(async () => {
      vi.stubGlobal('Image', NetworkImage)
      vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
      actor = createActor(controllerMachine).start()
      actions = new EditorActionsFacade(actor)
      actor.send({ type: 'SCENE_LOADED', scene: scene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      sceneRoot = document.createElement('div')
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      panel = document.createElement('div')
      document.body.append(sceneRoot, panel)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      decorBridge = createDecorEditorBridge(panel, actor, coordination, actions)
      await waitTurns()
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

    const tiles = () => [...panel.querySelectorAll<HTMLButtonElement>('[data-decor-property-path="mediaFit"] .ui-tile')]
    const tile = (label: string) => tiles().find((candidate) => candidate.textContent === label)!
    const tabs = () => [...panel.querySelectorAll('.ui-tab')].map((tab) => tab.textContent)
    /** Selects an item at 0 s and, when it has one, opens its Média tab. */
    const select_ = async (itemId: string) => {
      actor.send({ type: 'SELECT_ITEM', itemIds: [itemId] })
      actor.send({ type: 'SEEK', timelineMs: 0 })
      await waitTurns()
      ;[...panel.querySelectorAll<HTMLElement>('.ui-tab')].find((tab) => tab.textContent === 'Média')?.click()
      await waitTurns()
    }

    it('offers Couvrir and Contenir for the image, preselected on Couvrir, and nothing for a text', async () => {
      await select_('words')
      expect(tabs()).not.toContain('Média')
      expect(tiles()).toHaveLength(0)
      await select_('picture')
      expect(tiles().map((candidate) => candidate.textContent)).toEqual(['Couvrir', 'Contenir'])
      expect(tile('Couvrir').classList.contains('ui-tile--active')).toBe(true)
      expect(tile('Contenir').classList.contains('ui-tile--active')).toBe(false)
    })

    it('holds the choice for the whole item, in its content, as one Undo step, and the image follows it', async () => {
      await select_('picture')
      tile('Contenir').click()
      await waitTurns()

      const committed = actor.getSnapshot().context.scene!
      expect(committed.contents['picture-content']).toMatchObject({ mediaFit: 'contain', source: SOURCE, mediaId: 'media-1' })
      expect(committed.decors['picture-decor']).not.toHaveProperty('mediaFit')
      expect(committed.items.find((item) => item.id === 'picture')!.keyframes).toHaveLength(1)
      expect(sceneRoot.querySelector<HTMLElement>('img')!.style.objectFit).toBe('contain')

      actions.undo()
      await waitTurns()
      expect(actor.getSnapshot().context.scene!.contents['picture-content']).not.toHaveProperty('mediaFit')
      expect(sceneRoot.querySelector<HTMLElement>('img')!.style.objectFit).toBe('cover')
    })
  })
})

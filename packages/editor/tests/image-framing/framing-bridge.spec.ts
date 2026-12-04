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
import { IMAGE_FRAMING_ICON_SIZE_PX } from '../../src/app/config/image-framing'

const PICTURE = '/api/media/media-picture.png'

/** A 800 × 160 picture is shown in a 320 × 160 frame (the scene is 800 px wide): covering it, 480 px hang out sideways. */
const NATURAL = { width: 800, height: 160 }

/** One picture and one text, so that the control can be seen on the first and not on the second. */
function framingScene(pictureX = 10): EditorScene {
  return {
    id: 'framing-bridge',
    meta: { title: 'Framing', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
    items: [
      {
        id: 'picture', type: 'image', parentId: null, order: 'a', visible: true, contentId: 'picture-content', initialDecorId: 'picture-decor',
        keyframes: [{ id: 'picture-in', timeMs: 0, decorId: 'picture-decor', channel: 'pose' }],
      },
      {
        id: 'caption', type: 'text', parentId: null, order: 'b', visible: true, contentId: 'caption-content', initialDecorId: 'caption-decor',
        keyframes: [{ id: 'caption-in', timeMs: 0, decorId: 'caption-decor', channel: 'pose' }],
      },
    ],
    contents: {
      'picture-content': { id: 'picture-content', type: 'image', source: PICTURE },
      'caption-content': { id: 'caption-content', type: 'text', text: 'Caption' },
    },
    decors: {
      root: { id: 'root' },
      'picture-decor': { id: 'picture-decor', offset: { translate: { x: pictureX, y: 10 }, width: 40, height: 20 } },
      'caption-decor': { id: 'caption-decor', offset: { translate: { x: 10, y: 60 }, width: 40, height: 10 } },
    },
    zones: {},
    markerTracks: {},
  }
}

/** jsdom loads no image: this one answers the preload as the network would. */
class NetworkImage extends EventTarget {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  set src(_url: string) {
    queueMicrotask(() => this.onload?.())
  }
}

function pointerEvent(type: string, clientX: number, clientY: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'buttons', { value: type === 'pointerup' ? 0 : 1 })
  return event
}

describe('image framing on a selected picture', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let coordination: EditorCoordinationBridge
  let sceneBridge: ReturnType<typeof createScenePlayerBridge>
  let decorBridge: ReturnType<typeof createDecorEditorBridge>
  let host: HTMLElement
  /** Where the picture starts, in the 100 wide scene: set before each test through `pictureX`. */
  let pictureX = 10
  const turns = async (count = 40) => { for (let turn = 0; turn < count; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)) }

  async function mount(): Promise<void> {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
    vi.stubGlobal('Image', NetworkImage)
    // jsdom decodes no image: the natural size the browser would read from the file is given here.
    Object.defineProperty(HTMLImageElement.prototype, 'naturalWidth', { configurable: true, get: () => NATURAL.width })
    Object.defineProperty(HTMLImageElement.prototype, 'naturalHeight', { configurable: true, get: () => NATURAL.height })
    HTMLElement.prototype.setPointerCapture = () => undefined
    HTMLElement.prototype.hasPointerCapture = () => false
    HTMLElement.prototype.releasePointerCapture = () => undefined
    actor = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(actor)
    actor.send({ type: 'SCENE_LOADED', scene: framingScene(pictureX) })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    host = document.createElement('div')
    host.style.width = '800px'
    Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
    Object.defineProperty(host, 'clientWidth', { configurable: true, value: 800 })
    Object.defineProperty(host, 'clientHeight', { configurable: true, value: 450 })
    const panel = document.createElement('div')
    document.body.append(host, panel)
    sceneBridge = createScenePlayerBridge(host, actor, coordination)
    decorBridge = createDecorEditorBridge(panel, actor, coordination, actions)
    await turns()
  }

  beforeEach(async () => {
    pictureX = 10
    await mount()
  })

  afterEach(() => {
    decorBridge.destroy()
    actions.destroy()
    sceneBridge.destroy()
    coordination.destroy()
    actor.stop()
    document.body.replaceChildren()
    vi.unstubAllGlobals()
    delete (HTMLImageElement.prototype as { naturalWidth?: number }).naturalWidth
    delete (HTMLImageElement.prototype as { naturalHeight?: number }).naturalHeight
  })

  const icon = () => host.querySelector<HTMLElement>('[data-image-framing]')!
  const selectionFrame = () => host.querySelector<HTMLElement>('[data-selection-frame="v2"]')!
  const pictureDecor = () => actor.getSnapshot().context.scene!.decors['picture-decor']!

  async function select(itemId: string, keyframeId: string): Promise<void> {
    actions.selectItem([itemId], keyframeId)
    actor.send({ type: 'SEEK', timelineMs: 0 })
    await turns()
  }

  it('shows the icon on a selected picture only', async () => {
    expect(icon().style.display).toBe('none')
    await select('caption', 'caption-in')
    expect(icon().style.display).toBe('none')
    await select('picture', 'picture-in')
    expect(icon().style.display).toBe('')
    expect(icon().getAttribute('aria-pressed')).toBe('false')
  })

  it('keeps the icon in the scene when the picture goes past its right edge', async () => {
    decorBridge.destroy(); actions.destroy(); sceneBridge.destroy(); coordination.destroy(); actor.stop()
    document.body.replaceChildren()
    // 70 + 40 = 110: the top-right corner of the picture is 10 % of the scene outside.
    pictureX = 70
    await mount()
    await select('picture', 'picture-in')
    expect(icon().style.display).toBe('')
    expect(Number.parseFloat(icon().style.left) + IMAGE_FRAMING_ICON_SIZE_PX).toBeLessThanOrEqual(800)
  })

  it('hides the Selection Frame while the picture is being framed, and brings it back afterwards', async () => {
    await select('picture', 'picture-in')
    expect(selectionFrame().style.display).not.toBe('none')
    icon().click()
    await turns()
    expect(actor.getSnapshot().context.imageFraming).toBe(true)
    expect(icon().getAttribute('aria-pressed')).toBe('true')
    expect(selectionFrame().style.display).toBe('none')
    icon().click()
    await turns()
    expect(icon().getAttribute('aria-pressed')).toBe('false')
    expect(selectionFrame().style.display).not.toBe('none')
  })

  it('writes the position on the keyframe once the drag is released, as one Undo step', async () => {
    await select('picture', 'picture-in')
    icon().click()
    await turns()
    // 48 px to the right shows more of the left side: 48 / 480 of the free space, from the center.
    icon().dispatchEvent(pointerEvent('pointerdown', 100, 100))
    icon().dispatchEvent(pointerEvent('pointermove', 148, 100))
    expect(pictureDecor().style?.['object-position']).toBeUndefined()
    // The picture follows the pointer while it moves, before anything is written to the document.
    await turns()
    expect(host.querySelector<HTMLElement>('[data-item-id="story-main:picture"]')!.style.objectPosition).toBe('40% 50%')
    icon().dispatchEvent(pointerEvent('pointerup', 148, 100))
    await turns()

    expect(pictureDecor().style?.['object-position']).toBe('40% 50%')
    expect(host.querySelector<HTMLElement>('[data-item-id="story-main:picture"]')!.style.objectPosition).toBe('40% 50%')
    expect(host.querySelector<HTMLElement>('[data-item-id="story-main:picture"] img')!.style.objectPosition).toBe('inherit')
    expect(pictureDecor().offset).toEqual({ translate: { x: 10, y: 10 }, width: 40, height: 20 })

    actions.undo()
    await turns()
    expect(pictureDecor().style?.['object-position']).toBeUndefined()
  })

  it('moves on from the position already written', async () => {
    await select('picture', 'picture-in')
    icon().click()
    await turns()
    icon().dispatchEvent(pointerEvent('pointerdown', 100, 100))
    icon().dispatchEvent(pointerEvent('pointermove', 148, 100))
    icon().dispatchEvent(pointerEvent('pointerup', 148, 100))
    await turns()
    icon().dispatchEvent(pointerEvent('pointerdown', 100, 100))
    icon().dispatchEvent(pointerEvent('pointermove', 148, 148))
    icon().dispatchEvent(pointerEvent('pointerup', 148, 148))
    await turns()
    // Vertically the picture has no free space: only the horizontal position moved again.
    expect(pictureDecor().style?.['object-position']).toBe('30% 50%')
  })

  it('writes nothing when the drag is cancelled', async () => {
    await select('picture', 'picture-in')
    icon().click()
    await turns()
    icon().dispatchEvent(pointerEvent('pointerdown', 100, 100))
    icon().dispatchEvent(pointerEvent('pointermove', 148, 100))
    icon().dispatchEvent(pointerEvent('pointercancel', 148, 100))
    await turns()
    expect(pictureDecor().style?.['object-position']).toBeUndefined()
  })

  it('ends when another item is selected', async () => {
    await select('picture', 'picture-in')
    icon().click()
    await turns()
    await select('caption', 'caption-in')
    expect(actor.getSnapshot().context.imageFraming).toBe(false)
    expect(icon().style.display).toBe('none')
  })
})

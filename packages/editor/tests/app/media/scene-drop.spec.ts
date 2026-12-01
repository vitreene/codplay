/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../../src/app/facades/editor-actions-facade'
import { MediaCatalogue } from '../../../src/app/media/media-catalogue'
import { MEDIA_DRAG_TYPE } from '../../../src/app/media/media-config'
import type { StoredMedia } from '../../../src/app/media/media-types'
import { createSceneDrop, SCENE_MEDIA_DROP_CLASS } from '../../../src/app/media/scene-drop/scene-drop'
import { createEmptyEditorScene } from '../../../src/app/scenes/editor-scene'
import type { BridgeHandle } from '../../../src/app/bridges/types'

/** A catalogue entry of 1600 × 900 pixels, owned by the scene. */
function media(id: string, name: string, kind: StoredMedia['kind']): StoredMedia {
  return { id, name, kind, mimeType: `${kind}/x`, size: 10, width: 1600, height: 900, url: `/api/media/${id}.${name.split('.').pop()}`, sceneIds: ['drop-scene'] }
}
const KNOWN = [media('m-image', 'known.png', 'image'), media('m-video', 'known.mp4', 'video'), media('m-sound', 'known.mp3', 'audio')]

/** The scene frame is 800 × 450 pixels at (100, 50): one cqw is 8 pixels. */
const FRAME = { left: 100, top: 50, width: 800, height: 450 }

/** A drag event as the browser delivers it: its payload and its position. */
function dragEvent(type: 'dragover' | 'drop' | 'dragleave', payload: { types?: string[]; data?: Record<string, string>; files?: File[] }, point = { x: 500, y: 275 }) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  const data = payload.data ?? {}
  Object.defineProperties(event, {
    clientX: { value: point.x },
    clientY: { value: point.y },
    dataTransfer: { value: { types: payload.types ?? Object.keys(data), files: payload.files ?? [], getData: (key: string) => data[key] ?? '', dropEffect: '' } },
  })
  return event
}
const binDrag = (id: string) => ({ data: { [MEDIA_DRAG_TYPE]: id } })

describe('media dropped on the scene', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let catalogue: MediaCatalogue
  let host: HTMLElement
  let drop: BridgeHandle
  let posted: string[]

  beforeEach(async () => {
    posted = []
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    const scene = createEmptyEditorScene('Drop')
    actions.loadScene({ ...scene, id: 'drop-scene', rootCapsule: { ...scene.rootCapsule!, grid: { rows: 1, cols: 1 } } })
    catalogue = new MediaCatalogue({
      fetch: async (input, init) => {
        if (init?.method !== 'POST') return Response.json({ media: KNOWN })
        const name = new URL(input, 'http://editor.test').searchParams.get('name')!
        posted.push(name)
        const kind = name.endsWith('.mp3') ? 'audio' : name.endsWith('.mp4') ? 'video' : 'image'
        return Response.json({ media: media(`m-new-${posted.length}`, name, kind), created: true }, { status: 201 })
      },
      readSize: async () => ({ width: 1600, height: 900 }),
      ensureSceneSaved: async () => undefined,
    })
    await catalogue.open()
    host = document.createElement('div')
    host.getBoundingClientRect = () => ({ ...FRAME, x: FRAME.left, y: FRAME.top, right: FRAME.left + FRAME.width, bottom: FRAME.top + FRAME.height, toJSON: () => ({}) })
    document.body.append(host)
    drop = createSceneDrop({ host, controller, actions, catalogue, getAuthorTimeMs: () => 1500 })
  })

  afterEach(() => {
    drop.destroy()
    actions.destroy()
    controller.stop()
    host.remove()
  })

  const items = () => controller.getSnapshot().context.scene!.items
  const dropOn = async (payload: Parameters<typeof dragEvent>[1], point?: { x: number; y: number }) => {
    const event = dragEvent('drop', payload, point)
    host.dispatchEvent(event)
    await Promise.resolve()
    return event
  }

  it('creates an image item at the drop point, in the proportions of the media, born at the playhead', async () => {
    const event = await dropOn(binDrag('m-image'))
    expect(event.defaultPrevented).toBe(true)
    const [item] = items()
    const scene = controller.getSnapshot().context.scene!
    expect(item).toMatchObject({ type: 'image', parentId: null })
    expect(item!.keyframes[0]).toMatchObject({ timeMs: 1500 })
    expect(scene.contents[item!.contentId!]).toMatchObject({ source: '/api/media/m-image.png', mediaId: 'm-image' })
    // The point (500, 275) is the middle of the frame: 50 cqw across, 28.125 cqw down.
    expect(scene.decors[item!.initialDecorId]!.offset).toEqual({ translate: { x: 30, y: 16.88 }, width: 40, height: 22.5 })
    expect(controller.getSnapshot().context.selection.itemIds).toEqual([item!.id])
  })

  it('creates a video item the same way', async () => {
    await dropOn(binDrag('m-video'))
    expect(items().map((item) => item.type)).toEqual(['video'])
  })

  it('puts the media in the selected capsule, whatever the drop point', async () => {
    actions.runTransaction([{ name: 'createCapsule', args: { itemId: 'cap', geometry: { translate: { x: 5, y: 5 }, width: 30, height: 30 }, capsuleDef: { kind: 'grille', distribution: { mode: 'sequential' } }, introTimeMs: 0 } }])
    actions.selectItem(['cap'])
    await dropOn(binDrag('m-image'), { x: 880, y: 480 })
    expect(items().find((item) => item.type === 'image')).toMatchObject({ parentId: 'cap' })
  })

  it('shows that the scene accepts the drag, and stops showing it when the drag leaves or ends', () => {
    const over = dragEvent('dragover', binDrag('m-image'))
    host.dispatchEvent(over)
    expect(over.defaultPrevented).toBe(true)
    expect(host.classList.contains(SCENE_MEDIA_DROP_CLASS)).toBe(true)
    host.dispatchEvent(dragEvent('dragleave', binDrag('m-image')))
    expect(host.classList.contains(SCENE_MEDIA_DROP_CLASS)).toBe(false)
    host.dispatchEvent(dragEvent('dragover', { types: ['Files'] }))
    expect(host.classList.contains(SCENE_MEDIA_DROP_CLASS)).toBe(true)
    host.dispatchEvent(dragEvent('drop', { types: ['Files'] }))
    expect(host.classList.contains(SCENE_MEDIA_DROP_CLASS)).toBe(false)
  })

  it('does not accept what is not a media, nor a sound, nor a media it does not know', async () => {
    const text = dragEvent('dragover', { types: ['text/plain'] })
    host.dispatchEvent(text)
    expect(text.defaultPrevented).toBe(false)
    expect(host.classList.contains(SCENE_MEDIA_DROP_CLASS)).toBe(false)
    await dropOn(binDrag('m-sound'))
    await dropOn(binDrag('unknown'))
    expect(items()).toEqual([])
  })

  it('does nothing while the author is tracing an item', async () => {
    actions.beginItemCreation('bloc', 'transform')
    const over = dragEvent('dragover', binDrag('m-image'))
    host.dispatchEvent(over)
    expect(over.defaultPrevented).toBe(false)
    await dropOn(binDrag('m-image'))
    expect(items()).toEqual([])
  })

  it('imports a file dropped from the desktop, then places it like a media of the bin', async () => {
    await dropOn({ types: ['Files'], files: [new File(['x'], 'desktop.png')] })
    await expect.poll(() => items().length).toBe(1)
    expect(posted).toEqual(['desktop.png'])
    expect(items()[0]).toMatchObject({ type: 'image' })
    expect(catalogue.getState().media.map((entry) => entry.name)).toContain('desktop.png')
  })

  it('only imports a sound dropped from the desktop', async () => {
    await dropOn({ types: ['Files'], files: [new File(['x'], 'voice.mp3')] })
    await expect.poll(() => posted).toEqual(['voice.mp3'])
    expect(items()).toEqual([])
  })

  it('refuses several files at once with a message, for now', async () => {
    await dropOn({ types: ['Files'], files: [new File(['x'], 'one.png'), new File(['y'], 'two.png')] })
    expect(posted).toEqual([])
    expect(items()).toEqual([])
    expect(catalogue.getState().errors).toEqual([{ name: '', message: 'Déposer un seul fichier à la fois sur la scène.' }])
  })

  it('stops listening once destroyed', async () => {
    drop.destroy()
    await dropOn(binDrag('m-image'))
    expect(items()).toEqual([])
  })
})

/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { Content, EditorScene, Item } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/** Keeps frame advancement under test control. */
const MANUAL_SCHEDULER: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }

/** Sources the fixtures resolve to: the extension is what CodPlay uses to type a resource. */
const IMAGE_SOURCE = '/media/picture.png'
const VIDEO_SOURCE = '/media/movie.mp4'

/** One scene holding a single image or video item with its own geometry, border and rounded corners. */
function sceneWithMediaItem(type: 'image' | 'video', content: Omit<Content, 'id' | 'type'>): EditorScene {
  const item: Item = {
    id: 'media-item', type, parentId: null, order: 'a', visible: true, contentId: 'media-content', initialDecorId: 'media-decor',
    keyframes: [
      { id: 'in', timeMs: 0, decorId: 'media-decor', channel: 'pose' },
      { id: 'out', timeMs: 4000, decorId: 'out-decor', channel: 'pose' },
    ],
  }
  return {
    id: `media-fit-${type}`,
    meta: { title: 'Media fit', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    decors: {
      'root-decor': { id: 'root-decor' },
      'media-decor': {
        id: 'media-decor',
        offset: { translate: { x: 10, y: 10 }, width: 40, height: 20 },
        style: { 'border-width': '1cqw', 'border-style': 'solid', 'border-radius': '3cqw' },
      },
      'out-decor': { id: 'out-decor', offset: { translate: { x: 30, y: 30 }, width: 20, height: 40 } },
    },
    contents: { 'media-content': { id: 'media-content', type, source: type === 'image' ? IMAGE_SOURCE : VIDEO_SOURCE, ...content } },
    items: [item],
    zones: {},
    markerTracks: {},
  }
}

describe('framing of an image or a video item', () => {
  let owner: CodPlay | undefined

  afterEach(() => {
    owner?.destroy()
    owner = undefined
    document.body.replaceChildren()
  })

  /** Mounts the scene on a real instance and returns the native part of the item with its frame. */
  async function mount(scene: EditorScene, part: 'img' | 'video') {
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL_SCHEDULER, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    owner.resources.register({
      loaded: [IMAGE_SOURCE, VIDEO_SOURCE],
      skipped: [],
      metadata: { [IMAGE_SOURCE]: { type: 'image', width: 160, height: 96 }, [VIDEO_SOURCE]: { type: 'video', durationMs: 10_000 } },
    })
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
    await instance.telco.seek(result.preRollMs)
    const frame = root.querySelector<HTMLElement>(`[data-item-id="${EDITOR_V2_STORY_ID}:media-item"]`)!
    return { instance, preRollMs: result.preRollMs, frame, native: frame.querySelector<HTMLElement>(part)! }
  }

  it.each([
    { type: 'image' as const, part: 'img' as const },
    { type: 'video' as const, part: 'video' as const },
  ])('covers its frame by default and contains the whole $type on request', async ({ type, part }) => {
    const covering = await mount(sceneWithMediaItem(type, {}), part)
    expect(covering.native.style).toMatchObject({ width: '100%', height: '100%', objectFit: 'cover' })
    owner!.destroy()
    document.body.replaceChildren()

    const containing = await mount(sceneWithMediaItem(type, { mediaFit: 'contain' }), part)
    expect(containing.native.style.objectFit).toBe('contain')
  })

  it.each([
    { type: 'image' as const, part: 'img' as const },
    { type: 'video' as const, part: 'video' as const },
  ])('keeps the $type inside the rounded border of its frame, whatever the size of the item', async ({ type, part }) => {
    const { instance, frame, native } = await mount(sceneWithMediaItem(type, {}), part)
    // One item, one element: the item's root is the native visual root itself.
    const visual = frame
    expect(visual.contains(native)).toBe(true)
    expect(visual.style.overflow).toBe('hidden')
    expect(native.style.display).toBe('block')

    // The part is sized by percentages: the interpolated size of the item reaches it unchanged.
    await instance.telco.seek(2300)
    expect(native.style).toMatchObject({ width: '100%', height: '100%', objectFit: 'cover' })
    expect(visual.style.overflow).toBe('hidden')
  })
})

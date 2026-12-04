/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { Decor, EditorScene } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/** Keeps frame advancement under test control. */
const MANUAL_SCHEDULER: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }
const IMAGE_SOURCE = '/media/picture.png'

/** One image item whose two keyframes carry the given decor styles, on top of the same geometry and border. */
function imageScene(entry: Decor['style'], exit: Decor['style']): EditorScene {
  return {
    id: 'media-framing',
    meta: { title: 'Media framing', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    decors: {
      'root-decor': { id: 'root-decor' },
      'in-decor': {
        id: 'in-decor',
        offset: { translate: { x: 10, y: 10 }, width: 40, height: 20 },
        style: { 'border-width': '1cqw', 'border-style': 'solid', 'border-radius': '3cqw', ...entry },
      },
      'out-decor': {
        id: 'out-decor',
        offset: { translate: { x: 30, y: 30 }, width: 20, height: 40 },
        style: { 'border-width': '1cqw', 'border-style': 'solid', 'border-radius': '3cqw', ...exit },
      },
    },
    contents: { 'image-content': { id: 'image-content', type: 'image', source: IMAGE_SOURCE } },
    items: [{
      id: 'picture', type: 'image', parentId: null, order: 'a', visible: true, contentId: 'image-content', initialDecorId: 'in-decor',
      keyframes: [
        { id: 'in', timeMs: 0, decorId: 'in-decor', channel: 'pose' },
        // The halfway framing below is that of a linear segment: this fixture owns its easing.
        { id: 'out', timeMs: 4000, decorId: 'out-decor', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 4000, easing: 'linear' } },
      ],
    }],
    zones: {},
    markerTracks: {},
  }
}

describe('framing of an image inside its item (object-position)', () => {
  let owner: CodPlay | undefined

  afterEach(() => {
    owner?.destroy()
    owner = undefined
    document.body.replaceChildren()
  })

  /** Mounts the scene on a real instance, seeks to `timeMs` of the item and returns its frame, visual root and native image. */
  async function mountAt(scene: EditorScene, timeMs: number) {
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL_SCHEDULER, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    owner.resources.register({ loaded: [IMAGE_SOURCE], skipped: [], metadata: { [IMAGE_SOURCE]: { type: 'image', width: 160, height: 96 } } })
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
    await instance.telco.seek(result.preRollMs + timeMs)
    const frame = root.querySelector<HTMLElement>(`[data-item-id="${EDITOR_V2_STORY_ID}:picture"]`)!
    // One item, one element: the item's root is the native image root.
    const visual = frame
    return { frame, visual, native: visual.querySelector<HTMLElement>('img')! }
  }

  it('lets the image take the position of the item, so that the keyframes animate it', async () => {
    const { native } = await mountAt(imageScene({ 'object-position': '30% 70%' }, { 'object-position': '50% 20%' }), 0)
    expect(native.style.objectPosition).toBe('inherit')
  })

  it('writes the position of the keyframe on the item, and the interpolated one between two keyframes', async () => {
    const scene = imageScene({ 'object-position': '30% 70%' }, { 'object-position': '50% 20%' })
    expect((await mountAt(scene, 0)).visual.style.objectPosition).toBe('30% 70%')
    owner!.destroy()
    document.body.replaceChildren()
    expect((await mountAt(scene, 2000)).visual.style.objectPosition).toBe('40% 45%')
    owner!.destroy()
    document.body.replaceChildren()
    expect((await mountAt(scene, 4000)).visual.style.objectPosition).toBe('50% 20%')
  })

  it('changes neither the frame, the size nor the border of the item', async () => {
    const framed = await mountAt(imageScene({ 'object-position': '30% 70%' }, { 'object-position': '50% 20%' }), 2000)
    // The item's single element carries the framing beside its geometry: only the framing differs.
    const framedFrame = framed.frame.style.cssText.replace(/object-position:[^;]*;?\s*/, '').trim()
    const framedImage = framed.native.style.cssText
    owner!.destroy()
    document.body.replaceChildren()
    const plain = await mountAt(imageScene({}, {}), 2000)
    expect(framedFrame).toBe(plain.frame.style.cssText.trim())
    expect(framedImage).toBe(plain.native.style.cssText)
  })
})

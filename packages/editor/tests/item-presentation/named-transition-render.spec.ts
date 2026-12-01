/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { EditorScene, TransitionKey } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/** Keeps frame advancement under test control. */
const MANUAL_SCHEDULER: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }
const IMAGE_SOURCE = '/media/picture.png'

/**
 * One picture that leaves with the given exit. With `curved`, its last pose travels along an arc,
 * which gives the item an explicit rotation baseline: its transform is then split between frame and anchor.
 */
function sceneWithExit(exit: TransitionKey, curved: boolean): EditorScene {
  return {
    id: 'named-exit',
    meta: { title: 'Named exit', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
    items: [{
      id: 'picture', type: 'image', parentId: null, order: 'a', visible: true, contentId: 'content', initialDecorId: 'first',
      keyframes: [
        { id: 'in', timeMs: 0, decorId: 'first', channel: 'pose' },
        { id: 'out', timeMs: 4700, decorId: 'last', channel: 'pose', transitionOut: { kind: 'named', name: exit, durationMs: 300 } },
      ],
    }],
    contents: { content: { id: 'content', type: 'image', source: IMAGE_SOURCE } },
    decors: {
      root: { id: 'root' },
      first: { id: 'first', offset: { translate: { x: 5, y: 10 }, width: 20, height: 20 } },
      last: { id: 'last', offset: { translate: { x: 50, y: 20 }, width: 30, height: 30 }, ...(curved ? { path: 'M 0 0 A 0.68 0.68 0 0 0 1 0' } : {}) },
    },
    zones: {},
    markerTracks: {},
  }
}

describe('named exit of a picture', () => {
  let owner: CodPlay | undefined

  afterEach(() => {
    owner?.destroy()
    owner = undefined
    document.body.replaceChildren()
  })

  /** Mounts the scene and seeks to `timeMs` of the item: returns its frame, its private anchor and the scale of its logical state. */
  async function presentAt(scene: EditorScene, timeMs: number) {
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
    const anchor = [...frame.children].find((child): child is HTMLElement => child instanceof HTMLElement && child.tagName === 'DIV')!
    const state = instance.snapshot.get().states.find((entry) => entry.target.persoId === 'picture')!.state
    const scale = (state.style as { scale?: number }).scale
    return { frame, anchor, scale }
  }

  it.each([{ curved: false }, { curved: true }])('zooms the picture while it fades out (curved: $curved)', async ({ curved }) => {
    const { frame, anchor, scale } = await presentAt(sceneWithExit('zoom', curved), 4850)
    // The state carries the zoom between 1 and 2.5; one of the two elements of the item shows it.
    expect(scale).toBeGreaterThan(1)
    const shown = [frame.querySelector('style'), anchor].map((element) => `${element?.getAttribute('style')}`).join(' ')
    expect(shown).toMatch(new RegExp(`scale\\(${scale}\\)|scale: ${scale}`))
  })

  it('leaves the picture at its size for an exit without zoom', async () => {
    const { frame, anchor, scale } = await presentAt(sceneWithExit('fade', true), 4850)
    expect(scale).toBeUndefined()
    expect(`${frame.querySelector('style')?.getAttribute('style')} ${anchor.getAttribute('style')}`).not.toMatch(/scale: [^n]/)
  })
})

/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { EditorScene } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/**
 * One bordered, rotated text item with an off-centre pivot, moved along a curve between two poses:
 * everything the old item chain (frame, private rule, anchors) used to carry.
 */
function curvedItemScene(): EditorScene {
  return {
    id: 'item-element',
    meta: { title: 'One item, one element', durationMs: 2_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    decors: {
      root: { id: 'root' },
      first: {
        id: 'first',
        offset: { translate: { x: 10, y: 10 }, width: 20, height: 12, rotate: 30, rotationOrigin: { fx: 0, fy: 0 } },
        style: { 'border-width': '0.6cqw', 'border-style': 'solid', 'background-color': '#ff0000' },
      },
      second: {
        id: 'second',
        offset: { translate: { x: 60, y: 25 }, width: 20, height: 12, rotate: 30, rotationOrigin: { fx: 0, fy: 0 } },
        path: 'M 0 0 A 0.7 0.7 0 0 1 1 0',
      },
    },
    contents: { content: { id: 'content', type: 'text', text: 'One element' } },
    items: [{
      id: 'item', type: 'text', parentId: null, order: 'm', visible: true, contentId: 'content', initialDecorId: 'first',
      keyframes: [
        { id: 'first-kf', timeMs: 0, decorId: 'first', channel: 'pose' },
        { id: 'second-kf', timeMs: 1_000, decorId: 'second', channel: 'pose' },
      ],
    }],
    zones: {},
    markerTracks: {},
  }
}

describe('Editor item presentation — one item, one element', () => {
  let owner: CodPlay | undefined

  afterEach(() => {
    owner?.destroy()
    owner = undefined
    document.body.replaceChildren()
  })

  /** Mounts the real Builder output on a real instance. */
  function mount(scene: EditorScene) {
    const built = buildSceneDocV2(scene)
    if (!built.ok) throw new Error(JSON.stringify(built.diagnostics))
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: built.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
    const item = () => root.querySelector<HTMLElement>(`[data-item-id="${EDITOR_V2_STORY_ID}:item"]`)!
    return { built, instance, root, item }
  }

  it('renders the item as the native root itself, with its placement classes and identity', async () => {
    const { built, instance, root, item } = mount(curvedItemScene())
    await instance.telco.seek(built.preRollMs)

    expect(item().classList.contains('editor-item')).toBe(true)
    expect(item().children).toHaveLength(0)
    expect(item().textContent).toBe('One element')
    expect(root.querySelectorAll('style')).toHaveLength(0)
    expect(built.styleSheet).toContain('.editor-item{box-sizing:border-box}')
  })

  it('writes computed results only: no CSS formula, variable nor important declaration', async () => {
    const { built, instance, item } = mount(curvedItemScene())
    for (const timeMs of [0, 500, 1_000]) {
      await instance.telco.seek(built.preRollMs + timeMs)
      const declared = item().getAttribute('style') ?? ''
      expect(declared).not.toMatch(/calc\(|max\(|min\(|round\(|var\(|!important/)
    }
  })

  it('declares the authored pivot on the root, during the move segment and at rest after it', async () => {
    const { built, instance, item } = mount(curvedItemScene())
    await instance.telco.seek(built.preRollMs + 1_500)
    expect(item().style.transformOrigin).toBe('0% 0%')
    expect(item().style.transform).toContain('rotate(30deg)')

    await instance.telco.seek(built.preRollMs + 500)
    expect(instance.presentation.get()?.items.find((entry) => entry.itemId === `${EDITOR_V2_STORY_ID}:item`)?.activeSegmentId).toBeDefined()
    expect(item().style.transform).toMatch(/^matrix\(/)
    expect(item().style.transformOrigin).toBe('0% 0%')
  })
})

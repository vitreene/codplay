/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import type { Decor, EditorScene, Keyframe } from '../../src/app/commands/types'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/**
 * One item whose width and scale run from 0 to 2000 ms, with an optional middle pose keyframe at
 * 1000 ms that defines only the given decor, and an optional decoration keyframe.
 */
function scene(middle?: Omit<Decor, 'id'>, decoration?: Omit<Decor, 'id'>): EditorScene {
  const keyframes: Keyframe[] = [
    { id: 'a', timeMs: 0, decorId: 'first', channel: 'pose' },
    ...(middle === undefined ? [] : [{ id: 'm', timeMs: 1000, decorId: 'middle', channel: 'pose' as const }]),
    ...(decoration === undefined ? [] : [{ id: 'd', timeMs: 1000, decorId: 'decoration', channel: 'decor' as const }]),
    { id: 'b', timeMs: 2000, decorId: 'last', channel: 'pose' },
  ]
  return {
    id: 'property-segments',
    meta: { title: 'Property segments', durationMs: 2000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{ id: 'item', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'first', keyframes }],
    contents: {},
    decors: {
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 20, height: 10, scale: { x: 1, y: 1 } }, style: { opacity: '0.2', 'background-color': '#ff0000' } },
      last: { id: 'last', offset: { translate: { x: 50, y: 10 }, width: 40, height: 10, scale: { x: 1.4, y: 1.4 } }, style: { opacity: '1', 'background-color': '#ff0000' } },
      ...(middle === undefined ? {} : { middle: { id: 'middle', ...middle } }),
      ...(decoration === undefined ? {} : { decoration: { id: 'decoration', ...decoration } }),
    },
    zones: {},
    markerTracks: {},
  }
}

describe('each property runs between the keyframes that define it', () => {
  let owner: CodPlay | undefined
  afterEach(() => { owner?.destroy(); document.body.replaceChildren() })

  /** Seeks a built scene to each author time and reads the item's logical style there. */
  async function stylesAt(editorScene: EditorScene, times: readonly number[]): Promise<Record<string, unknown>[]> {
    owner?.destroy()
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const result = buildSceneDocV2(editorScene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: editorScene.id, ...compiled, root })
    const styles: Record<string, unknown>[] = []
    for (const timeMs of times) {
      await instance.telco.seek(timeMs + result.preRollMs)
      styles.push(instance.snapshot.get()!.states.find((entry) => entry.target.persoId === 'item')!.state.style as Record<string, unknown>)
    }
    return styles
  }

  it('leaves the scale and the width of a segment unchanged when a keyframe defines only the position', async () => {
    const times = [250, 500, 1000, 1500, 1750]
    const without = await stylesAt(scene(), times)
    const withPositionOnly = await stylesAt(scene({ offset: { translate: { x: 30, y: 30 } } }), times)
    for (const [index, style] of withPositionOnly.entries()) {
      expect(style.scaleX).toBeCloseTo(without[index]!.scaleX as number, 6)
      expect(style.width).toEqual(without[index]!.width)
    }
    // The position itself is cut by the keyframe.
    expect(withPositionOnly[2]!.y).toMatchObject({ value: 30 })
  })

  it('names a segment by its source when keyframes lie between, and the skipped keyframe cuts nothing else', () => {
    const result = buildSceneDocV2(scene({ offset: { translate: { x: 30, y: 30 } } }))
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const actions = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!.actions as Record<string, { style?: Record<string, unknown> }>
    expect(Object.keys(actions['item-kf-m']!.style!).sort()).toEqual(['x', 'y'])
    expect(Object.keys(actions['item-kf-b']!.style!).sort()).toEqual(['x', 'y'])
    expect(Object.keys(actions['item-kf-b-from-a']!.style!).sort()).toEqual(['scaleX', 'scaleY', 'width'])
  })

  it('lets the opacity run through a decoration keyframe that defines only the colour', async () => {
    const times = [250, 500, 1000, 1500]
    const without = await stylesAt(scene(), times)
    const withColourOnly = await stylesAt(scene(undefined, { style: { 'background-color': '#00ff00' } }), times)
    for (const [index, style] of withColourOnly.entries()) {
      expect(Number(style.opacity)).toBeCloseTo(Number(without[index]!.opacity), 6)
    }
  })
})

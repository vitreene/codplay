import { describe, expect, it } from 'vitest'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { EditorScene } from '../../src/app/commands/types'

/** One text item through three pose keyframes, the second and third at the same place. */
function pauseScene(rotationMode: 'tangent' | 'manual'): EditorScene {
  return {
    id: 'gesture-hold-and-pause',
    meta: { title: 'Hold and pause', durationMs: 4_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    decors: {
      root: { id: 'root' },
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 20, height: 10 } },
      second: { id: 'second', offset: { translate: { x: 50, y: 30 }, width: 20, height: 10 } },
      third: { id: 'third', offset: { translate: { x: 50, y: 30 }, width: 20, height: 10 } },
    },
    contents: { text: { id: 'text', type: 'text', text: 'Pause' } },
    items: [{
      id: 'item', type: 'text', parentId: null, order: 'm', visible: true, contentId: 'text', initialDecorId: 'first', rotationMode,
      keyframes: [
        { id: 'first-kf', timeMs: 0, decorId: 'first', channel: 'pose', transitionIn: { kind: 'named', name: 'swipe-left', durationMs: 300 } },
        { id: 'second-kf', timeMs: 1_000, decorId: 'second', channel: 'pose' },
        { id: 'third-kf', timeMs: 3_000, decorId: 'third', channel: 'pose' },
      ],
    }],
    zones: {},
    markerTracks: {},
  }
}

/** Actions of the built item. */
function itemActions(scene: EditorScene, hold?: Parameters<typeof buildSceneDocV2>[4]) {
  const built = buildSceneDocV2(scene, new Map(), { rootWidthPx: 800, pixelRatio: 1 }, undefined, hold)
  if (!built.ok) throw new Error(JSON.stringify(built.diagnostics))
  const perso = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((candidate) => candidate.id === 'item')!
  return { initial: perso.initial as { style: Record<string, unknown> }, actions: perso.actions as Record<string, { style?: Record<string, unknown>; move?: unknown }> }
}

describe('Builder — editing gesture hold and tangent pause', () => {
  it('shows a held item at the held pose, without any pose segment', () => {
    const hold = { itemId: 'item', offset: { translate: { x: 33, y: 22 }, width: 20, height: 10, rotate: 15 } }
    const { initial, actions } = itemActions(pauseScene('manual'), hold)
    expect(initial.style).toMatchObject({ x: 33, y: 22, rotate: 15 })
    expect(Object.values(actions).some((action) => action.move !== undefined)).toBe(false)
    expect(Object.values(actions).some((action) => action.style?.width !== undefined || action.style?.rotate !== undefined)).toBe(false)
  })

  it('joins the segment after a tangent pause progressively, from the heading held during the pause, by the shortest turn', () => {
    const scene = pauseScene('tangent')
    scene.decors.fourth = { id: 'fourth', offset: { translate: { x: 10, y: 50 }, width: 20, height: 10 } }
    scene.items[0]!.keyframes.push({ id: 'fourth-kf', timeMs: 4_000, decorId: 'fourth', channel: 'pose' })
    scene.meta.durationMs = 5_000
    const { actions } = itemActions(scene)
    // Incoming heading (10,10)→(50,30): 26.57°; outgoing (50,30)→(10,50): 153.43°; shortest turn −126.87°.
    const offset = (actions['item-kf-fourth-kf']!.style!.x as { rotateOffset: { from: number; to: number } }).rotateOffset
    expect(offset.from).toBeCloseTo(-126.87, 2)
    expect(offset.to).toBe(0)
    expect(actions['item-kf-third-kf']?.style?.x).toBeUndefined()
  })

  it('emits no path for a tangent pause, so the incoming oriented rotation stays in the state', () => {
    const { actions } = itemActions(pauseScene('tangent'))
    expect(actions['item-kf-second-kf']).toHaveProperty('style.x.orientToPath', true)
    expect(actions['item-kf-third-kf']?.style?.x).toBeUndefined()
    expect(actions['item-kf-third-kf']?.style?.rotate).toBeUndefined()
  })
})

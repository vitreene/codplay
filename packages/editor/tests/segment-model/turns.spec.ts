import { describe, expect, it } from 'vitest'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { resolvePoseStyleAtTime } from '../../src/builder-v2/decor-resolution'
import { SegmentOperations, type SegmentResult } from '../../src/segment-model/segment-operations'

/** The scene of a segment operation the test expects to succeed. */
function sceneOf(result: SegmentResult) {
  if (!result.ok) throw new Error(`refused: ${result.property}`)
  return result.scene
}

/** One item turning from `from`° to `to`° over 0 → 1000 ms, linear, with `turns` on its target. */
function turningScene(from: number, to: number, turns: number, rotationMode: Item['rotationMode'] = 'manual'): EditorScene {
  return {
    id: 'turns',
    meta: { title: 'Turns', durationMs: 2000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{
      id: 'item', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'first', rotationMode,
      keyframes: [
        { id: 'a', timeMs: 0, decorId: 'first', channel: 'pose' },
        { id: 'b', timeMs: 1000, decorId: 'last', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 1000, easing: 'linear' } },
      ],
    }],
    contents: {},
    decors: {
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 10, height: 10, rotate: from } },
      last: { id: 'last', offset: { translate: { x: 10, y: 10 }, rotate: to, turns } },
    },
    zones: {},
    markerTracks: {},
  }
}

/** The rotation tween the Builder writes for the segment ending at `b`. */
function rotationTween(scene: EditorScene) {
  const result = buildSceneDocV2(scene)
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  const actions = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!.actions as Record<string, { style?: Record<string, { from: number; to: number }> }>
  return { tween: actions['item-kf-b']?.style?.rotate, diagnostics: result.diagnostics }
}

describe('turns of a rotation segment (L-11)', () => {
  it.each([
    { from: 0, to: 0, turns: 1, end: 360 },
    { from: 0, to: 90, turns: 1, end: 450 },
    { from: 0, to: 270, turns: 1, end: 270 },
    { from: 0, to: 0, turns: -2, end: -720 },
  ])('turns $from° → $to° with $turns turn(s) up to $end°', ({ from, to, turns, end }) => {
    expect(rotationTween(turningScene(from, to, turns)).tween).toMatchObject({ from, to: end })
    // The value shown halfway through is the same single ACE calculation.
    expect(resolvePoseStyleAtTime(turningScene(from, to, turns), turningScene(from, to, turns).items[0]!, 500).rotate).toBeCloseTo(end / 2, 6)
  })

  it('realizes no turns on an item that follows its trajectory, and says so', () => {
    const { tween, diagnostics } = rotationTween(turningScene(0, 0, 1, 'tangent'))
    expect(tween).toBeUndefined()
    expect(diagnostics.map(({ code }) => code)).toContain('EDITOR_V2_TURNS_ON_TANGENT')
  })

  it('shares the turns between the two pieces of a cut, and a merge gives them back', () => {
    const scene = turningScene(0, 0, 1)
    // Halfway, the item has travelled 180°: the keyframe defines that angle.
    const cut = sceneOf(SegmentOperations.cut(scene, {
      itemId: 'item',
      keyframe: { kind: 'new', keyframeId: 'm', decorId: 'middle', timeMs: 500 },
      captured: { pose: { translate: { x: 10, y: 10 } } },
      edits: { offset: { rotate: 180 } },
    }))
    const [first, second] = [cut.decors.middle!.offset!, cut.decors[cut.items[0]!.keyframes.find(({ id }) => id === 'b')!.decorId]!.offset!]
    // Each piece travels 180°, through one turn added to its shortest arc of −180°.
    expect([first.rotate, first.turns, second.turns]).toEqual([180, 1, 1])
    const result = buildSceneDocV2(cut)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const actions = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!.actions as Record<string, { style?: Record<string, unknown> }>
    expect(actions['item-kf-m']!.style!.rotate).toMatchObject({ from: 0, to: 180 })
    expect(actions['item-kf-b']!.style!.rotate).toMatchObject({ from: -180, to: 0 })

    const merged = sceneOf(SegmentOperations.merge(cut, { itemId: 'item', keyframeId: 'm' }))
    const target = merged.items[0]!.keyframes.find(({ id }) => id === 'b')!
    expect(merged.decors[target.decorId]!.offset!.turns).toBe(1)
  })
})

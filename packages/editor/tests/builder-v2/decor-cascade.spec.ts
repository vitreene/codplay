import { parseColor } from 'ace'
import { describe, expect, it } from 'vitest'
import { resolveEffectiveKeyframePatch } from '../../src/app/bridges/decor-edit/decor-patches'
import type { EditorScene } from '../../src/app/commands/types'

/**
 * Pose KFs at 0, 1 000 and 2 000 ms; a decoration KF at 500 ms; a second decoration KF at
 * 1 000 ms, after the pose KF of the same instant in the document order.
 */
function cascadeScene(): EditorScene {
  return {
    id: 'decor-cascade',
    meta: { title: 'Cascade', durationMs: 3_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    decors: {
      initial: { id: 'initial', style: { color: 'red', 'border-width': '1cqw' }, offset: { translate: { x: 10, y: 10 }, width: 10, height: 10 } },
      tint: { id: 'tint', style: { color: 'green' } },
      move: { id: 'move', style: { 'border-width': '3cqw' }, offset: { translate: { x: 50, y: 20 } } },
      sameTime: { id: 'sameTime', style: { color: 'blue' } },
      last: { id: 'last', offset: { translate: { x: 80, y: 40 } } },
    },
    contents: {},
    items: [{
      id: 'item',
      type: 'bloc',
      parentId: null,
      order: 'a',
      visible: true,
      contentId: null,
      initialDecorId: 'initial',
      keyframes: [
        { id: 'kf-0', timeMs: 0, decorId: 'initial', channel: 'pose' },
        { id: 'kf-tint', timeMs: 500, decorId: 'tint', channel: 'decor' },
        { id: 'kf-move', timeMs: 1_000, decorId: 'move', channel: 'pose' },
        { id: 'kf-same-time', timeMs: 1_000, decorId: 'sameTime', channel: 'decor' },
        { id: 'kf-last', timeMs: 2_000, decorId: 'last', channel: 'pose' },
      ],
    }],
    zones: {},
    markerTracks: {},
  }
}

describe('the palette shows, at each keyframe, what the Builder compiles there', () => {
  // A keyframe shows what it defines; for any other property, the value running at its time on that
  // property's own segment (the out(2) default easing gives 0.75 at mid-segment).
  it.each([
    { keyframeId: 'kf-0', color: 'red', border: '1cqw', translate: { x: 10, y: 10 } },
    { keyframeId: 'kf-tint', color: 'green', border: '2.5cqw', translate: { x: 40, y: 17.5 } },
    { keyframeId: 'kf-move', color: 'green', border: '3cqw', translate: { x: 50, y: 20 } },
    { keyframeId: 'kf-same-time', color: 'blue', border: '3cqw', translate: { x: 50, y: 20 } },
    { keyframeId: 'kf-last', color: 'blue', border: '3cqw', translate: { x: 80, y: 40 } },
  ])('agrees at $keyframeId', ({ keyframeId, color, border, translate }) => {
    const scene = cascadeScene()
    const palette = resolveEffectiveKeyframePatch(scene, scene.items[0]!, keyframeId, undefined)
    expect(parseColor(palette.style!.color!)).toEqual(parseColor(color))
    expect(palette.style!['border-width']).toBe(border)
    expect(palette.offset?.translate?.x).toBeCloseTo(translate.x, 6)
    expect(palette.offset?.translate?.y).toBeCloseTo(translate.y, 6)
  })

  it('lets a decoration KF see the pose KF of the same instant that precedes it', () => {
    const scene = cascadeScene()
    const palette = resolveEffectiveKeyframePatch(scene, scene.items[0]!, 'kf-same-time', undefined)
    expect(palette.style).toMatchObject({ color: 'blue', 'border-width': '3cqw' })
    expect(palette.offset?.translate).toEqual({ x: 50, y: 20 })
  })
})

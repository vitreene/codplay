import { describe, expect, it } from 'vitest'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { resolveTransitionControlsState } from '../../src/motion-editor/item-transitions/transition-controls-state'
import type { MotionOverlayGhost } from '../../src/motion-editor/overlay'

/** A ghost whose path anchor is where the keyframe sits on the scene. */
function ghost(keyframeId: string, x: number, y: number): MotionOverlayGhost {
  return { id: `ghost-${keyframeId}`, keyframeId, chainDistance: 0, geometry: { pathAnchor: { x, y } } as MotionOverlayGhost['geometry'] }
}

function item(keyframes: Item['keyframes']): Item {
  return { id: 'item', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'd', keyframes }
}

const scene = (it: Item): EditorScene => ({
  id: 's', meta: { title: 't', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
  items: [it], contents: {}, decors: { d: { id: 'd' } }, zones: {}, markerTracks: {},
})

describe('transition controls state', () => {
  const frame = { x: 40, y: 50 }
  const around = { pathAnchor: frame } as Parameters<typeof resolveTransitionControlsState>[0]['selectionGeometry']

  it('reads the entry on the intro keyframe and the exit on the outro keyframe, at their anchors', () => {
    const it = item([
      { id: 'in', timeMs: 0, decorId: 'd', channel: 'pose', transitionIn: { kind: 'named', name: 'fade', durationMs: 300 } },
      { id: 'out', timeMs: 4000, decorId: 'd', channel: 'pose', transitionOut: { kind: 'named', name: 'zoom', durationMs: 300 } },
    ])
    expect(resolveTransitionControlsState({
      scene: scene(it), item: it, ghosts: [ghost('in', 10, 20), ghost('out', 70, 80)], selectionGeometry: around,
    })).toEqual({ intro: { anchor: { x: 10, y: 20 }, value: 'fade' }, outro: { anchor: { x: 70, y: 80 }, value: 'zoom' } })
  })

  it('shows the capsule default when the keyframe has no named transition, an easing not being one', () => {
    const it = item([
      { id: 'in', timeMs: 0, decorId: 'd', channel: 'pose' },
      { id: 'out', timeMs: 4000, decorId: 'd', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 4000, easing: 'linear' } },
    ])
    const state = resolveTransitionControlsState({ scene: scene(it), item: it, ghosts: [ghost('in', 1, 1), ghost('out', 2, 2)], selectionGeometry: around })
    expect([state?.intro?.value, state?.outro?.value]).toEqual([null, null])
  })

  it('falls back on the frame of the item when no trajectory is drawn for the keyframe', () => {
    const it = item([
      { id: 'in', timeMs: 0, decorId: 'd', channel: 'pose' },
      { id: 'out', timeMs: 4000, decorId: 'd', channel: 'pose' },
    ])
    const state = resolveTransitionControlsState({ scene: scene(it), item: it, ghosts: [], selectionGeometry: around })
    expect(state).toEqual({ intro: { anchor: frame, value: null }, outro: { anchor: frame, value: null } })
  })

  it('offers no control for a bound the item does not have, and none without any anchor', () => {
    const single = item([{ id: 'in', timeMs: 0, decorId: 'd', channel: 'pose' }])
    expect(resolveTransitionControlsState({ scene: scene(single), item: single, ghosts: [ghost('in', 3, 4)], selectionGeometry: around }))
      .toEqual({ intro: { anchor: { x: 3, y: 4 }, value: null }, outro: null })
    const none = item([])
    expect(resolveTransitionControlsState({ scene: scene(none), item: none, ghosts: [], selectionGeometry: around })).toEqual({ intro: null, outro: null })
    const two = item([{ id: 'in', timeMs: 0, decorId: 'd', channel: 'pose' }, { id: 'out', timeMs: 1000, decorId: 'd', channel: 'pose' }])
    expect(resolveTransitionControlsState({ scene: scene(two), item: two, ghosts: [], selectionGeometry: null })).toBeNull()
  })
})

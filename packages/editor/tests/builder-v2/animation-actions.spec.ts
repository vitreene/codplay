/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler } from 'codplay'
import type { EditorScene, KeyframeAnimation } from '../../src/app/commands/types'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'
import { ITEM_ANIMATIONS } from '../../src/app/config/item-animations'

const MANUAL: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }

/** What the catalogue's pulse reaches on a cycle: the scale it adds to the pose, the opacity it tweens. */
const PULSE = { scale: ITEM_ANIMATIONS.pulse!.style.scale!.to, opacity: ITEM_ANIMATIONS.pulse!.style.opacity!.to }

/**
 * One item moving from (10, 10) to (50, 10) over 0 → 2000 ms, then still up to 3000 ms; `first` and
 * `middle` carry the animations given.
 */
function animatedScene(first?: KeyframeAnimation, middle?: KeyframeAnimation): EditorScene {
  return {
    id: 'animated',
    meta: { title: 'Animated', durationMs: 4000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{
      id: 'item', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'first',
      keyframes: [
        { id: 'a', timeMs: 0, decorId: 'first', channel: 'pose' },
        { id: 'b', timeMs: 2000, decorId: 'middle', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 2000, easing: 'linear' } },
        { id: 'c', timeMs: 3000, decorId: 'last', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 1000, easing: 'linear' } },
      ],
    }],
    contents: {},
    decors: {
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 10, height: 10 }, style: { opacity: '1' }, ...(first === undefined ? {} : { animation: first }) },
      middle: { id: 'middle', offset: { translate: { x: 50, y: 10 } }, ...(middle === undefined ? {} : { animation: middle }) },
      last: { id: 'last', offset: { translate: { x: 50, y: 10 } } },
    },
    zones: {},
    markerTracks: {},
  }
}

/** The actions the Builder writes for the item, and its diagnostics. */
function built(scene: EditorScene) {
  const result = buildSceneDocV2(scene)
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  const perso = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((candidate) => candidate.id === 'item')!
  return {
    actions: perso.actions as Record<string, { composition?: string; style?: Record<string, Record<string, unknown>> }>,
    eventimes: result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.eventimes,
    diagnostics: result.diagnostics,
    result,
  }
}

describe('pre-designed animations of a keyframe, up to the next pose keyframe', () => {
  let owner: CodPlay | undefined
  afterEach(() => { owner?.destroy(); owner = undefined; document.body.replaceChildren() })

  it('stretches the cycles over the interval, a transform added to the pose as a layer and the opacity tweened', () => {
    const { actions, eventimes, result } = built(animatedScene({ name: 'pulse', repetitions: 4 }))
    // 4 cycles over 0 → 2000 ms, there and back: 8 passes of 250 ms.
    const pass = { duration: 250, ease: 'inOut(2)', loop: 7, alternate: true }
    expect(actions['item-anim-a']).toEqual({ composition: 'add', style: { scale: { to: PULSE.scale, ...pass } } })
    expect(actions['item-anim-a-style']).toEqual({ style: { opacity: { to: PULSE.opacity, ...pass } } })
    expect(eventimes).toContainEqual({ name: 'item-anim-a', startAt: result.preRollMs })
    expect(eventimes).toContainEqual({ name: 'item-anim-a-style', startAt: result.preRollMs })
  })

  it('tweens another property from its value, a cycle of the given length, as many times as the interval holds', () => {
    const { actions, diagnostics } = built(animatedScene(undefined, { name: 'blink', repetitions: 3, cycleMs: 400 }))
    // 1000 ms up to `c` holds two cycles of 400 ms: the third is not played.
    expect(actions['item-anim-b-style']).toEqual({ style: { opacity: { to: ITEM_ANIMATIONS.blink!.style.opacity!.to, duration: 200, ease: 'inOut(2)', loop: 3, alternate: true } } })
    expect(actions['item-anim-b-style']).not.toHaveProperty('composition')
    expect(diagnostics.map(({ code }) => code)).toContain('EDITOR_V2_ANIMATION_TRUNCATED')
  })

  it('reports an animation the catalogue does not know', () => {
    const { actions, diagnostics } = built(animatedScene({ name: 'unknown', repetitions: 1 }))
    expect(Object.keys(actions).some((name) => name.includes('-anim-'))).toBe(false)
    expect(diagnostics.map(({ code }) => code)).toContain('EDITOR_V2_ANIMATION_UNKNOWN')
  })

  it('plays over the pose in CodPlay, at Seek and during Play, leaving the state and the trajectory as they are', async () => {
    const { result } = built(animatedScene({ name: 'pulse', repetitions: 4 }))
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: 'animated', ...compiled, root })
    const node = () => root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')!
    const shown = () => {
      const matrix = node().style.transform.match(/matrix\(([^)]+)\)/)?.[1]?.split(',').map(Number)
      return matrix === undefined ? 1 : Math.hypot(matrix[0]!, matrix[1]!)
    }
    const state = () => instance.snapshot.get()!.states.find((entry) => entry.target.persoId === 'item')!.state.style as Record<string, { value?: number } | number>
    const seeked = new Map<number, number>()
    // Halfway up (125 ms), at the top (250 ms), back (500 ms), and after the interval (2500 ms): the
    // scale is added to the pose, the opacity is the item's own, running between its value and the
    // animation's.
    const up = PULSE.scale
    for (const [t, scale, opacity] of [[125, (1 + up) / 2, (1 + PULSE.opacity) / 2], [250, up, PULSE.opacity], [500, 1, 1], [2500, 1, 1]] as const) {
      await instance.telco.seek(t + result.preRollMs)
      expect(shown(), `scale shown at ${t}`).toBeCloseTo(scale, 6)
      expect(Number(state().opacity), `opacity at ${t}`).toBeCloseTo(opacity, 6)
      expect(state().scaleX, `scale in the state at ${t}`).toBeUndefined()
      seeked.set(t, shown())
    }
    // The trajectory runs under the layer: halfway, the item is halfway.
    await instance.telco.seek(1000 + result.preRollMs)
    expect((state().x as { value: number }).value).toBeCloseTo(30, 6)
    await instance.telco.seek(result.preRollMs)
    owner.engine.advance(0)
    await instance.telco.play()
    owner.engine.advance(0)
    const start = instance.telco.getProgress().timelineMs
    for (const [t] of seeked) {
      owner.engine.advance(t + result.preRollMs - start)
      expect(shown(), `Play at ${t}`).toBeCloseTo(seeked.get(t)!, 9)
    }
  })
})

/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler } from 'codplay'
import type { EditorScene } from '../../src/app/commands/types'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { resolveDecorationStyleAtTime, resolvePoseStyleAtTime } from '../../src/builder-v2/decor-resolution'
import { runCommand, CommandError } from '../../src/app/commands/facade'
import { SegmentOperations } from '../../src/segment-model/segment-operations'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

const MANUAL: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }

/**
 * One item over 4000 ms, linear: its scale 1 → 1.4 in five passes back and forth (`loop` 4), its
 * opacity 0 → 1 twice (`loop` 1), while it moves along a curve.
 */
function loopScene(loop: Record<string, { loop: number; alternate?: boolean }> = { scale: { loop: 4, alternate: true }, opacity: { loop: 1 } }): EditorScene {
  return {
    id: 'loop',
    meta: { title: 'Loop', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{
      id: 'item', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'first',
      keyframes: [
        { id: 'a', timeMs: 0, decorId: 'first', channel: 'pose' },
        { id: 'b', timeMs: 4000, decorId: 'last', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 4000, easing: 'linear' } },
      ],
    }],
    contents: {},
    decors: {
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 10, height: 10, scale: { x: 1, y: 1 } }, style: { opacity: '0' } },
      last: { id: 'last', offset: { translate: { x: 50, y: 10 }, scale: { x: 1.4, y: 1.4 } }, style: { opacity: '1' }, path: 'M 0 0 A 0.5 0.5 0 0 1 1 0', loop },
    },
    zones: {},
    markerTracks: {},
  }
}

/** The style tweens the Builder writes for the item, by action. */
function actionStyles(scene: EditorScene) {
  const result = buildSceneDocV2(scene)
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  const actions = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!.actions as Record<string, { style?: Record<string, Record<string, unknown>>; move?: unknown }>
  return { actions, diagnostics: result.diagnostics }
}

describe('repetition of a segment property (loop, alternate)', () => {
  let owner: CodPlay | undefined
  afterEach(() => { owner?.destroy(); owner = undefined; document.body.replaceChildren() })

  it('writes the passes on the looped tweens, a pass lasting the segment ÷ passes; the path never loops', () => {
    const { actions, diagnostics } = actionStyles(loopScene())
    const pose = actions['item-kf-b']!
    expect(pose.style!.scaleX).toMatchObject({ from: 1, to: 1.4, duration: 800, loop: 4, alternate: true })
    expect(pose.style!.scaleY).toMatchObject({ from: 1, to: 1.4, duration: 800, loop: 4, alternate: true })
    // The trajectory runs once, in the same action, without move.
    expect(pose.style!.x).toMatchObject({ duration: 4000, path: 'M 0 0 A 0.5 0.5 0 0 1 1 0' })
    expect(pose.style!.x).not.toHaveProperty('loop')
    expect(pose).not.toHaveProperty('move')
    const decoration = actions['item-decor-kf-b']!
    expect(decoration.style!.opacity).toMatchObject({ duration: 2000, loop: 1 })
    expect(decoration.style!.opacity).not.toHaveProperty('alternate')
    expect(diagnostics.filter(({ code }) => code.startsWith('EDITOR_V2_LOOP'))).toEqual([])
  })

  it('shows at Seek and during Play the values the Editor resolves, pass boundaries and the target keyframe included', async () => {
    const scene = loopScene()
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: 'loop', ...compiled, root })
    const values = () => {
      const style = instance.snapshot.get()!.states.find((entry) => entry.target.persoId === 'item')!.state.style as Record<string, unknown>
      return { scale: Number(style.scaleX), opacity: Number(style.opacity) }
    }
    const item = scene.items[0]!
    // Scale 1 → 1.4 → 1 → 1.4 → 1 → 1.4 by passes of 800 ms; opacity 0 → 1 twice by passes of 2000 ms.
    const expected = [
      { t: 400, scale: 1.2, opacity: 0.2 },
      { t: 800, scale: 1.4, opacity: 0.4 },
      { t: 1200, scale: 1.2, opacity: 0.6 },
      { t: 1600, scale: 1, opacity: 0.8 },
      { t: 3000, scale: 1.1, opacity: 0.5 },
      { t: 4000, scale: 1.4, opacity: 1 },
    ]
    for (const { t, scale, opacity } of expected) {
      await instance.telco.seek(t + result.preRollMs)
      expect(values().scale, `scale at ${t}`).toBeCloseTo(scale, 6)
      expect(values().opacity, `opacity at ${t}`).toBeCloseTo(opacity, 6)
      // One calculation: the Editor resolves the same values (palette, frame, ghosts).
      if (t < 4000) {
        expect(Number(resolvePoseStyleAtTime(scene, item, t).scaleX)).toBeCloseTo(scale, 6)
        expect(Number(resolveDecorationStyleAtTime(scene, item, t).opacity)).toBeCloseTo(opacity, 6)
      }
    }
    const seeked = new Map<number, ReturnType<typeof values>>()
    for (const { t } of expected) {
      await instance.telco.seek(t + result.preRollMs)
      seeked.set(t, values())
    }
    await instance.telco.seek(result.preRollMs)
    owner.engine.advance(0)
    await instance.telco.play()
    owner.engine.advance(0)
    const start = instance.telco.getProgress().timelineMs
    for (const { t } of expected) {
      owner.engine.advance(t + result.preRollMs - start)
      expect(values(), `Play at ${t}`).toEqual(seeked.get(t))
    }
  })

  it('reports a loop it cannot realize, and lets the property run once', () => {
    // Back and forth over 4 passes would end at the source value; a loop on the width has no segment.
    const { actions, diagnostics } = actionStyles(loopScene({ scale: { loop: 3, alternate: true }, width: { loop: 2 } }))
    expect(actions['item-kf-b']!.style!.scaleX).not.toHaveProperty('loop')
    expect(actions['item-kf-b']!.style!.scaleX).toMatchObject({ duration: 4000 })
    expect(diagnostics.map(({ code, context }) => [code, context?.property, context?.reason])).toEqual(expect.arrayContaining([
      ['EDITOR_V2_LOOP_NOT_REALIZED', 'scale', 'alternate-even-passes'],
      ['EDITOR_V2_LOOP_WITHOUT_SEGMENT', 'width', undefined],
    ]))
  })

  it('refuses a keyframe defining a looped property inside its segment, and lets a waypoint cut it (L-9)', () => {
    const scene = loopScene()
    const cut = (edits: Parameters<typeof SegmentOperations.cut>[1]['edits']) => SegmentOperations.cut(scene, {
      itemId: 'item',
      keyframe: { kind: 'new', keyframeId: 'm', decorId: 'middle', timeMs: 2000 },
      captured: { pose: { translate: { x: 30, y: 0 } } },
      ...(edits === undefined ? {} : { edits }),
    })
    expect(cut({ offset: { scale: { x: 1.2, y: 1.2 } } })).toEqual({ ok: false, reason: 'defined-inside-loop', property: 'scale' })
    expect(cut({ style: { opacity: '0.5' } })).toEqual({ ok: false, reason: 'defined-inside-loop', property: 'opacity' })
    // A waypoint defines the position only: the loops keep running, carried by the target.
    const waypoint = cut(undefined)
    expect(waypoint.ok).toBe(true)
    if (!waypoint.ok) return
    expect(waypoint.scene.decors.middle).not.toHaveProperty('loop')
    expect(waypoint.scene.decors.last!.loop).toEqual(scene.decors.last!.loop)
    // Through the command facade, the refusal fails the command and leaves the document as it was.
    expect(() => runCommand(scene, { name: 'insertKeyframe', args: {
      itemId: 'item',
      keyframe: { kind: 'new', keyframeId: 'm', decorId: 'middle', timeMs: 2000 },
      captured: { pose: {} },
      edits: { offset: { scale: { x: 1.2, y: 1.2 } } },
    } })).toThrow(CommandError)
  })

  it('keeps the target loop when its source keyframe is removed: the passes stretch over the new interval', () => {
    const scene = loopScene()
    scene.items[0]!.keyframes.unshift({ id: 'start', timeMs: 0, decorId: 'first', channel: 'pose' })
    scene.items[0]!.keyframes[1] = { id: 'a', timeMs: 1000, decorId: 'first', channel: 'pose' }
    const merged = SegmentOperations.merge(scene, { itemId: 'item', keyframeId: 'a' })
    expect(merged.ok).toBe(true)
    if (!merged.ok) return
    // 5 passes over 4000 ms from `start` (the target's transition): passes of 800 ms, the parity kept.
    expect(actionStyles(merged.scene).actions['item-kf-b']!.style!.scaleX).toMatchObject({ loop: 4, alternate: true })
  })
})

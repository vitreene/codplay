/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { CodPlay } from 'codplay'
import { buildSceneDocV2 } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { readLogicalLength, snapshotItemStyle } from '../../src/app/bridges/presentation-reading'
import type { EditorScene } from '../../src/app/commands/types'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'
import { stopIndexOfEasing } from '../../src/motion-editor/easing-cursor/easing-cursor'
import { resolveMotionOverlaySegments } from '../../src/app/bridges/decor-edit/motion-projection'
import { ZERO_CONTENT_BOX_INSETS_PX } from '../../src/motion-editor/content-box'

/** One text moving in a straight line from x = 10 to x = 90 between 1 s and 5 s, then holding. */
function movingScene(): EditorScene {
  return {
    id: 'segment-easing',
    meta: { title: 'Easing', durationMs: 6000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
    items: [{
      id: 'mover', type: 'text', parentId: null, order: 'a', visible: true, contentId: 'content', initialDecorId: 'a',
      keyframes: [
        { id: 'kf-a', timeMs: 1000, decorId: 'a', channel: 'pose' },
        { id: 'kf-b', timeMs: 5000, decorId: 'b', channel: 'pose' },
      ],
    }],
    contents: { content: { id: 'content', type: 'text', text: 'Mover' } },
    decors: {
      root: { id: 'root' },
      a: { id: 'a', offset: { translate: { x: 10, y: 20 }, width: 10, height: 10 } },
      b: { id: 'b', offset: { translate: { x: 90, y: 20 }, width: 10, height: 10 } },
    },
    zones: {},
    markerTracks: {},
  }
}

describe('easing of a segment, set by the cursor', () => {
  let owner: CodPlay | undefined
  afterEach(() => { owner?.destroy(); owner = undefined; document.body.replaceChildren() })

  function editor() {
    const controller = createActor(controllerMachine).start()
    const actions = new EditorActionsFacade(controller)
    actions.loadScene(movingScene())
    return { controller, actions, scene: () => controller.getSnapshot().context.scene! }
  }
  const target = (scene: EditorScene) => scene.items[0]!.keyframes.find((keyframe) => keyframe.id === 'kf-b')!

  it('writes the string as it is on the keyframe the segment ends at, for the length of the segment', () => {
    const { actions, scene } = editor()
    actions.setSegmentEasing('mover', 'kf-b', 'in(3)')
    expect(target(scene()).transitionIn).toEqual({ kind: 'interpolated', durationMs: 4000, easing: 'in(3)' })
    expect(scene().items[0]!.keyframes.find((keyframe) => keyframe.id === 'kf-a')!.transitionIn).toBeUndefined()
  })

  it('changes only the curve of a transition that already has its own duration and direction', () => {
    const { actions, scene, controller } = editor()
    actions.runCommand({ name: 'setKeyframeTransitionIn', args: { itemId: 'mover', keyframeId: 'kf-b', transition: { kind: 'interpolated', durationMs: 1500, easing: 'linear', direction: 'before' } } })
    actions.setSegmentEasing('mover', 'kf-b', 'out(2)')
    expect(target(scene()).transitionIn).toEqual({ kind: 'interpolated', durationMs: 1500, easing: 'out(2)', direction: 'before' })
    expect(controller.getSnapshot().context.scene!.items).toHaveLength(1)
  })

  it('is one Undo step, and is ignored for a keyframe that ends no segment', () => {
    const { actions, scene } = editor()
    const before = scene()
    actions.setSegmentEasing('mover', 'kf-b', 'in(2)')
    actions.undo()
    expect(scene()).toEqual(before)
    actions.setSegmentEasing('mover', 'kf-a', 'in(2)')
    actions.setSegmentEasing('missing', 'kf-b', 'in(2)')
    expect(scene()).toBe(before)
  })

  it('shows on the segment the string the cursor stands on, and no position for the default curve', () => {
    const { actions, scene } = editor()
    const segmentOf = () => resolveMotionOverlaySegments(scene(), scene().items[0]!, 'kf-b', 800, null, 5000, {
      authorTimeMs: 5000, frameTarget: null, displayFrame: null, authorFrame: null, frameInsets: ZERO_CONTENT_BOX_INSETS_PX,
      parent: null, commitCandidate: null, frameOwnsEndpoint: false, gestureActive: false, endpointInsets: () => ZERO_CONTENT_BOX_INSETS_PX,
    }).segments[0]!
    expect(segmentOf().easing).toBeUndefined()
    actions.setSegmentEasing('mover', 'kf-b', 'out(4)')
    expect(segmentOf().easing).toBe('out(4)')
    expect(stopIndexOfEasing(segmentOf().easing)).toBe(7)
  })

  it('is given to CodPlay without any calculation, and the item really moves as the rule says', async () => {
    const { actions, scene } = editor()
    const xAt = async (easing: string | null, authorMs: number) => {
      if (easing !== null) actions.setSegmentEasing('mover', 'kf-b', easing)
      const result = buildSceneDocV2(scene())
      if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
      expect(JSON.stringify(result.sceneDoc)).toContain(easing === null ? '"ease":"inOut"' : `"ease":"${easing}"`)
      owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: { request: () => 1, cancel: () => undefined }, pauseOnDocumentHidden: false })
      const compiled = owner.build({ scene: result.sceneDoc })
      if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
      const root = document.createElement('div')
      document.body.append(root)
      const instance = owner.instances.create({ instanceId: 'easing', ...compiled, root })
      await instance.telco.seek(authorMs + result.preRollMs)
      const x = readLogicalLength(snapshotItemStyle(instance.snapshot.get(), 'mover').x)!
      owner.destroy()
      owner = undefined
      return x
    }
    // A quarter of the way through the segment: 10 + 80 × (quarter eased).
    const quarter = 2000
    expect(await xAt('in(1)', quarter)).toBeCloseTo(30, 1)
    expect(await xAt('in(4)', quarter)).toBeCloseTo(10 + 80 * 0.25 ** 4, 1)
    expect(await xAt('out(4)', quarter)).toBeCloseTo(10 + 80 * (1 - 0.75 ** 4), 1)
    expect(await xAt('in(4)', 5000)).toBeCloseTo(90, 1)
  })
})

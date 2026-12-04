/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { EditorScene } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

const MANUAL_SCHEDULER: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }

/** A block at the root between 1 s and 3 s; the root's default entry and exit are 300 ms fades. */
function sceneWithOpacity(opacities: { intro?: string; last?: string }, rootKind: 'card' | 'rangee' = 'card'): EditorScene {
  const style = (opacity: string | undefined) => (opacity === undefined ? {} : { style: { opacity } })
  return {
    id: 'opacity',
    meta: { title: 'Opacity', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    rootCapsule: { kind: rootKind, distribution: { mode: rootKind === 'card' ? 'stagger' : 'sequential', staggerInMs: 0, staggerOutMs: 0 } },
    decors: {
      root: { id: 'root' },
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 30, height: 20 }, ...style(opacities.intro) },
      last: { id: 'last', ...style(opacities.last) },
    },
    contents: {},
    zones: {},
    markerTracks: {},
    items: [{
      id: 'block', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'first',
      keyframes: [{ id: 'in', timeMs: 1000, decorId: 'first', channel: 'pose' }, { id: 'out', timeMs: 3000, decorId: 'last', channel: 'pose' }],
    }],
  }
}

describe('authored opacity of an item', () => {
  let owner: CodPlay | undefined

  afterEach(() => {
    owner?.destroy()
    owner = undefined
    document.body.replaceChildren()
  })

  /** Builds the scene and mounts it; `opacityAt` seeks an author time and reads the item's opacity. */
  async function mount(scene: EditorScene) {
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL_SCHEDULER, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
    const visual = () => root.querySelector<HTMLElement>('[data-item-id="story-main:block"]')!
    return {
      result,
      async opacityAt(authorMs: number): Promise<number> {
        await instance.telco.seek(authorMs + result.preRollMs)
        return Number(visual().style.opacity)
      },
    }
  }

  /** The tween the entry of the item runs on its opacity. */
  function introTween(result: Awaited<ReturnType<typeof mount>>['result']) {
    const block = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'block')!
    const action = Object.entries(block.actions as Record<string, { style?: { opacity?: unknown } }>).find(([name]) => name.includes('_intro_'))!
    return action[1].style?.opacity
  }

  it('is where the entry fade ends: the fade goes from 0 to the opacity of the intro, not to 1', async () => {
    const { result, opacityAt } = await mount(sceneWithOpacity({ intro: '0.5', last: '0.8' }))
    expect(introTween(result)).toMatchObject({ from: 0, to: 0.5 })
    expect(await opacityAt(700)).toBe(0)
    const midFade = await opacityAt(850)
    expect(midFade).toBeGreaterThan(0)
    expect(midFade).toBeLessThan(0.5)
    expect(await opacityAt(1000)).toBeCloseTo(0.5, 5)
  })

  it('then goes on from the opacity of each keyframe, and the exit fade leaves from the last one', async () => {
    const { opacityAt } = await mount(sceneWithOpacity({ intro: '0.5', last: '0.8' }))
    const between = await opacityAt(2000)
    expect(between).toBeGreaterThan(0.5)
    expect(between).toBeLessThan(0.8)
    expect(await opacityAt(3000)).toBeCloseTo(0.8, 5)
    const midExit = await opacityAt(3150)
    expect(midExit).toBeGreaterThan(0)
    expect(midExit).toBeLessThan(0.8)
    expect(await opacityAt(3300)).toBe(0)
  })

  it('keeps the default fade to 1 when the author set no opacity', async () => {
    const { result, opacityAt } = await mount(sceneWithOpacity({}))
    expect(introTween(result)).toMatchObject({ from: 0, to: 1 })
    expect(await opacityAt(1000)).toBe(1)
  })

  it('also ends the entry fade of a row on the authored opacity, and keeps it without an exit', async () => {
    const { result, opacityAt } = await mount(sceneWithOpacity({ intro: '0.5', last: '0.5' }, 'rangee'))
    expect(introTween(result)).toMatchObject({ from: 0, to: 0.5 })
    expect(await opacityAt(1000)).toBeCloseTo(0.5, 5)
    expect(await opacityAt(2000)).toBeCloseTo(0.5, 5)
  })
})

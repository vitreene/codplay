/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import type { EditorScene } from '../../src/app/commands/types'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'
import { resolveTemporaryPatch } from '../../src/app/bridges/decor-edit/decor-patches'

/** Owns a vertical then horizontal route with independent authored scale endpoints. */
function referenceScene(): EditorScene {
  return {
    id: 'tangent-reference',
    meta: { title: 'Reference', durationMs: 2000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{
      id: 'item', type: 'text', parentId: null, order: 'a', visible: true,
      contentId: 'text', initialDecorId: 'first', rotationMode: 'tangent',
      keyframes: [
        { id: 'a', timeMs: 0, decorId: 'first', channel: 'pose' },
        { id: 'b', timeMs: 800, decorId: 'middle', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 800, easing: 'linear' } },
        { id: 'c', timeMs: 1600, decorId: 'last', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 800, easing: 'linear' } },
      ],
    }],
    contents: { text: { id: 'text', type: 'text', text: 'Reference' } },
    decors: {
      first: { id: 'first', offset: { translate: { x: 11, y: 7 }, width: 12, height: 8, rotate: 19, scale: { x: 1.2, y: 0.8 } } },
      middle: { id: 'middle', offset: { translate: { x: 11, y: 31 } } },
      last: { id: 'last', offset: { translate: { x: 50, y: 31 }, scale: { x: 2, y: 0.5 } } },
    },
    zones: {}, markerTracks: {},
  }
}

describe('Editor tangent capture reference', () => {
  let owner: CodPlay | undefined
  afterEach(() => { owner?.destroy(); document.body.replaceChildren() })

  it('keeps the authored angle in the initial state and lets the path tween orient, without any technical property', () => {
    const scene = referenceScene()
    const before = structuredClone(scene)
    const result = buildSceneDocV2(scene, new Map(), { rootWidthPx: 800, pixelRatio: 1 })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const item = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find(perso => perso.id === 'item')!
    expect(item.initial.style).toMatchObject({ rotate: 19 })
    expect(JSON.stringify(item)).not.toContain('--editor-item-motion')
    expect(item.actions['item-kf-b']).toHaveProperty('style.x.orientToPath', true)
    expect(item.actions['item-kf-b']).toHaveProperty('style.x.rotateOffset', { from: 19, to: 19 })
    expect(item.actions['item-kf-c']).not.toHaveProperty('style.rotate')
    expect(item.actions['item-kf-c']).toHaveProperty('style.x.rotateOffset', { from: 109, to: 19 })
    // `b` does not define the scale: it runs from `a` to `c`, with the transition of `c` (800 ms after `a`).
    expect(item.actions['item-kf-c']).not.toHaveProperty('style.scaleX')
    expect(item.actions['item-kf-c-from-a']).toHaveProperty('style.scaleX', { from: 1.2, to: 2, duration: 800, ease: 'linear' })
    expect(scene).toEqual(before)

    scene.items[0]!.rotationMode = 'manual'
    const manual = buildSceneDocV2(scene, new Map(), { rootWidthPx: 800, pixelRatio: 1 })
    expect(JSON.stringify(manual)).not.toContain('--editor-item-motion')
  })

  it('carries the incoming heading through a sharp authored corner with path tween offsets', async () => {
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const scene = referenceScene()
    scene.decors.first!.offset = { translate: { x: 40, y: 20 }, width: 12, height: 8, rotate: 19 }
    scene.decors.middle!.offset = { translate: { x: 51, y: 48 }, width: 12, height: 8 }
    scene.decors.middle!.path = 'M 0 0 L 1 0'
    scene.decors.last!.offset = { translate: { x: 29.5, y: 26.9 }, width: 12, height: 8 }
    scene.decors.last!.path = 'M 0 0 L 1 0'
    const authoredScene = structuredClone(scene)
    const result = buildSceneDocV2(scene, new Map(), { rootWidthPx: 800, pixelRatio: 1 })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const item = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find(perso => perso.id === 'item')!
    expect(item.actions['item-kf-b']).toHaveProperty('style.x.path', 'M 0 0 L 1 0')
    const incomingAngle = Math.atan2(48 - 20, 51 - 40) * 180 / Math.PI
    const outgoingAngle = Math.atan2(26.9 - 48, 29.5 - 51) * 180 / Math.PI
    const shortestCorrection = ((incomingAngle - outgoingAngle + 180) % 360 + 360) % 360 - 180
    expect(Math.abs(shortestCorrection)).toBeGreaterThan(150)
    expect(Math.abs(shortestCorrection)).toBeLessThan(180)
    const joinOffset = (item.actions['item-kf-c'] as { style: { x: { rotateOffset: { from: number; to: number } } } }).style.x.rotateOffset
    expect(joinOffset.from).toBeCloseTo(19 + shortestCorrection, 8)
    expect(joinOffset.to).toBe(19)
    const incomingAtJoin = ((incomingAngle + 19 + 180) % 360 + 360) % 360 - 180
    const outgoingAtJoin = ((outgoingAngle + joinOffset.from + 180) % 360 + 360) % 360 - 180
    expect(outgoingAtJoin).toBeCloseTo(incomingAtJoin, 8)
    expect(item.actions['item-kf-c']).toHaveProperty('style.x.path', 'M 0 0 L 1 0')
    expect(scene).toEqual(authoredScene)

    const compiled = owner.build({ scene: result.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const root = document.createElement('div')
    root.style.width = '800px'
    Object.defineProperty(root, 'getBoundingClientRect', {
      value: () => ({ width: 800, height: 450, left: 0, top: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: 'tangent-corner-continuity', ...compiled, root })
    const rotateOf = () => instance.snapshot.get()!.states.find(entry => entry.target.persoId === 'item')!.state.style!.rotate as number
    const normalize = (angle: number) => ((angle + 180) % 360 + 360) % 360 - 180
    // The oriented rotation, in the state, is continuous through the corner.
    await instance.telco.seek(799 + result.preRollMs)
    const incoming = rotateOf()
    await instance.telco.seek(800 + result.preRollMs)
    expect(normalize(rotateOf())).toBeCloseTo(normalize(incoming), 0)
    expect(normalize(rotateOf())).toBeCloseTo(incomingAtJoin, 6)
    // At the end of the segment the offset is back to the initial 19°.
    await instance.telco.seek(1600 + result.preRollMs)
    expect(normalize(rotateOf())).toBeCloseTo(normalize(outgoingAngle + 19), 6)
    expect(instance.presentation.get()?.items.find(entry => entry.itemId === 'story-main:item')).toBeUndefined()
  })

  it('keeps the oriented rotation in the state, without technical property, and the preview out of it', async () => {
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const result = buildSceneDocV2(referenceScene(), new Map(), { rootWidthPx: 800, pixelRatio: 1 })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const compiled = owner.build({ scene: result.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const root = document.createElement('div')
    root.style.width = '800px'
    Object.defineProperty(root, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, left: 0, top: 0, right: 800, bottom: 450 }) })
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: 'reference', ...compiled, root })
    await instance.telco.seek(1200 + result.preRollMs)
    const snapshot = instance.snapshot.get()!
    const style = snapshot.states.find(entry => entry.target.persoId === 'item')!.state.style
    // The scale of `a` → `c` follows the transition of `c`: 800 ms after `a`, so it has ended at 1200 ms.
    // Halfway through `b` → `c`, horizontal: heading 0° plus the offset running from 109° to 19°.
    expect(style).toMatchObject({ scaleX: 2, scaleY: 0.5 })
    expect(style!.rotate).toBeCloseTo(64, 6)
    expect(JSON.stringify(resolveTemporaryPatch(snapshot, 'item'))).not.toContain('--editor-item-motion')
    const node = root.querySelector('[data-item-id="story-main:item"]')!
    expect(node.getAttribute('style')).not.toContain('--editor-item-motion')

    const preview = instance.snapshot.set([{ target: { storyId: EDITOR_V2_STORY_ID, persoId: 'item' }, timeMs: 1200 + result.preRollMs,
      state: { style: { rotate: 37 } } }])
    expect(preview?.ok).toBe(true)
    // `snapshot.get()` reads the base logical state: the active preview is never part of it.
    expect(instance.snapshot.get()!.states.find(entry => entry.target.persoId === 'item')!.state.style!.rotate).toBeCloseTo(64, 6)
    instance.snapshot.clear()
    expect(instance.snapshot.get()!.states.find(entry => entry.target.persoId === 'item')!.state.style!.rotate).toBeCloseTo(64, 6)
  })
})

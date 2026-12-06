/** @vitest-environment jsdom */

import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

import { afterEach, describe, expect, it } from 'vitest'
import { prepareSvgPath, resolvePath, resolvePathFrame } from 'ace'
import { CodPlay } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { EditorScene } from '../../src/app/commands/types'

/** Builds a minimal same-parent segment with a path carried by the target decor. */
function pathScene(): EditorScene {
  return {
    id: 'editor-v2-motion-path',
    meta: {
      title: 'Motion path',
      durationMs: 2_000,
      durationSource: 'arbitrary',
      timeUnit: 'ms',
      capsuleOrder: 'forward',
    },
    rootDecorId: 'root',
    decors: {
      root: { id: 'root' },
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 10, height: 10 } },
      target: {
        id: 'target',
        offset: { translate: { x: 70, y: 40 }, width: 10, height: 10 },
        path: 'M 0 0 A 0.7 0.7 0 0 1 1 0',
      },
    },
    contents: { content: { id: 'content', type: 'text', text: 'motion' } },
    items: [{
      id: 'item',
      type: 'text',
      parentId: null,
      order: 'a',
      visible: true,
      contentId: 'content',
      initialDecorId: 'first',
      keyframes: [
        { id: 'first-kf', timeMs: 0, decorId: 'first' },
        // The assertions below read a linear segment: this fixture owns its easing.
        { id: 'target-kf', timeMs: 1_000, decorId: 'target', transitionIn: { kind: 'interpolated', durationMs: 1_000, easing: 'linear' } },
      ],
    }],
    zones: {},
    markerTracks: {},
  }
}

describe('editor V2 motion path adapter', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  it('maps an optional target-decor path to an x/y tween along the path, without move nor change of parent', () => {
    const result = buildSceneDocV2(pathScene())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const perso = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((candidate) => candidate.id === 'item')!
    const action = perso.actions['item-kf-target-kf'] as Record<string, unknown>
    // D4: a trajectory that keeps its placement is a tween of x and y along the path.
    expect(action).not.toHaveProperty('move')
    const timing = { duration: 1_000, ease: 'linear', path: 'M 0 0 A 0.7 0.7 0 0 1 1 0' }
    expect(action.style).toMatchObject({
      x: { from: expect.any(Number), to: expect.any(Number), ...timing },
      y: { from: expect.any(Number), to: expect.any(Number), ...timing },
    })
    expect(action.style).not.toHaveProperty('x.orientToPath')
    expect(perso.type).toBe('tag')
    expect(perso.initial?.move).toEqual({ target: `${EDITOR_V2_STORY_ID}__root` })
    expect(result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos).toHaveLength(2)
  })

  it('keeps a border decor keyframe from overriding an overlapping pose path', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const scene = pathScene()
    scene.decors.first!.style = { 'border-width': '0cqw', 'border-style': 'solid' }
    scene.decors.border = { id: 'border', style: { 'border-width': '6cqw', 'border-style': 'solid' } }
    scene.items[0]!.rotationMode = 'tangent'
    scene.decors.middle = {
      id: 'middle',
      offset: { translate: { x: 45, y: 30 }, width: 10, height: 10, rotate: 20 },
      path: 'M 0 0 A 0.7 0.7 0 0 1 1 0',
      orientToPath: true,
    }
    scene.decors.target!.offset = { translate: { x: 70, y: 40 }, width: 10, height: 10, rotate: 30 }
    scene.items[0]!.keyframes = [
      { id: 'first-kf', timeMs: 0, decorId: 'first', channel: 'pose' },
      { id: 'border-kf', timeMs: 600, decorId: 'border', channel: 'decor' },
      { id: 'middle-kf', timeMs: 1_000, decorId: 'middle', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 1_000, easing: 'linear' } },
      { id: 'target-kf', timeMs: 2_000, decorId: 'target', channel: 'pose' },
    ]

    const built = buildSceneDocV2(scene)
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const perso = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((candidate) => candidate.id === 'item')!
    const borderAction = perso.actions!['item-decor-kf-border-kf'] as Record<string, unknown>
    expect(borderAction.style).toMatchObject({ 'border-width': expect.any(Object) })
    expect(borderAction.style).not.toHaveProperty('x')
    expect(borderAction.style).not.toHaveProperty('y')
    expect(perso.actions['item-kf-middle-kf']).not.toHaveProperty('move')
    expect(perso.actions['item-kf-middle-kf']).toHaveProperty('style.x.path')

    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-motion-path-border-interruption',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })
    const position = () => {
      const style = instance.snapshot.get()!.states.find((entry) => entry.target.persoId === 'item')!.state.style as Record<string, { value: number }>
      return [style.x!.value, style.y!.value]
    }
    const route = prepareSvgPath('M 0 0 A 0.7 0.7 0 0 1 1 0', { precision: 2 })

    // The border keyframe at 600 ms does not interrupt the pose segment: at 500 ms the item is on
    // the path of its own segment, between its ends, in the state.
    await instance.telco.seek(500 + built.preRollMs)
    const expected = resolvePath(route, [10, 10], [45, 30], 0.5)
    expect(position()[0]).toBeCloseTo(expected[0], 6)
    expect(position()[1]).toBeCloseTo(expected[1], 6)
    expect(instance.presentation.get()?.items.find((entry) => entry.itemId === 'story-main:item')).toBeUndefined()

    await instance.telco.seek(1_000 + built.preRollMs)
    expect(position()).toEqual([45, 30])
  })

  it('compiles tangent orientation with one fixed initial rotation for every endpoint', () => {
    const scene = pathScene()
    scene.decors.first!.offset = { ...scene.decors.first!.offset, rotate: 12 }
    scene.decors.target!.offset = { ...scene.decors.target!.offset, rotate: 28 }
    scene.items[0]!.rotationMode = 'tangent'

    const result = buildSceneDocV2(scene)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const perso = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((candidate) => candidate.id === 'item')!
    const style = (perso.actions['item-kf-target-kf'] as Record<string, unknown>).style as Record<string, unknown>

    expect(style.x).toMatchObject({
      duration: 1_000,
      ease: 'linear',
      path: 'M 0 0 A 0.7 0.7 0 0 1 1 0',
      orientToPath: true,
      rotateOffset: { from: 12, to: 12 },
    })
    expect(style.y).not.toHaveProperty('orientToPath')
    expect(style.rotate).toBeUndefined()
    expect((perso.initial?.style as Record<string, unknown> | undefined)?.rotate).toBe(12)
  })

  it('uses the same initial angle on curves and implicit straight segments, independently for each item', () => {
    const scene = pathScene()
    scene.items[0]!.rotationMode = 'tangent'
    scene.decors.first!.offset!.rotate = 17
    scene.decors.target!.offset!.rotate = -80
    scene.decors.final = { id: 'final', offset: { translate: { x: 70, y: 60 }, rotate: 120 } }
    scene.items[0]!.keyframes.push({ id: 'final-kf', timeMs: 1500, decorId: 'final', transitionIn: { kind: 'interpolated', durationMs: 500, easing: 'linear' } })
    scene.items.push({ ...scene.items[0]!, id: 'manual-item', order: 'b', rotationMode: 'manual' })
    const result = buildSceneDocV2(scene)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const persos = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos
    const tangent = persos.find((perso) => perso.id === 'item')!
    const manual = persos.find((perso) => perso.id === 'manual-item')!
    expect(tangent.actions['item-kf-target-kf']).toHaveProperty('style.x.rotateOffset', { from: 17, to: 17 })
    expect(tangent.actions['item-kf-final-kf']).toHaveProperty('style.x', expect.objectContaining({
      duration: 500, ease: 'linear', path: 'M 0 0 L 1 0', orientToPath: true,
      rotateOffset: { from: 17, to: 17 },
    }))
    expect(tangent.actions['item-kf-final-kf']).not.toHaveProperty('style.rotate')
    expect(manual.actions['manual-item-kf-target-kf']).not.toHaveProperty('style.x.orientToPath')
    // Manual angles take the shortest arc: −80° → 120° is a −160° turn (target −240°), not +200°.
    expect(manual.actions['manual-item-kf-final-kf']).toHaveProperty('style.rotate', {
      from: -80, to: -240, duration: 500, ease: 'linear',
    })
    expect(scene.decors.final).not.toHaveProperty('path')
    expect(scene.decors.target!.offset!.rotate).toBe(-80)
  })

  it('passes the prepared path through the CodPlay V2 player at seek time', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const built = buildSceneDocV2(pathScene())
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-motion-path',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    const position = () => {
      const style = instance.snapshot.get()!.states.find((entry) => entry.target.persoId === 'item')!.state.style as Record<string, { value: number }>
      return [style.x!.value, style.y!.value]
    }
    await instance.telco.seek(500 + built.preRollMs)
    expect(root.querySelector('[data-item-id="story-main:item"]')).not.toBeNull()
    const expected = resolvePath(prepareSvgPath('M 0 0 A 0.7 0.7 0 0 1 1 0', { precision: 2 }), [10, 10], [70, 40], 0.5)
    const atMidpoint = position()
    expect(atMidpoint[0]).toBeCloseTo(expected[0], 6)
    expect(atMidpoint[1]).toBeCloseTo(expected[1], 6)
    // The same absolute seek reproduces the same state after a detour through another instant.
    await instance.telco.seek(250 + built.preRollMs)
    await instance.telco.seek(500 + built.preRollMs)
    expect(position()).toEqual(atMidpoint)
    // Nothing is presented: the state holds the pose, and the item keeps its placement.
    expect(instance.presentation.get()?.items.find((entry) => entry.itemId === 'story-main:item')).toBeUndefined()
    const state = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state as Record<string, unknown> | undefined
    expect(state?.move).toEqual({ kind: 'position', target: `${EDITOR_V2_STORY_ID}__root` })
  })


  it('keeps the path tangent pose in the state at and after the target keyframe in the real player', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const scene = pathScene()
    scene.meta.durationMs = 2_000
    scene.decors.first!.offset = { ...scene.decors.first!.offset, rotate: 0 }
    scene.decors.target!.offset = { ...scene.decors.target!.offset, rotate: 0 }
    scene.decors.target!.path = 'M 0 0 L 0 1'
    scene.items[0]!.rotationMode = 'tangent'
    const built = buildSceneDocV2(scene)
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-motion-path-orientation-endpoint',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })
    const rotateOf = () => instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style?.rotate
    // The oriented rotation is the heading of the path, on the segment, at its end and after it.
    const route = prepareSvgPath('M 0 0 L 0 1', { precision: 2 })
    const heading = (progress: number) => {
      const tangent = resolvePathFrame(route, [10, 10], [70, 40], progress).tangent!
      return Math.atan2(tangent[1], tangent[0]) * 180 / Math.PI
    }
    await instance.telco.seek(500 + built.preRollMs)
    expect(rotateOf()).toBeCloseTo(heading(0.5), 6)
    await instance.telco.seek(1_000 + built.preRollMs)
    expect(rotateOf()).toBeCloseTo(heading(1), 6)
    await instance.telco.seek(1_200 + built.preRollMs)
    expect(rotateOf()).toBeCloseTo(heading(1), 6)
    expect(instance.presentation.get()?.items.find((entry) => entry.itemId === 'story-main:item')).toBeUndefined()
  })


  it('keeps the prepared path active when Play starts from the initial seek boundary', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const built = buildSceneDocV2(pathScene())
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-motion-path-play',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    const position = () => {
      const style = instance.snapshot.get()!.states.find((entry) => entry.target.persoId === 'item')!.state.style as Record<string, { value: number }>
      return [style.x!.value, style.y!.value]
    }
    await instance.telco.seek(500 + built.preRollMs)
    const seeked = position()
    await instance.telco.seek(built.preRollMs)
    expect(position()).toEqual([10, 10])

    codplay.engine.advance(0)
    await instance.telco.play()
    codplay.engine.advance(0)
    codplay.engine.advance(500)
    // Play from the initial boundary gives the pose Seek gives.
    expect(position()[0]).toBeCloseTo(seeked[0]!, 9)
    expect(position()[1]).toBeCloseTo(seeked[1]!, 9)
  })


  it('rejects an invalid authored path before a partial V2 scene escapes the builder', () => {
    const scene = pathScene()
    scene.items[0]!.rotationMode = 'tangent'
    scene.decors.target!.path = 'M 0 0 C 0.5 0.5 0.8 0.5 1 0'
    const result = buildSceneDocV2(scene, new Map(), { rootWidthPx: 800, pixelRatio: 1 })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'EDITOR_V2_MOTION_PATH_INVALID', context: expect.objectContaining({ keyframeId: 'target-kf' }) }),
    ]))
  })

  it('keeps the path segment-local instead of inheriting it into the following keyframe', () => {
    const scene = pathScene()
    scene.decors.final = { id: 'final', offset: { translate: { x: 80, y: 45 }, width: 10, height: 10 } }
    scene.items[0]!.keyframes.push({ id: 'final-kf', timeMs: 1_500, decorId: 'final' })
    const result = buildSceneDocV2(scene)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const perso = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((candidate) => candidate.id === 'item')!
    expect(perso.actions['item-kf-target-kf']).toHaveProperty('style.x.path')
    // The path is the target's own: the next straight segment is a plain tween, without path nor move.
    expect(perso.actions['item-kf-final-kf']).not.toHaveProperty('move')
    expect(perso.actions['item-kf-final-kf']).not.toHaveProperty('style.x.path')
  })

  it('resolves the style-owned straight segment after a manual curve from the curve\'s end, nothing presented', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const scene = pathScene()
    scene.decors.final = { id: 'final', offset: { translate: { x: 80, y: 45 }, rotate: 35, scale: { x: 1.4, y: 0.7 } } }
    scene.decors.target!.offset!.rotate = -15
    scene.decors.target!.offset!.scale = { x: 1, y: 1 }
    scene.items[0]!.keyframes.push({ id: 'final-kf', timeMs: 1500, decorId: 'final', transitionIn: { kind: 'interpolated', durationMs: 500, easing: 'linear' } })
    const built = buildSceneDocV2(scene)
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const root = document.createElement('div')
    document.body.append(root)
    const instance = codplay.instances.create({ instanceId: 'manual-curve-to-straight', ...compiled, root })
    for (const timeMs of [1250, 1500, 1100, 1250]) {
      await instance.telco.seek(timeMs + built.preRollMs)
      expect(instance.presentation.get()?.items.find(entry => entry.itemId === 'story-main:item')).toBeUndefined()
    }
    const style = instance.snapshot.get()!.states.find(entry => entry.target.persoId === 'item')!.state.style
    expect(style).toMatchObject({ rotate: 10, scaleX: 1.2, scaleY: 0.85 })
  })

  it('compiles a manual path rotation as a plain rotate tween, with no technical reference', () => {
    const scene = pathScene()
    scene.decors.first!.offset!.rotate = 0
    scene.decors.target!.offset!.rotate = 35
    const built = buildSceneDocV2(scene, new Map(), { rootWidthPx: 800, pixelRatio: 1 })
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const item = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!
    expect(JSON.stringify(item)).not.toContain('--editor-item-motion')
    expect(item.actions['item-kf-target-kf']?.style).toMatchObject({
      rotate: { from: 0, to: 35, duration: 1_000, ease: 'linear' },
    })
    expect(item.actions['item-kf-target-kf']?.style).not.toHaveProperty('scaleX')
    expect(item.actions['item-kf-target-kf']?.style).not.toHaveProperty('scaleY')
  })

  it.each(['manual', 'tangent'] as const)(
    'interpolates authored scale from its identity independently of rotation in %s mode',
    (rotationMode) => {
      const scene = pathScene()
      scene.items[0]!.rotationMode = rotationMode
      scene.decors.first!.offset!.rotate = 0
      scene.decors.target!.offset = {
        ...scene.decors.target!.offset,
        rotate: 90,
        scale: { x: 0.8, y: 0.7 },
      }
      const built = buildSceneDocV2(scene, new Map(), { rootWidthPx: 800, pixelRatio: 1 })
      expect(built.ok).toBe(true)
      if (!built.ok) return

      const item = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!
      expect(item.actions['item-kf-target-kf']?.style).toMatchObject({
        scaleX: { from: 1, to: 0.8, duration: 1_000, ease: 'linear' },
        scaleY: { from: 1, to: 0.7, duration: 1_000, ease: 'linear' },
      })
      expect(JSON.stringify(item)).not.toContain('--editor-item-motion')
    },
  )
})

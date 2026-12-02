/** @vitest-environment jsdom */

import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import { parseColor, prepareInterval, resolveInterval, type ColorValue } from 'ace'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { EditorScene } from '../../src/app/commands/types'

/** Builds the smallest editor scene whose second keyframe changes color and geometry together. */
function interpolationScene(): EditorScene {
  return {
    id: 'editor-v2-player-interpolation',
    meta: {
      title: 'Editor V2 player interpolation',
      durationMs: 1_000,
      durationSource: 'arbitrary',
      timeUnit: 'ms',
      capsuleOrder: 'forward',
    },
    rootDecorId: 'root',
    decors: {
      root: { id: 'root' },
      first: {
        id: 'first',
        offset: { translate: { x: 10, y: 5 }, width: 20, height: 12, rotate: 0 },
        style: { 'background-color': '#ff0000' },
      },
      second: {
        id: 'second',
        offset: { translate: { x: 30, y: 25 }, width: 40, height: 22, rotate: 15 },
        style: { 'background-color': '#0000ff' },
      },
    },
    contents: { content: { id: 'content', type: 'text', text: 'interpolation' } },
    items: [{
      id: 'item',
      type: 'text',
      parentId: null,
      order: 'mmm',
      visible: true,
      contentId: 'content',
      initialDecorId: 'first',
      keyframes: [
        { id: 'first-kf', timeMs: 0, decorId: 'first' },
        // The halfway values below are those of a linear segment: this fixture owns its easing.
        { id: 'second-kf', timeMs: 1_000, decorId: 'second', transitionIn: { kind: 'interpolated', durationMs: 1_000, easing: 'linear' } },
      ],
    }],
    zones: {},
    markerTracks: {},
  }
}

/** Gives only the destination keyframe a radius, leaving the CSS source to be measured. */
function destinationOnlyRadiusScene(): EditorScene {
  const base = interpolationScene()
  return {
    ...base,
    id: `${base.id}-destination-only-radius`,
    decors: {
      ...base.decors,
      first: { ...base.decors.first!, style: { 'background-color': '#ff0000' } },
      second: { ...base.decors.second!, style: { 'background-color': '#0000ff', 'border-radius': '8cqw' } },
    },
  }
}

/** Builds a scene whose first/last keyframes are the item's visibility boundaries. */
function visibilityBoundaryScene(firstTimeMs: number, lastTimeMs: number): EditorScene {
  const scene = interpolationScene()
  return {
    ...scene,
    id: `editor-v2-visibility-${firstTimeMs}-${lastTimeMs}`,
    meta: { ...scene.meta, durationMs: 6_000 },
    items: scene.items.map((item) => ({
      ...item,
      keyframes: [
        { ...item.keyframes[0]!, id: 'boundary-first', timeMs: firstTimeMs },
        { ...item.keyframes[1]!, id: 'boundary-last', timeMs: lastTimeMs },
      ],
    })),
  }
}

describe('editor V2 player interpolation', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  it('keeps color and geometry in one logical snapshot and presents both in HTML', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const built = buildSceneDocV2(interpolationScene())
    expect(built.ok).toBe(true)
    if (!built.ok) return

    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-player-interpolation',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    await instance.telco.seek(500 + built.preRollMs)
    const snapshot = instance.snapshot.get()
    const state = snapshot?.states.find((entry) => entry.target.persoId === 'item')?.state
    const style = state?.style as Record<string, unknown> | undefined
    expect(style?.x).toMatchObject({ kind: 'length', value: 20 })
    expect(style?.y).toMatchObject({ kind: 'length', value: 15 })
    expect(style?.width).toMatchObject({ kind: 'length', value: 30 })
    expect(style?.height).toMatchObject({ kind: 'length', value: 17 })
    expect(style?.rotate).toBe(7.5)
    expect(style?.['background-color']).toEqual(expect.objectContaining({ kind: 'color' }))

    const item = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
    expect(item).not.toBeNull()
    expect(getComputedStyle(item!).transform).toBe('translate(20cqw, 15cqw) rotate(0deg)')
    expect(item!.querySelector<HTMLElement>('[id$="-transform"]')?.style.transform)
      .toBe('rotate(7.5deg) scale(1, 1)')
    expect(getComputedStyle(item!).width).toBe('30cqw')
    expect(getComputedStyle(item!).height).toBe('17cqw')
    // The halfway color is ACE's single-space (OKLCH) interpolation, read back from the rendered style.
    const expected = resolveInterval(prepareInterval('#ff0000', '#0000ff'), 0.5) as ColorValue
    const rendered = parseColor(root.querySelector<HTMLElement>('[data-editor-visual-for="item"]')!.style.backgroundColor)
    const wrapHue = (hue: number): number => ((hue % 360) + 360) % 360
    expect(rendered.coords[0]).toBeCloseTo(expected.coords[0]!, 2)
    expect(rendered.coords[1]).toBeCloseTo(expected.coords[1]!, 2)
    expect(wrapHue(rendered.coords[2]!)).toBeCloseTo(wrapHue(expected.coords[2]!), 2)
  })

  it('interpolates a destination-only radius from one measured CSS default through the same ACE action', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const scene = destinationOnlyRadiusScene()
    const unresolved = buildSceneDocV2(scene)
    expect(unresolved.ok).toBe(true)
    if (!unresolved.ok) return
    expect(unresolved.styleDefaultRequests).toEqual([{
      itemId: 'item',
      initialTimeMs: 0,
      properties: ['border-radius'],
    }])

    const measuredDefaults = new Map([['item', {
      values: { 'border-radius': '0px' },
      cqwWidthPx: null,
    }]])
    const built = buildSceneDocV2(scene, measuredDefaults)
    expect(built.ok).toBe(true)
    if (!built.ok) return
    expect(built.styleDefaultRequests).toEqual([])

    const itemDoc = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!
    expect(itemDoc.actions['item-decor-kf-second-kf']?.style?.['border-radius']).toEqual({
      from: '0cqw',
      to: '8cqw',
      duration: 1_000,
      ease: 'linear',
    })
    expect(scene.decors.first?.style).not.toHaveProperty('border-radius')
    expect(scene.decors.second?.style?.['border-radius']).toBe('8cqw')

    const authoredSourceScene: EditorScene = {
      ...scene,
      decors: {
        ...scene.decors,
        first: { ...scene.decors.first!, style: { ...scene.decors.first!.style, 'border-radius': '2cqw' } },
      },
    }
    const authoredSourceBuild = buildSceneDocV2(authoredSourceScene, measuredDefaults)
    expect(authoredSourceBuild.ok).toBe(true)
    if (!authoredSourceBuild.ok) return
    expect(authoredSourceBuild.styleDefaultRequests).toEqual([])
    expect(authoredSourceBuild.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!
      .actions['item-decor-kf-second-kf']?.style?.['border-radius']).toMatchObject({ from: '2cqw', to: '8cqw' })

    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-player-destination-only-radius',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    await instance.telco.seek(500 + built.preRollMs)
    const style = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style as Record<string, unknown> | undefined
    expect(style?.['border-radius']).toBe('4cqw')
    expect(root.querySelector<HTMLElement>('[data-editor-visual-for="item"]')?.style.borderRadius).toBe('4cqw')
  })

  it('interpolates a destination-only numeric rotation from the identity angle', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const scene = interpolationScene()
    scene.decors.first!.offset = { translate: { x: 10, y: 5 }, width: 20, height: 12 }
    scene.decors.second!.offset = { translate: { x: 30, y: 25 }, width: 40, height: 22, rotate: 41 }
    const built = buildSceneDocV2(scene)
    expect(built.ok).toBe(true)
    if (!built.ok) return

    const itemDoc = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!
    expect(itemDoc.actions['item-kf-second-kf']?.style?.rotate).toMatchObject({ from: 0, to: 41 })

    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-player-destination-only-rotation',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    await instance.telco.seek(500 + built.preRollMs)
    const style = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style as Record<string, unknown> | undefined
    expect(style?.rotate).toBeCloseTo(20.5)

    const item = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
    expect(getComputedStyle(item!).transform).toContain('rotate(0deg)')
    expect(item!.querySelector<HTMLElement>('[id$="-transform"]')?.style.transform)
      .toBe('rotate(20.5deg) scale(1, 1)')
  })

  it('rotates across ±180° along the shortest arc while the authored angles stay normalized', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const scene = interpolationScene()
    scene.decors.first!.offset = { translate: { x: 10, y: 5 }, width: 20, height: 12, rotate: 167 }
    scene.decors.second!.offset = { translate: { x: 30, y: 25 }, width: 40, height: 22, rotate: -166 }
    const built = buildSceneDocV2(scene)
    expect(built.ok).toBe(true)
    if (!built.ok) return

    // 167° → −166° is a +27° turn, not a −333° one. The document keeps both angles normalized.
    const itemDoc = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!
    expect(itemDoc.actions['item-kf-second-kf']?.style?.rotate).toMatchObject({ from: 167, to: 194 })
    expect(scene.decors.second!.offset!.rotate).toBe(-166)

    const reverse = interpolationScene()
    reverse.decors.first!.offset = { ...reverse.decors.first!.offset, rotate: -170 }
    reverse.decors.second!.offset = { ...reverse.decors.second!.offset, rotate: 170 }
    const reverseBuilt = buildSceneDocV2(reverse)
    expect(reverseBuilt.ok).toBe(true)
    if (!reverseBuilt.ok) return
    const reverseDoc = reverseBuilt.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!
    expect(reverseDoc.actions['item-kf-second-kf']?.style?.rotate).toMatchObject({ from: -170, to: -190 })

    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-player-shortest-rotation',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    await instance.telco.seek(500 + built.preRollMs)
    const style = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style as Record<string, unknown> | undefined
    expect(style?.rotate).toBeCloseTo(180.5)
    // The frame carries the 167° rotation baseline and the anchor the remaining +13.5°: 180.5° in
    // total. The long arc would have presented 0.5° (−166.5° on the anchor).
    const item = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
    expect(getComputedStyle(item!).transform).toContain('rotate(167deg)')
    expect(item!.querySelector<HTMLElement>('[id$="-transform"]')?.style.transform)
      .toBe('rotate(13.5deg) scale(1, 1)')
  })

  it('keeps the content-box anchor fixed while border-width itself interpolates', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const source = interpolationScene()
    source.decors.first!.offset = { translate: { x: 20, y: 15 }, width: 30, height: 20 }
    source.decors.first!.style = { 'border-width': '0.6cqw', 'border-style': 'solid' }
    source.decors.second!.offset = { translate: { x: 20, y: 15 }, width: 30, height: 20 }
    source.decors.second!.style = { 'border-width': '5cqw', 'border-style': 'solid' }
    const built = buildSceneDocV2(source)
    expect(built.ok).toBe(true)
    if (!built.ok) return

    const itemDoc = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'item')!
    expect(itemDoc.initial).toMatchObject({ style: { x: 20, y: 15 } })
    expect(itemDoc.actions['item-kf-second-kf']).toBeUndefined()
    expect(itemDoc.actions['item-decor-kf-second-kf']).toMatchObject({
      style: { 'border-width': { from: '0.6cqw', to: '5cqw' } },
    })

    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-player-border-anchor',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    await instance.telco.seek(500 + built.preRollMs)
    const snapshotStyle = instance.snapshot.get()?.states
      .find((entry) => entry.target.persoId === 'item')?.state.style as Record<string, unknown> | undefined
    expect(snapshotStyle?.x).toMatchObject({ kind: 'length', value: 20 })
    expect(snapshotStyle?.y).toMatchObject({ kind: 'length', value: 15 })
    expect(Number.parseFloat(String(snapshotStyle?.['border-width']))).toBeCloseTo(2.8)

    const item = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')!
    // jsdom retains the responsive CSS expression. The browser fixture validates its pixels.
    expect(getComputedStyle(item).transform).toContain('translate(calc(20cqw - max(')
    const visual = root.querySelector<HTMLElement>('[data-editor-visual-for="item"]')!
    expect(visual.style.borderWidth).toBe('2.8000000000000003cqw')
    expect(visual.style.width).toBe('240px')

  })

  it.each([0.25, undefined])('interpole le pivot depuis %s ou le centre par défaut', async (sourceFraction) => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const source = interpolationScene()
    if (sourceFraction !== undefined) {
      source.decors.first!.offset!.rotationOrigin = { fx: sourceFraction, fy: sourceFraction }
    }
    source.decors.second!.offset!.rotationOrigin = { fx: 0.75, fy: 0.75 }
    const built = buildSceneDocV2(source)
    expect(built.ok).toBe(true)
    if (!built.ok) return

    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-player-origin-interpolation',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    await instance.telco.seek(500 + built.preRollMs)
    const snapshot = instance.snapshot.get()
    const state = snapshot?.states.find((entry) => entry.target.persoId === 'item')?.state
    const style = state?.style as Record<string, unknown> | undefined
    const fraction = ((sourceFraction ?? 0.5) + 0.75) / 2
    expect(style?.['transform-origin']).toBe(`${fraction * 100}% ${fraction * 100}%`)

    const item = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
    expect(getComputedStyle(item!).transformOrigin).toBe(style?.['transform-origin'])
  })

  it('materializes a destination-only style property without failing instance creation', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const source = interpolationScene()
    source.decors.second!.style = { color: '#ff0000' }
    const built = buildSceneDocV2(source)
    expect(built.ok).toBe(true)
    if (!built.ok) return

    const root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-player-destination-only-style',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'root-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    await instance.telco.seek(500 + built.preRollMs)
    const before = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style as Record<string, unknown> | undefined
    expect(before).not.toHaveProperty('color')

    await instance.telco.seek(1_000 + built.preRollMs)
    const atDestination = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style as Record<string, unknown> | undefined
    expect(atDestination?.color).toEqual(expect.objectContaining({ kind: 'color' }))
  })

  it('attache la visibilité au premier/dernier kf et déplace la transition d’entrée avec le premier kf', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })

    const buildRuntime = (scene: EditorScene, instanceId: string) => {
      const built = buildSceneDocV2(scene)
      expect(built.ok).toBe(true)
      if (!built.ok) throw new Error(built.diagnostics.map((diagnostic) => diagnostic.message).join('; '))

      const root = document.createElement('div')
      Object.defineProperty(root, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ width: 800, height: 450, x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 450 }),
      })
      document.body.append(root)
      const compiled = codplay!.build({ scene: built.sceneDoc })
      expect(compiled.ok).toBe(true)
      if (!compiled.ok) throw new Error(compiled.diagnostics.map((diagnostic) => diagnostic.message).join('; '))
      const instance = codplay!.instances.create({
        instanceId,
        compiledScene: compiled.compiledScene,
        functions: compiled.functions,
        root,
        mountTargets: [{ id: `${instanceId}-host`, kind: 'root', storyId: EDITOR_V2_STORY_ID }],
      })
      return { built, instance }
    }

    const initial = buildRuntime(visibilityBoundaryScene(1_000, 4_000), 'editor-v2-boundary-initial')
    expect(initial.built.preRollMs).toBe(300)
    await initial.instance.telco.seek(950)
    const beforeInitialState = initial.instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state
    expect((beforeInitialState?.style as Record<string, unknown> | undefined)?.opacity).toBe(0)
    await initial.instance.telco.seek(1_300)
    const initialState = initial.instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state
    expect((initialState?.style as Record<string, unknown> | undefined)?.opacity).toBe(1)
    await initial.instance.telco.seek(4_600)
    const afterInitialBoundaryState = initial.instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state
    expect((afterInitialBoundaryState?.style as Record<string, unknown> | undefined)?.opacity).toBe(0)

    const moved = buildRuntime(visibilityBoundaryScene(2_000, 4_500), 'editor-v2-boundary-moved')
    expect(moved.built.preRollMs).toBe(300)
    await moved.instance.telco.seek(1_300)
    const movedState = moved.instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state
    expect((movedState?.style as Record<string, unknown> | undefined)?.opacity).toBe(0)
    await moved.instance.telco.seek(4_600)
    const beforeMovedBoundaryState = moved.instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state
    expect((beforeMovedBoundaryState?.style as Record<string, unknown> | undefined)?.opacity).toBe(1)
  })
})

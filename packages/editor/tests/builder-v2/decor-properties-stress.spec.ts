/** @vitest-environment jsdom */

import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { resolveCurrentPatch } from '../../src/app/bridges/decor-edit/decor-patches'
import type { Content, Decor, EditorScene } from '../../src/app/commands/types'

const SOURCE_STYLE: Record<string, string> = {
  'background-color': '#ff0000',
  border: '1cqw solid #ff0000',
  'border-color': '#ff0000',
  'border-width': '1cqw',
  'border-radius': '2cqw',
  padding: '4cqw',
  'font-family': 'Arial',
  'font-size': '1.5cqw',
  'font-weight': '400',
  'font-style': 'normal',
  'text-align': 'left',
  color: '#111111',
  'object-fit': 'contain',
  display: 'block',
}

const TARGET_STYLE: Record<string, string> = {
  'background-color': '#0000ff',
  border: '4cqw dashed #0000ff',
  'border-color': '#0000ff',
  'border-width': '4cqw',
  'border-radius': '8cqw',
  padding: '12cqw',
  'font-family': 'Georgia',
  'font-size': '3cqw',
  'font-weight': '700',
  'font-style': 'italic',
  'text-align': 'right',
  color: '#eeeeee',
  'object-fit': 'cover',
  display: 'flex',
}

const STRESS_STYLE_PROPERTIES = Object.keys(TARGET_STYLE)

/** Builds a scene containing every currently exposed CSS field plus open CSS values. */
function stressScene(): EditorScene {
  const source: Decor = {
    id: 'stress-source',
    style: SOURCE_STYLE,
    classes: ['stress-source', 'stress-shared'],
    offset: {
      translate: { x: 10, y: 5 },
      width: 20,
      height: 12,
      rotate: 0,
      scale: { x: 1, y: 1 },
      rotationOrigin: { fx: 0.25, fy: 0.25 },
    },
    custom: 'filter: blur(0cqw); --custom-source: source;',
  }
  const target: Decor = {
    id: 'stress-target',
    style: {
      ...TARGET_STYLE,
      '--future-decor-token': 'target-state',
    },
    classes: ['stress-target', 'stress-shared'],
    offset: {
      translate: { x: 30, y: 25 },
      width: 40,
      height: 22,
      rotate: 15,
      scale: { x: 1.2, y: 0.8 },
      rotationOrigin: { fx: 0.75, fy: 0.75 },
    },
    custom: 'filter: blur(4cqw); --custom-source: target;',
    zoneId: 'stress-zone',
    path: 'M 0 0 A 0.65 0.65 0 0 1 1 0',
  }
  return {
    id: 'editor-v2-decor-properties-stress',
    meta: {
      title: 'Editor V2 Decor property stress test',
      durationMs: 1_000,
      durationSource: 'arbitrary',
      timeUnit: 'ms',
      capsuleOrder: 'forward',
    },
    rootDecorId: 'stress-root',
    decors: {
      'stress-root': { id: 'stress-root' },
      'stress-source': source,
      'stress-target': target,
    },
    contents: {
      content: { id: 'content', type: 'text', text: 'Decor stress' },
    },
    items: [{
      id: 'stress-item',
      type: 'text',
      parentId: null,
      order: 'mmm',
      visible: true,
      contentId: 'content',
      initialDecorId: source.id,
      keyframes: [
        { id: 'stress-source-kf', timeMs: 0, decorId: source.id },
        // The midpoint assertions read a linear segment: this fixture owns its easing.
        { id: 'stress-target-kf', timeMs: 1_000, decorId: target.id, transitionIn: { kind: 'interpolated', durationMs: 1_000, easing: 'linear' } },
      ],
    }],
    zones: {
      'stress-zone': {
        id: 'stress-zone',
        capsuleId: null,
        name: 'Stress zone',
        surfaces: {
          landscape: { row: 1, col: 1, rowSpan: 1, colSpan: 1 },
          portrait: { row: 1, col: 1, rowSpan: 1, colSpan: 1 },
        },
      },
    },
    markerTracks: {},
  }
}

/** Returns the logical state of one compiled runtime item. */
function itemState(
  instance: { snapshot: { get: () => { states: readonly { target: { persoId: string }; state: Readonly<Record<string, unknown>> }[] } | null } },
): Readonly<Record<string, unknown>> {
  const states = instance.snapshot.get()?.states
  const item = states?.find((entry) => entry.target.persoId === 'stress-item')?.state
  if (item === undefined) throw new Error('The stress item is absent from the CodPlay snapshot.')
  return item
}

describe('editor V2 Decor property stress path', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  it('keeps every authored CSS property in the compiled action and CodPlay state', async () => {
    codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
    const built = buildSceneDocV2(stressScene())
    expect(built.ok).toBe(true)
    if (!built.ok) return
    // Item zones are compiled: only a zone on the implicit root decor stays deferred.
    expect(built.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'EDITOR_V2_ZONE_DEFERRED' }),
    ]))

    const persos = built.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos
    const perso = persos.find((candidate) => candidate.id === 'stress-item')!
    // The root list, the structural target of the stress zone, and the item.
    expect(persos.map((candidate) => candidate.id)).toEqual(
      expect.arrayContaining(['editor-zone-target:stress-zone', 'stress-item']),
    )
    expect(persos).toHaveLength(3)
    const actionStyleProperties = new Set(
      Object.values(perso.actions ?? {}).flatMap((action) => (
        action && typeof action === 'object' && 'style' in action && action.style && typeof action.style === 'object'
          ? Object.keys(action.style)
          : []
      )),
    )
    for (const property of STRESS_STYLE_PROPERTIES) {
      expect(actionStyleProperties, `missing compiled style property ${property}`).toContain(property)
    }
    expect(actionStyleProperties).toContain('--future-decor-token')
    expect(actionStyleProperties).toContain('filter')
    expect(actionStyleProperties).toContain('--custom-source')
    expect(perso.actions['stress-item-decor-kf-stress-target-kf']?.style?.['border-radius'])
      .toMatchObject({ from: '2cqw', to: '8cqw' })

    const root = document.createElement('div')
    document.body.append(root)
    const compiled = codplay.build({ scene: built.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    const instance = codplay.instances.create({
      instanceId: 'editor-v2-decor-properties-stress',
      compiledScene: compiled.compiledScene,
      functions: compiled.functions,
      root,
      mountTargets: [{ id: 'stress-host', kind: 'root', storyId: EDITOR_V2_STORY_ID }],
    })

    await instance.telco.seek(500 + built.preRollMs)
    const midpointStyle = itemState(instance).style as Record<string, unknown>
    expect(midpointStyle['border-radius']).toBe('5cqw')
    expect(midpointStyle).toHaveProperty('border')
    expect(midpointStyle).toHaveProperty('border-color')
    expect(midpointStyle).toHaveProperty('font-family')
    expect(midpointStyle).toHaveProperty('object-fit')
    expect(midpointStyle).toHaveProperty('filter')

    await instance.telco.seek(1_000 + built.preRollMs)
    const destinationState = itemState(instance)
    const destinationStyle = destinationState.style as Record<string, unknown>
    for (const property of [...STRESS_STYLE_PROPERTIES, '--future-decor-token', 'filter', '--custom-source']) {
      expect(destinationStyle, `missing CodPlay style property ${property}`).toHaveProperty(property)
    }
    expect(destinationStyle['font-family']).toBe('Georgia')
    expect(destinationStyle['font-style']).toBe('italic')
    expect(destinationStyle['text-align']).toBe('right')
    expect(destinationStyle['object-fit']).toBe('cover')
    expect(destinationStyle['--future-decor-token']).toBe('target-state')
    expect(destinationStyle['--custom-source']).toBe('target')
    expect(destinationStyle.x).toMatchObject({ kind: 'length', value: 30 })
    expect(destinationStyle.y).toMatchObject({ kind: 'length', value: 25 })
    expect(destinationStyle.width).toMatchObject({ kind: 'length', value: 40 })
    expect(destinationStyle.height).toMatchObject({ kind: 'length', value: 22 })
    expect(destinationStyle.rotate).toBe(15)
    expect(destinationStyle.scaleX).toBe(1.2)
    expect(destinationStyle.scaleY).toBe(0.8)
    expect(destinationStyle['transform-origin']).toBe('75% 75%')
    // The zone is expressed by the item's move target, never as a `zone` property of the perso.
    expect(perso.initial).not.toHaveProperty('zone')

    expect(perso.actions['stress-item-decor-kf-stress-target-kf-classes']).toEqual({
      className: { add: 'stress-target', remove: 'stress-source' },
    })
    expect(destinationState.className).toContain('stress-target')
    expect(destinationState.className).not.toContain('stress-source')
    // The segment keeps its placement (root): its curve is an x/y tween along the path, not a move.
    expect(perso.actions['stress-item-kf-stress-target-kf']).not.toHaveProperty('move')
    expect(perso.actions['stress-item-kf-stress-target-kf']).toHaveProperty('style.x.path')
  })

  it('transporte les propriétés Decor connues et futures par structure au bridge', () => {
    const decor = {
      id: 'future-decor',
      style: { border: '2cqw solid red' },
      classes: [],
      offset: { translate: { x: 1, y: 2 } },
      zoneId: null,
      custom: 'filter: blur(2cqw);',
      path: 'M 0 0 L 1 1',
      futureModule: { enabled: true, values: { border: 'future' } },
    }
    const content: Content = { id: 'content', type: 'text', text: 'future' }
    const patch = resolveCurrentPatch(decor, content) as Record<string, unknown>

    expect(patch).toMatchObject({
      style: { border: '2cqw solid red' },
      classes: [],
      offset: { translate: { x: 1, y: 2 } },
      custom: 'filter: blur(2cqw);',
      path: 'M 0 0 L 1 1',
      text: 'future',
      futureModule: { enabled: true, values: { border: 'future' } },
    })
    expect(patch).toHaveProperty('zoneId', null)
  })
})

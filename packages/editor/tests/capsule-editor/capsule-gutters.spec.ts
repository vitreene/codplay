/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { CapsuleDef, EditorScene } from '../../src/app/commands/types'
import { ZoneSurfaceBinding } from '../../src/app/bridges/decor-edit/zone-surface-binding'
import { runtimeItemId } from '../../src/app/bridges/presentation-reading'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { capsuleGridPreview } from '../../src/capsule-editor/capsule-grid-preview'
import { mountCapsuleDefinitionEditor } from '../../src/capsule-editor/mount'

/** Root capsules of 2 × 3 cells, one per gutter. */
function sceneWithGutters(gaps: Array<NonNullable<CapsuleDef['grid']>['gap']>): EditorScene {
  return {
    id: 'gutters',
    meta: { title: 'Gutters', durationMs: 4000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'decor',
    decors: { decor: { id: 'decor' } },
    contents: {},
    items: gaps.map((gap, index) => ({
      id: `cap-${index}`, type: 'capsule', parentId: null, order: `m${index}`, visible: true, contentId: null, initialDecorId: 'decor', keyframes: [],
      capsule: { kind: 'grille', distribution: { mode: 'sequential' }, grid: { rows: 2, cols: 3, ...(gap === undefined ? {} : { gap }) } },
    })),
    zones: {},
    markerTracks: {},
  }
}

describe('gutters of the capsules', () => {
  it('gives each capsule its own gutters, even when their grids have the same size', () => {
    const result = buildSceneDocV2(sceneWithGutters([{ row: 2, col: 0.2 }, { row: 5, col: 1 }, undefined]))
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const gutters = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.filter((perso) => perso.id.startsWith('cap-')).map((perso) => {
      const className = (perso.initial as { className: string }).className.split(' ').find((name) => name.startsWith('ac-grid-'))!
      const rules = result.styleSheet.split('\n').filter((rule) => rule.startsWith(`.${className}{`))
      // A single rule decides, and its selector needs no escape.
      expect([className, new Set(rules).size]).toEqual([expect.stringMatching(/^[\w-]+$/), 1])
      return rules[0]!.match(/(row|column)-gap:[^;]+/g)
    })
    expect(gutters).toEqual([
      ['row-gap:2cqw', 'column-gap:0.2cqw'],
      ['row-gap:5cqw', 'column-gap:1cqw'],
      null,
    ])
  })
})

describe('gutters shown by the editor', () => {
  afterEach(() => { document.body.replaceChildren() })

  it('targets the cells where the browser draws them: a gutter is relative to the scene, not to its capsule', () => {
    const actor = createActor(controllerMachine).start()
    const actions = new EditorActionsFacade(actor)
    const scene = sceneWithGutters([{ row: 0, col: 10 }])
    actor.send({ type: 'SCENE_LOADED', scene })
    actions.selectItem(['cap-0'])
    // A scene of 802 px and a capsule of 587 px: the gutters are 80.2 px wide, not 58.7.
    const host = document.createElement('div')
    Object.defineProperties(host, {
      clientWidth: { value: 802 },
      clientHeight: { value: 451 },
      getBoundingClientRect: { value: () => ({ left: 0, top: 0, width: 802, height: 451 }) },
    })
    document.body.append(host)
    const binding = new ZoneSurfaceBinding({
      machine: actor,
      actions,
      presentation: () => ({ timeMs: 0, items: [{
        itemId: runtimeItemId('cap-0'), representation: 'source', progress: 1,
        pose: { origin: { x: 0, y: 0 }, matrix: { a: 1, b: 0, c: 0, d: 1 }, localWidth: 587, localHeight: 276 },
      }] }) as unknown as ReturnType<ConstructorParameters<typeof ZoneSurfaceBinding>[0]['presentation']>,
      isPlaybackActive: () => false,
      isCreating: () => false,
      inspectorPanel: () => 'capsule',
    })
    binding.mount(host)
    binding.sync(actor.getSnapshot().context.scene!, actor.getSnapshot().context.selection)
    // Columns of 142.2 px: 0–142, 222–365 and 445–587. With 58.7 px gutters, the last one began at 430.
    expect([100, 300, 438, 500].map((x) => binding.cellAtPoint(x, 20)?.col)).toEqual([1, 2, 2, 3])
    binding.unmount()
    actions.destroy()
    actor.stop()
  })

  it('previews the tracks and gutters in the proportions of the capsule', () => {
    const grid = { rows: 2, cols: 3, gap: { row: 2, col: 1 } }
    // A capsule of 73.2 × 34.4 cqw, like the one on stage.
    const { aspectRatio, layers } = capsuleGridPreview(grid, { width: 73.2, height: 34.4 })
    expect(aspectRatio).toBe('73.2 / 34.4')
    const column = (73.2 - 2) / 3
    expect(layers.find((layer) => layer.includes('to right'))).toContain(`${100 * column / 73.2}%, `)
    const ends = (direction: string) => layers.find((layer) => layer.includes(direction))!.match(/([\d.]+)%\)$/)![1]
    expect(Number(ends('to right'))).toBeCloseTo(100 * (column + 1) / 73.2, 9)
    expect(Number(ends('to bottom'))).toBeCloseTo(100 * ((34.4 - 2) / 2 + 2) / 34.4, 9)
    // Without a rendered capsule, its gutters still show.
    expect(capsuleGridPreview(grid, undefined).layers).toHaveLength(2)
  })

  it.each([
    { kind: 'grille' as const, labels: ['Gouttière verticale', 'Gouttière horizontale'] },
    { kind: 'rangee' as const, labels: ['Gouttière'] },
  ])('changes a gutter by steps of 1 ($kind)', ({ kind, labels }) => {
    const host = document.createElement('div')
    document.body.append(host)
    const capsule: CapsuleDef = { kind, distribution: { mode: 'sequential' }, grid: { rows: 2, cols: 3, gap: { row: 2, col: 2 } } }
    mountCapsuleDefinitionEditor(host, () => ({ itemId: 'cap', capsule }), () => {}, () => {})
    for (const label of labels) {
      const input = host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!
      expect([input.step, input.min]).toEqual(['1', '0'])
      input.stepUp()
      expect(input.value).toBe('3')
    }
  })
})

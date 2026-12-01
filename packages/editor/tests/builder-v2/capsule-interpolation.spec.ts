/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler, type CodPlayInstance } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { Decor, EditorScene, Zone } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/** Keeps frame advancement under test control. */
const MANUAL_SCHEDULER: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }

/** A grid capsule from 0 to 5 s with one linked child; its outro takes the given decor. */
function scene(outro: Omit<Decor, 'id'>, first: Omit<Decor, 'id'> = {}, zones: Record<string, Zone> = {}): EditorScene {
  return {
    id: 'capsule-interpolation',
    meta: { title: 'Capsule', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    decors: {
      'root-decor': { id: 'root-decor' },
      initial: { id: 'initial', offset: { translate: { x: 10, y: 10 }, width: 60, height: 30 }, style: { 'background-color': '#ff0000' }, ...first },
      in: { id: 'in' },
      out: { id: 'out', ...outro },
      child: { id: 'child' },
    },
    contents: {},
    items: [
      {
        id: 'cap', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'initial',
        capsule: { kind: 'grille', distribution: { mode: 'sequential' } },
        keyframes: [
          { id: 'cap-in', timeMs: 0, decorId: 'in', channel: 'pose' },
          { id: 'cap-out', timeMs: 5000, decorId: 'out', channel: 'pose' },
        ],
      },
      { id: 'child', type: 'bloc', parentId: 'cap', order: 'a', visible: true, contentId: null, initialDecorId: 'child', keyframes: [] },
    ],
    zones,
    markerTracks: {},
  }
}

describe('capsule keyframes — compiled like those of any item (D-B2)', () => {
  let owner: CodPlay | undefined

  afterEach(() => {
    owner?.destroy()
    owner = undefined
    document.body.replaceChildren()
  })

  /** Builds, compiles and instantiates the scene in the real runtime. */
  function instantiate(document_: EditorScene) {
    const result = buildSceneDocV2(document_)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL_SCHEDULER, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: document_.id, ...compiled, root })
    return { result, instance, root, owner }
  }

  /** Resolved style of the capsule at the presented instant. */
  function capsuleStyle(instance: CodPlayInstance): Record<string, unknown> {
    return instance.snapshot.get()!.states.find((entry) => entry.target.persoId === 'cap')!.state.style as Record<string, unknown>
  }

  /** Rendered node of one item. */
  const nodeOf = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-item-id="${EDITOR_V2_STORY_ID}:${id}"]`)!

  it('turns over its whole window, from no authored rotation, in Seek as in Play, with its children', async () => {
    const { result, instance, root, owner } = instantiate(scene({ offset: { rotate: -25 } }))
    const at = async (timeMs: number) => {
      await instance.telco.seek(timeMs + result.preRollMs)
      return { rotate: (capsuleStyle(instance).rotate as number | undefined) ?? 0, applied: nodeOf(root, 'cap').style.cssText }
    }
    const [start, early, middle, late, end] = [await at(0), await at(1250), await at(2500), await at(3750), await at(5000)]

    expect(start.rotate).toBeCloseTo(0, 6)
    expect(end.rotate).toBeCloseTo(-25, 6)
    const angles = [start, early, middle, late, end].map(({ rotate }) => rotate)
    expect(angles).toEqual([...angles].sort((left, right) => right - left))
    expect(new Set(angles.map((angle) => angle.toFixed(3))).size).toBe(5)
    // The rendered node turns too, not only its resolved state, and it still contains its child.
    expect(new Set([start, middle, end].map(({ applied }) => applied)).size).toBe(3)
    expect(nodeOf(root, 'cap').contains(nodeOf(root, 'child'))).toBe(true)

    await instance.telco.seek(result.preRollMs)
    owner.engine.advance(0)
    await instance.telco.play()
    owner.engine.advance(0)
    owner.engine.advance(2500)
    expect(instance.telco.getProgress().timelineMs).toBe(2500 + result.preRollMs)
    expect(capsuleStyle(instance).rotate).toBeCloseTo(middle.rotate, 6)
    expect(nodeOf(root, 'cap').style.cssText).toBe(middle.applied)
  })

  it('interpolates its position, size and decoration, and keeps its grid classes when its own change', async () => {
    const { result, instance, root } = instantiate(scene(
      { offset: { translate: { x: 30, y: 20 }, width: 40, height: 20 }, style: { 'background-color': '#0000ff' }, classes: 'arrival' },
      { classes: 'departure' },
    ))
    await instance.telco.seek(result.preRollMs)
    const start = capsuleStyle(instance)
    const gridClass = [...nodeOf(root, 'cap').classList].find((name) => name.startsWith('ac-grid-'))!
    expect([...nodeOf(root, 'cap').classList]).toContain('departure')
    await instance.telco.seek(2500 + result.preRollMs)
    const middle = capsuleStyle(instance)
    await instance.telco.seek(5000 + result.preRollMs)
    const end = capsuleStyle(instance)
    for (const property of ['x', 'y', 'width', 'height', 'background-color']) {
      expect(middle[property], property).not.toEqual(start[property])
      expect(middle[property], property).not.toEqual(end[property])
    }
    expect([...nodeOf(root, 'cap').classList]).toEqual(expect.arrayContaining([gridClass, 'arrival']))
    expect([...nodeOf(root, 'cap').classList]).not.toContain('departure')
  })

  it('still moves from one zone to another between two keyframes, once', () => {
    const zone = (id: string, row: number): Zone => ({
      id, capsuleId: null, name: id,
      surfaces: { landscape: { row, col: 1, rowSpan: 1, colSpan: 1 }, portrait: { row, col: 1, rowSpan: 1, colSpan: 1 } },
    })
    const document_: EditorScene = {
      ...scene({ zoneId: 'bottom' }, { zoneId: 'top', offset: {} }, { top: zone('top', 1), bottom: zone('bottom', 2) }),
      rootCapsule: { kind: 'card', distribution: { mode: 'stagger' }, grid: { rows: 2, cols: 1 } },
    }
    const result = buildSceneDocV2(document_)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const capsule = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'cap')!
    expect(capsule.initial).toMatchObject({ move: { target: 'editor-zone-target:top' } })
    const moves = Object.values(capsule.actions as Record<string, { move?: unknown }>).flatMap(({ move }) => move === undefined ? [] : [move])
    expect(moves).toEqual([{ target: 'editor-zone-target:bottom', transition: expect.objectContaining({ duration: 5000 }) }])
  })

  it('follows a path without passing the private properties of item frames to its native list', () => {
    const document_ = scene({ offset: { translate: { x: 30, y: 20 }, width: 60, height: 30 }, path: 'M 0 0 A 0.5 0.5 0 0 1 1 0' })
    document_.items[0]!.rotationMode = 'tangent'
    const result = buildSceneDocV2(document_, new Map(), { rootWidthPx: 1000, pixelRatio: 1 })
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const capsule = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'cap')!
    expect(JSON.stringify(capsule.actions)).toContain('"orientToPath":true')
    expect(JSON.stringify(capsule)).not.toContain('--editor-item-motion')
  })
})

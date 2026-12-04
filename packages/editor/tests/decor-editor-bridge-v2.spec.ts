import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { CodPlaySnapshot } from 'codplay'
import { selectionFrameLocalToScene } from '@codplay/selection-frame/v2'
import { applyFrameDelta } from '../src/app/bridges/decor-edit/frame-delta'
import { resolveKeyframeAlignment } from '../src/app/bridges/decor-edit/decor-target'
import {
  resolveEffectiveKeyframePatch,
  resolveEffectivePosePatch,
  resolveKeyframeInsertionPatch,
  resolveTemporaryPatch,
} from '../src/app/bridges/decor-edit/decor-patches'
import { EditorCoordinationBridge } from '../src/app/bridges/editor-coordination-bridge'
import { EditorPlayerCommandFacade } from '../src/app/commands/editor-player-command-facade'
import { controllerMachine } from '../src/app/controller/controller-machine'
import type { EditorScene, Item } from '../src/app/commands/types'
import type { DecorPatch, SelectionFrameValue } from '../src/decor-editor/types'
import { editRegistryKey } from '../src/app/bridges/decor-edit/decor-edit-session-machine'
import { modificationsFromDecorPatch } from '../src/decor-editor/modified-properties'

/** Records a temporary Decor edit in the session registry: the candidate of its time (M6b). */
function temporaryEdit(coordination: EditorCoordinationBridge, itemId: string, timeMs: number, patch: DecorPatch): void {
  coordination.editSession.send({ type: 'REGISTRY_SET', key: editRegistryKey(itemId, timeMs), state: { base: {}, modifications: modificationsFromDecorPatch({}, patch), temporary: true } })
}

function snapshotFor(style: Record<string, unknown>): CodPlaySnapshot {
  return {
    states: [{ target: { storyId: 'story-main', persoId: 'item-1' }, state: { style } }],
  } as CodPlaySnapshot
}

const item: Item = {
  id: 'item-1',
  type: 'text',
  parentId: null,
  order: 'a',
  visible: true,
  contentId: null,
  initialDecorId: 'decor-0',
  keyframes: [
    { id: 'kf-a', timeMs: 0, decorId: 'decor-a' },
    { id: 'kf-b', timeMs: 1000, decorId: 'decor-b' },
  ],
}

function sceneWithDecors(): EditorScene {
  return {
    id: 'scene-1',
    meta: { title: 'Scene', durationMs: 1000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [item],
    contents: {},
    decors: {
      'decor-0': { id: 'decor-0', offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 }, style: { color: 'blue' } },
      'decor-a': { id: 'decor-a', offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 }, style: { color: 'blue' } },
      'decor-b': { id: 'decor-b', offset: { translate: { x: 50, y: 50 }, width: 20, height: 20 }, style: { color: 'red' } },
    },
    zones: {},
    markerTracks: {},
  }
}

/** Projects a frame point through the same affine transform used by the Selection Frame. */
function framePoint(value: SelectionFrameValue, localX: number, localY: number): { x: number; y: number } {
  return selectionFrameLocalToScene(value, localX, localY)
}

/** Asserts that two transformed frame points coincide within floating-point precision. */
function expectSamePoint(actual: { x: number; y: number }, expected: { x: number; y: number }): void {
  expect(actual.x).toBeCloseTo(expected.x, 8)
  expect(actual.y).toBeCloseTo(expected.y, 8)
}

describe('decor-editor bridge V2', () => {
  it('résout la position temporelle sans dépendre d’un node player', () => {
    expect(resolveKeyframeAlignment(item, 500)).toEqual({ kind: 'between', prevKeyframeId: 'kf-a', nextKeyframeId: 'kf-b' })
    expect(resolveKeyframeAlignment(item, 1000)).toEqual({ kind: 'exact', keyframeId: 'kf-b' })
  })

  it('ignore la pose d’un KF decor dans la résolution spatiale mais conserve son décor', () => {
    const document = sceneWithDecors()
    document.decors['decor-c'] = {
      id: 'decor-c',
      offset: { translate: { x: 90, y: 90 }, width: 80, height: 80 },
      style: { color: 'green' },
    }
    const itemWithChannels: Item = {
      ...item,
      keyframes: [
        { id: 'kf-a', timeMs: 0, decorId: 'decor-a', channel: 'pose' },
        { id: 'kf-c', timeMs: 500, decorId: 'decor-c', channel: 'decor' },
        { id: 'kf-b', timeMs: 1000, decorId: 'decor-b', channel: 'pose' },
      ],
    }

    expect(resolveEffectivePosePatch(document, itemWithChannels, 'kf-c')).toMatchObject({
      offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 },
    })
    expect(resolveEffectiveKeyframePatch(document, itemWithChannels, 'kf-c', undefined)).toMatchObject({
      style: { color: 'green' },
      offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 },
    })
  })

  it('garde le côté opposé fixe pendant un resize latéral sous rotation', () => {
    const base: SelectionFrameValue = { x: 100, y: 80, width: 200, height: 100, rotate: 30 }
    const radians = (30 * Math.PI) / 180
    const candidate = applyFrameDelta(base, {
      kind: 'resize',
      handle: 'e',
      dx: 40 * Math.cos(radians),
      dy: 40 * Math.sin(radians),
    })

    expect(candidate.width).toBeCloseTo(240)
    expect(candidate.height).toBe(base.height)
    expectSamePoint(framePoint(candidate, 0, 0), framePoint(base, 0, 0))
    expectSamePoint(framePoint(candidate, 0, base.height), framePoint(base, 0, base.height))
  })

  it('garde le coin opposé fixe pour un resize d’angle tourné et mis à l’échelle', () => {
    const base: SelectionFrameValue = { x: 140, y: 70, width: 180, height: 120, rotate: -22, scaleX: 1.5, scaleY: 0.75 }
    const radians = (-22 * Math.PI) / 180
    const localWidthDelta = 30
    const localHeightDelta = 20
    const dx = Math.cos(radians) * base.scaleX! * localWidthDelta
      - Math.sin(radians) * base.scaleY! * localHeightDelta
    const dy = Math.sin(radians) * base.scaleX! * localWidthDelta
      + Math.cos(radians) * base.scaleY! * localHeightDelta
    const candidate = applyFrameDelta(base, { kind: 'resize', handle: 'se', dx, dy })

    expect(candidate.width).toBeCloseTo(base.width + localWidthDelta)
    expect(candidate.height).toBeCloseTo(base.height + localHeightDelta)
    expectSamePoint(framePoint(candidate, 0, 0), framePoint(base, 0, 0))
  })

  it('compense la translation quand le pivot est déplacé sous rotation et échelle', () => {
    const base: SelectionFrameValue = {
      x: 100,
      y: 80,
      width: 200,
      height: 100,
      rotate: 37,
      scaleX: 1.25,
      scaleY: 0.8,
    }
    const candidate = applyFrameDelta(base, { kind: 'pivot', fx: 0, fy: 1 })

    expect(candidate.rotationOrigin).toEqual({ fx: 0, fy: 1 })
    for (const point of [[0, 0], [200, 0], [200, 100], [0, 100]] as const) {
      expectSamePoint(framePoint(candidate, point[0], point[1]), framePoint(base, point[0], point[1]))
    }
  })

  it('ajoute une rotation au pivot courant', () => {
    const base: SelectionFrameValue = { x: 20, y: 30, width: 80, height: 40, rotate: 12, rotationOrigin: { fx: 0, fy: 1 } }
    expect(applyFrameDelta(base, { kind: 'rotate', dr: -7 })).toMatchObject({ rotate: 5, rotationOrigin: { fx: 0, fy: 1 } })
  })

  it('garde l’axe visuel fixe lors d’une rotation après son déplacement', () => {
    const base: SelectionFrameValue = { x: 100, y: 80, width: 200, height: 100, rotate: 20 }
    const moved = applyFrameDelta(base, { kind: 'pivot', fx: 0.1, fy: 0.8 })
    const rotated = applyFrameDelta(moved, { kind: 'rotate', dr: 35 })
    const pivot = { x: moved.rotationOrigin!.fx * moved.width, y: moved.rotationOrigin!.fy * moved.height }
    expectSamePoint(framePoint(rotated, pivot.x, pivot.y), framePoint(moved, pivot.x, pivot.y))
  })

  it('compose move, resize, rotation and pivot against one skew-capable affine pose', () => {
    const matrix = { a: 1, b: 0.25, c: 0.5, d: 1.125 }
    const base: SelectionFrameValue = {
      x: 140,
      y: 70,
      width: 180,
      height: 120,
      rotate: 14.036243467926479,
      rotationOrigin: { fx: 0.2, fy: 0.75 },
      affineProjection: {
        origin: { x: 140 + 36 - matrix.a * 36 - matrix.c * 90, y: 70 + 90 - matrix.b * 36 - matrix.d * 90 },
        matrix,
      },
    }
    const move = applyFrameDelta(base, { kind: 'move', dx: 24, dy: -12 })
    expect(move.affineProjection?.matrix).toEqual(matrix)
    expect(move.affineProjection?.origin.x).toBeCloseTo(base.affineProjection!.origin.x + 24)
    expect(move.affineProjection?.origin.y).toBeCloseTo(base.affineProjection!.origin.y - 12)

    const resized = applyFrameDelta(base, {
      kind: 'resize',
      handle: 'se',
      dx: matrix.a * 30 + matrix.c * 20,
      dy: matrix.b * 30 + matrix.d * 20,
    })
    expect(resized.width).toBeCloseTo(base.width + 30)
    expect(resized.height).toBeCloseTo(base.height + 20)
    expect(resized.affineProjection?.matrix).toEqual(matrix)
    expectSamePoint(framePoint(resized, 0, 0), framePoint(base, 0, 0))

    const rotated = applyFrameDelta(base, { kind: 'rotate', dr: 35 })
    const radians = 35 * Math.PI / 180
    expect(rotated.affineProjection?.matrix.a).toBeCloseTo(Math.cos(radians) * matrix.a - Math.sin(radians) * matrix.b)
    expect(rotated.affineProjection?.matrix.b).toBeCloseTo(Math.sin(radians) * matrix.a + Math.cos(radians) * matrix.b)
    expect(rotated.affineProjection?.matrix.c).toBeCloseTo(Math.cos(radians) * matrix.c - Math.sin(radians) * matrix.d)
    expect(rotated.affineProjection?.matrix.d).toBeCloseTo(Math.sin(radians) * matrix.c + Math.cos(radians) * matrix.d)
    const pivot = { x: base.rotationOrigin!.fx * base.width, y: base.rotationOrigin!.fy * base.height }
    expectSamePoint(framePoint(rotated, pivot.x, pivot.y), framePoint(base, pivot.x, pivot.y))

    const pivoted = applyFrameDelta(base, { kind: 'pivot', fx: 0.8, fy: 0.1 })
    for (const point of [[0, 0], [180, 0], [180, 120], [0, 120]] as const) {
      expectSamePoint(framePoint(pivoted, point[0], point[1]), framePoint(base, point[0], point[1]))
    }
    expect(pivoted.affineProjection?.matrix).toEqual(matrix)
  })

  it('lit le style temporaire depuis le snapshot logique', () => {
    const patch = resolveTemporaryPatch(snapshotFor({
      color: { kind: 'color', space: 'srgb', coords: [1, 0, 0], alpha: 1 },
      opacity: 0.5,
      'future-property': 'future-value',
    }), 'item-1')
    expect(patch).toEqual({ style: { color: 'rgba(255, 0, 0, 1)', opacity: '0.5', 'future-property': 'future-value' } })
  })

  it('keeps the placement classes of the item root out of captured authored Decor', () => {
    const snapshot = snapshotFor({ opacity: 0.5 })
    const withPlacement = {
      ...snapshot,
      states: snapshot.states.map((entry) => ({ ...entry, state: {
        ...entry.state,
        className: 'editor-item ac-cell-r1-c2-rs1-cs1 editor-stack-3 authored-class',
        futureModule: { enabled: true },
      } })),
    }
    expect(resolveTemporaryPatch(withPlacement, 'item-1')).toEqual({
      style: { opacity: '0.5' }, className: 'authored-class', futureModule: { enabled: true },
    })
    const placementOnly = {
      ...snapshot,
      states: snapshot.states.map((entry) => ({ ...entry, state: { ...entry.state, className: 'editor-item editor-stack-0' } })),
    }
    expect(resolveTemporaryPatch(placementOnly, 'item-1')).toEqual({ style: { opacity: '0.5' } })
  })

  it('ignore une autre cible dans le snapshot', () => {
    expect(resolveTemporaryPatch(snapshotFor({ color: 'red' }), 'other-item')).toEqual({})
  })

  it('capture le candidat de preview même lorsque snapshot.get() ne le restitue pas', () => {
    const candidate = {
      style: { color: 'oklch(0.8 0.2 30)' },
      offset: { translate: { x: 32, y: 18 }, width: 24, height: 22 },
    }
    const patch = resolveKeyframeInsertionPatch(
      sceneWithDecors(), item, 500, undefined, candidate,
    )
    expect(patch).toEqual(candidate)
  })

  it('ne capture aucune propriété interpolée sans preview utilisateur', () => {
    const patch = resolveKeyframeInsertionPatch(
      sceneWithDecors(),
      item,
      500,
      undefined,
      undefined,
    )
    expect(patch).toBeNull()
  })

  it('ne consigne que l’intervention de l’auteur, jamais une valeur interpolée', () => {
    const patch = resolveKeyframeInsertionPatch(
      sceneWithDecors(),
      item,
      500,
      undefined,
      { style: { color: 'orange' }, offset: { translate: { x: 42, y: 18 } } },
    )
    expect(patch).toEqual({ style: { color: 'orange' }, offset: { translate: { x: 42, y: 18 } } })
  })

  it('conserve un path de candidat comme propriété segment-locale du KF cible', () => {
    const path = 'M 0 0 L 10 10'
    const patch = resolveKeyframeInsertionPatch(
      sceneWithDecors(),
      item,
      500,
      undefined,
      { path },
    )
    expect(patch?.path).toBe(path)
  })

  it('capture chaque propriété de Decor modifiée, pas seulement la pose', () => {
    const scene = sceneWithDecors()
    scene.zones['zone-target'] = {
      id: 'zone-target',
      capsuleId: null,
      name: 'target',
      surfaces: {
        landscape: { row: 1, col: 1, rowSpan: 1, colSpan: 1 },
        portrait: { row: 1, col: 1, rowSpan: 1, colSpan: 1 },
      },
    }
    const patch = resolveKeyframeInsertionPatch(
      scene,
      item,
      500,
      undefined,
      {
        style: { color: 'green' },
        classes: 'target-class',
        offset: { translate: { x: 32, y: 18 }, width: 24, height: 22 },
        zoneId: 'target-id',
        custom: 'filter: grayscale(1);',
        path: 'M 0 0 A 10 10 0 0 1 1 0',
      },
    )
    expect(patch).toMatchObject({
      style: { color: 'green' },
      classes: 'target-class',
      offset: { translate: { x: 32, y: 18 }, width: 24, height: 22 },
      zoneId: 'target-id',
      custom: 'filter: grayscale(1);',
      path: 'M 0 0 A 10 10 0 0 1 1 0',
    })
  })

  it('conserve un candidat temporaire par temps et accepte le pas arrondi de la timeline', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    const coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const candidate = { itemId: 'item-1', timeMs: 2487.5, patch: { style: { color: 'red' } } }
    temporaryEdit(coordination, candidate.itemId, candidate.timeMs, candidate.patch)

    expect(coordination.decorPreview.getAt('item-1', 2487.5)).toEqual(candidate)
    expect(coordination.decorPreview.getForKeyframe('item-1', 2500)).toEqual(candidate)
    expect(coordination.decorPreview.getForKeyframe('item-1', 2600)).toBeNull()

    coordination.decorPreview.clear('item-1', candidate.timeMs)
    expect(coordination.decorPreview.getAt('item-1', candidate.timeMs)).toBeNull()
    coordination.destroy()
    actor.stop()
  })
})

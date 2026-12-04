import { describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import type { CapsuleKind, Decor, EditorScene, Item, Keyframe } from '../../src/app/commands/types'
import { LINE_CAPSULE_DEFAULT_CELLS } from '../../src/app/config/capsule-defaults'
import { effectiveCapsuleGrid, isManualCapsuleType } from '../../src/capsule-editor/capsule-grid'
import { capsulePlacesItem, placementReferenceAt } from '../../src/capsule-editor/capsule-placement'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/** Block child of `parentId` with its own initial decor. */
function child(id: string, parentId: string | null, order: string, keyframes: Keyframe[] = []): Item {
  return { id, type: 'bloc', parentId, order, visible: true, contentId: null, initialDecorId: `${id}-decor`, keyframes }
}

/** Scene with one capsule `cap` at the root, its children and their decors. */
function sceneWith(kind: CapsuleKind, children: Item[], decors: Record<string, Decor> = {}, grid?: { rows: number; cols: number }): EditorScene {
  return {
    id: 'capsule-grid-placement',
    meta: { title: 'Grid placement', durationMs: 4000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    decors: {
      'root-decor': { id: 'root-decor' },
      'cap-decor': { id: 'cap-decor' },
      ...Object.fromEntries(children.map((item) => [item.initialDecorId, { id: item.initialDecorId }])),
      ...decors,
    },
    contents: {},
    items: [
      {
        id: 'cap', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'cap-decor',
        keyframes: [{ id: 'cap-in', timeMs: 0, decorId: 'cap-decor', channel: 'pose' }, { id: 'cap-out', timeMs: 4000, decorId: 'cap-decor', channel: 'pose' }],
        capsule: { kind, distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, ...(grid === undefined ? {} : { grid }) },
      },
      ...children,
    ],
    zones: {},
    markerTracks: {},
  }
}

/** Builds the scene and returns its story's persos. */
function persosOf(scene: EditorScene) {
  const result = buildSceneDocV2(scene)
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  const codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS })
  expect(codplay.build({ scene: result.sceneDoc }).ok).toBe(true)
  codplay.destroy()
  return result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos
}

/** Grid cell class of one perso's frame. */
function cellOf(persos: ReturnType<typeof persosOf>, id: string): string | undefined {
  const initial = persos.find((perso) => perso.id === id)!.initial as { className?: string }
  return initial.className?.match(/ac-cell-r\d+-c\d+/)?.[0]
}

describe('row and column capsules — a line of cells counted by the author', () => {
  it('counts the configured default cells, or the authored ones, along a single line', () => {
    expect(effectiveCapsuleGrid('rangee')).toEqual({ rows: 1, cols: LINE_CAPSULE_DEFAULT_CELLS })
    expect(effectiveCapsuleGrid('colonne')).toEqual({ rows: LINE_CAPSULE_DEFAULT_CELLS, cols: 1 })
    expect(effectiveCapsuleGrid('rangee', { rows: 9, cols: 5 })).toEqual({ rows: 1, cols: 5 })
    expect(effectiveCapsuleGrid('colonne', { rows: 4, cols: 16 })).toEqual({ rows: 4, cols: 1 })
    expect([isManualCapsuleType('rangee'), isManualCapsuleType('colonne'), isManualCapsuleType('liste')]).toEqual([true, true, false])
  })

  it('places children by rank and cycles back to the first cell past the last one', () => {
    const row = persosOf(sceneWith('rangee', ['a', 'b', 'c', 'd'].map((id, index) => child(id, 'cap', `m${index}`))))
    expect(['a', 'b', 'c', 'd'].map((id) => cellOf(row, id))).toEqual(['ac-cell-r1-c1', 'ac-cell-r1-c2', 'ac-cell-r1-c3', 'ac-cell-r1-c1'])
    const column = persosOf(sceneWith('colonne', ['a', 'b', 'c'].map((id, index) => child(id, 'cap', `m${index}`)), {}, { rows: 2, cols: 1 }))
    expect(['a', 'b', 'c'].map((id) => cellOf(column, id))).toEqual(['ac-cell-r1-c1', 'ac-cell-r2-c1', 'ac-cell-r1-c1'])
  })

  it('keeps the row transitions: an entry, and no generated exit', () => {
    // In sequence, the first child leaves mid-capsule: its exit is not fused with the capsule's.
    const firstChildStyles = (kind: CapsuleKind) => {
      const scene = sceneWith(kind, [child('a', 'cap', 'm1'), child('b', 'cap', 'm2')])
      scene.items[0]!.capsule!.distribution = { mode: 'sequential' }
      const actions = persosOf(scene).find((perso) => perso.id === 'a')!.actions as Record<string, { style?: Record<string, unknown> }>
      return Object.values(actions).flatMap((action) => Object.keys(action.style ?? {}))
    }
    expect(firstChildStyles('rangee')).toEqual([])
    expect(firstChildStyles('colonne')).toEqual([])
    expect(firstChildStyles('grille')).toEqual(['opacity'])
  })
})

describe('grid capsules — 2 rows × 3 columns by default', () => {
  it('lays a grid without authored dimensions out in 2 × 3 cells, cycling back past the sixth child', () => {
    expect(effectiveCapsuleGrid('grille')).toEqual({ rows: 2, cols: 3 })
    expect(effectiveCapsuleGrid('grille', { rows: 4, cols: 5 })).toEqual({ rows: 4, cols: 5 })
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    const grid = persosOf(sceneWith('grille', ids.map((id, index) => child(id, 'cap', `m${index}`))))
    expect(ids.map((id) => cellOf(grid, id))).toEqual([
      'ac-cell-r1-c1', 'ac-cell-r1-c2', 'ac-cell-r1-c3', 'ac-cell-r2-c1', 'ac-cell-r2-c2', 'ac-cell-r2-c3', 'ac-cell-r1-c1',
    ])
  })
})

describe('capsule placement — implicit zones of the grid', () => {
  it('folds the last cell or zone reference over the initial decor and the pose keyframes', () => {
    const keyframes: Keyframe[] = [
      { id: 'k1', timeMs: 0, decorId: 'a-decor', channel: 'pose' },
      { id: 'k2', timeMs: 1000, decorId: 'k2-decor', channel: 'pose' },
      { id: 'k3', timeMs: 2000, decorId: 'k3-decor', channel: 'pose' },
      { id: 'k4', timeMs: 3000, decorId: 'k4-decor', channel: 'pose' },
    ]
    const scene = sceneWith('grille', [child('a', 'cap', 'm', keyframes)], {
      'a-decor': { id: 'a-decor', cell: { row: 2, col: 3 } },
      'k2-decor': { id: 'k2-decor' },
      'k3-decor': { id: 'k3-decor', zoneId: 'z', cell: null },
      'k4-decor': { id: 'k4-decor', zoneId: null, cell: null },
    }, { rows: 2, cols: 2 })
    const item = scene.items[1]!
    // The cell is kept inside the current 2 × 2 grid.
    expect(placementReferenceAt(scene, item, null)).toEqual({ kind: 'cell', row: 2, col: 2 })
    expect(placementReferenceAt(scene, item, 'k2')).toEqual({ kind: 'cell', row: 2, col: 2 })
    expect(placementReferenceAt(scene, item, 'k3')).toEqual({ kind: 'zone', zoneId: 'z' })
    expect(placementReferenceAt(scene, item, 'k4')).toEqual({ kind: 'auto' })
  })

  it('places the children of every capsule but a list, never a root item', () => {
    const inGrid = sceneWith('grille', [child('a', 'cap', 'm'), child('root-item', null, 'z')])
    expect(capsulePlacesItem(inGrid, inGrid.items[1]!)).toBe(true)
    expect(capsulePlacesItem(inGrid, inGrid.items[2]!)).toBe(false)
    const inList = sceneWith('liste', [child('a', 'cap', 'm')])
    expect(capsulePlacesItem(inList, inList.items[1]!)).toBe(false)
  })

  it('moves an item from its cell to another cell, then back to its rank', () => {
    const keyframes: Keyframe[] = [
      { id: 'k1', timeMs: 0, decorId: 'a-decor', channel: 'pose' },
      { id: 'k2', timeMs: 1000, decorId: 'k2-decor', channel: 'pose' },
      { id: 'k3', timeMs: 2000, decorId: 'k3-decor', channel: 'pose' },
    ]
    const persos = persosOf(sceneWith('rangee', [child('a', 'cap', 'm', keyframes)], {
      'a-decor': { id: 'a-decor', cell: { row: 1, col: 3 } },
      'k2-decor': { id: 'k2-decor', cell: { row: 1, col: 2 }, zoneId: null },
      'k3-decor': { id: 'k3-decor', cell: null, zoneId: null },
    }))
    expect(cellOf(persos, 'editor-cell-target:cap:1:3')).toBe('ac-cell-r1-c3')
    expect(cellOf(persos, 'editor-cell-target:cap:1:2')).toBe('ac-cell-r1-c2')
    const item = persos.find((perso) => perso.id === 'a')!
    expect(item.initial).toMatchObject({ move: { target: 'editor-cell-target:cap:1:3' } })
    const moves = Object.values(item.actions as Record<string, { move?: { target: string } }>).flatMap((action) => action.move === undefined ? [] : [action.move.target])
    expect(moves).toEqual(['editor-cell-target:cap:1:2', 'cap'])
  })

  it('superimposes the items that share one cell, whatever their own grid classes', () => {
    const scene = sceneWith('grille', [child('a', 'cap', 'm'), child('b', 'cap', 'n')], {
      'a-decor': { id: 'a-decor', cell: { row: 1, col: 2 } },
      'b-decor': { id: 'b-decor', cell: { row: 1, col: 2 } },
    })
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const persos = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos
    const target = persos.find((perso) => perso.id === 'editor-cell-target:cap:1:2')!
    expect(['a', 'b'].map((id) => (persos.find((perso) => perso.id === id)!.initial as { move: { target: string } }).move.target))
      .toEqual([target.id, target.id])
    expect((target.initial as { className: string }).className.split(' ')).toContain('editor-placement-target')
    expect(result.styleSheet).toContain('.editor-placement-target{display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr)}')
    // Stronger than the single class that places a child in the grid of its capsule.
    expect(result.styleSheet).toContain('.editor-placement-target.editor-placement-target>*{grid-area:1/1}')
  })

  it('keeps the border of a capsule inside it, like any item, through the shared item class', () => {
    const inner = { ...child('inner', 'cap', 'm'), type: 'capsule' as const, capsule: { kind: 'grille' as const, distribution: { mode: 'sequential' as const } } }
    const style = { width: '100%', height: '100%', 'border-width': '1cqw', 'border-style': 'solid' }
    const result = buildSceneDocV2(sceneWith('grille', [inner], { 'inner-decor': { id: 'inner-decor', style } }))
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const initial = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'inner')!.initial as { className: string; style: object }
    expect(initial.className.split(' ')).toContain('editor-item')
    expect(initial.style).not.toHaveProperty('box-sizing')
    expect(result.styleSheet).toContain('.editor-item{box-sizing:border-box}')
  })

  it('rejects a cell on an item its parent does not place', () => {
    const scene = sceneWith('grille', [child('root-item', null, 'z')], { 'root-item-decor': { id: 'root-item-decor', cell: { row: 1, col: 1 } } })
    const result = buildSceneDocV2(scene)
    expect(result.ok).toBe(false)
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('EDITOR_V2_CELL_PARENT_INVALID')
  })
})

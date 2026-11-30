import { afterEach, describe, expect, it } from 'vitest'
import type { SqliteDatabase } from 'remix/data-table/sqlite'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { openEditorDatabase } from '../../src/server/projects/sqlite/editor-database'
import { SqliteEditorScenePersistence } from '../../src/server/projects/sqlite/sqlite-editor-scene-persistence'

/** Column capsule holding one block that references its second cell, or a root block when `atRoot`. */
function sceneWithCell(atRoot = false): EditorScene {
  const block: Item = {
    id: 'block', type: 'bloc', parentId: atRoot ? null : 'cap', order: 'm', visible: true, contentId: null, initialDecorId: 'block-decor',
    keyframes: [{ id: 'block-in', timeMs: 0, decorId: 'block-decor', channel: 'pose' }],
  }
  return {
    id: 'cell-persistence',
    meta: { title: 'Cell', durationMs: 4000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    decors: { 'root-decor': { id: 'root-decor' }, 'cap-decor': { id: 'cap-decor' }, 'block-decor': { id: 'block-decor', cell: { row: 2, col: 1 }, zoneId: null } },
    contents: {},
    items: [
      {
        id: 'cap', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'cap-decor', keyframes: [],
        capsule: { kind: 'colonne', grid: { rows: 3, cols: 1 }, distribution: { mode: 'sequential' } },
      },
      block,
    ],
    zones: {},
    markerTracks: {},
  }
}

describe('cell references — SQLite persistence', () => {
  let database: SqliteDatabase | undefined

  afterEach(async () => {
    await database?.close()
    database = undefined
  })

  it('keeps a column capsule and the cell of its child through a reload', async () => {
    database = await openEditorDatabase(':memory:')
    const persistence = new SqliteEditorScenePersistence(database)
    await persistence.saveScene(sceneWithCell(), null)
    expect(await persistence.findScene('cell-persistence')).toEqual({ scene: sceneWithCell(), revision: 0 })
  })

  it('refuses a cell referenced outside a capsule', async () => {
    database = await openEditorDatabase(':memory:')
    const persistence = new SqliteEditorScenePersistence(database)
    await expect(persistence.saveScene(sceneWithCell(true), null)).rejects.toThrow('hors d’une capsule')
  })
})

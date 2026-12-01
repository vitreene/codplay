import { expect, it } from 'vitest'
import { createCapsule } from '../../src/app/commands/base-commands'
import type { CapsuleDef } from '../../src/app/commands/types'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'
import { openEditorDatabase } from '../../src/server/projects/sqlite/editor-database'
import { SqliteEditorScenePersistence } from '../../src/server/projects/sqlite/sqlite-editor-scene-persistence'

it.each<CapsuleDef>([
  { kind: 'grille', distribution: { mode: 'sequential', childDurationMs: 1500 }, defaultTransitionIn: 'zoom', defaultTransitionOut: 'cut' },
  { kind: 'rangee', distribution: { mode: 'stagger', staggerInMs: 500, staggerOutMs: 400 } },
])('stores the time settings of a capsule ($kind)', async (capsuleDef) => {
  const { scene, itemId } = createCapsule(createEmptyEditorScene('Temps'), {
    geometry: { translate: { x: 0, y: 0 }, width: 60, height: 40 }, capsuleDef,
  })
  const database = await openEditorDatabase(':memory:')
  const persistence = new SqliteEditorScenePersistence(database)
  await persistence.saveScene(scene, null)
  const stored = await persistence.findScene(scene.id)
  expect(stored!.scene.items.find((item) => item.id === itemId)!.capsule).toEqual(capsuleDef)
  await database.close()
})

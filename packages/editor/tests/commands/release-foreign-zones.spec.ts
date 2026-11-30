import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import type { Command } from '../../src/app/controller/types'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'
import { openEditorDatabase } from '../../src/server/projects/sqlite/editor-database'
import { SqliteEditorScenePersistence } from '../../src/server/projects/sqlite/sqlite-editor-scene-persistence'

const CAPSULE_DEF = { kind: 'card' as const, distribution: { mode: 'stagger' as const } }
const AREA = { row: 1, col: 1, rowSpan: 10, colSpan: 10 }

/** A root zone holding one block, beside a capsule that owns its own zone. */
function actorWithZonedBlock() {
  const actor = createActor(controllerMachine).start()
  actor.send({ type: 'SCENE_LOADED', scene: createEmptyEditorScene('Zones') })
  run(actor, [
    { name: 'createRootZone', args: { zoneId: 'zone-root', area: AREA } },
    { name: 'createItem', args: { itemId: 'block', geometry: {}, zoneId: 'zone-root', introTimeMs: 0 } },
    { name: 'createCapsule', args: { itemId: 'capsule', geometry: { width: 50, height: 30 }, capsuleDef: CAPSULE_DEF, introTimeMs: 0 } },
  ])
  return actor
}

/** Applies one document transaction through the controller. */
function run(actor: ReturnType<typeof createActor<typeof controllerMachine>>, commands: Command[]): void {
  actor.send({ type: 'RUN_TRANSACTION', commands })
}

/** Zone ids referenced by every decor of one item: initial, intro, then the outro's empty decor. */
function zonesOf(actor: ReturnType<typeof createActor<typeof controllerMachine>>, itemId: string) {
  const scene = actor.getSnapshot().context.scene!
  const item = scene.items.find((candidate) => candidate.id === itemId)!
  return [item.initialDecorId, ...item.keyframes.map((keyframe) => keyframe.decorId)]
    .map((decorId) => scene.decors[decorId]!.zoneId)
}

describe('zone references on reparent', () => {
  it('releases the former parent zone so the moved item can be saved', async () => {
    const actor = actorWithZonedBlock()
    const database = await openEditorDatabase(':memory:')
    const persistence = new SqliteEditorScenePersistence(database)
    await persistence.saveScene(actor.getSnapshot().context.scene!, null)

    run(actor, [{ name: 'attachItem', args: { itemId: 'block', parentId: 'capsule' } }])

    expect(zonesOf(actor, 'block')).toEqual([undefined, undefined, undefined])
    await expect(persistence.saveScene(actor.getSnapshot().context.scene!, 0)).resolves.toEqual({ kind: 'saved', revision: 1 })
    await database.close()
    actor.stop()
  })

  it('keeps the zone when the item only changes its order under the same parent', () => {
    const actor = actorWithZonedBlock()

    run(actor, [{ name: 'attachItem', args: { itemId: 'block', parentId: null, afterItemId: 'capsule' } }])

    expect(zonesOf(actor, 'block')).toEqual(['zone-root', 'zone-root', undefined])
    actor.stop()
  })

  it('leaves the decor to its other users and gives the moved item its own copy', () => {
    const actor = actorWithZonedBlock()
    const sharedDecorId = actor.getSnapshot().context.scene!.items.find((item) => item.id === 'block')!.initialDecorId
    run(actor, [
      { name: 'createItem', args: { itemId: 'neighbour', geometry: {}, zoneId: 'zone-root', introTimeMs: 0 } },
      { name: 'createNamedKeyframe', args: { itemId: 'neighbour', keyframeId: 'shared', timeMs: 1_000, decorId: sharedDecorId } },
    ])

    run(actor, [{ name: 'attachItem', args: { itemId: 'block', parentId: 'capsule' } }])

    const scene = actor.getSnapshot().context.scene!
    const block = scene.items.find((item) => item.id === 'block')!
    expect(block.initialDecorId).not.toBe(sharedDecorId)
    expect(block.keyframes[0]!.decorId).toBe(block.initialDecorId)
    expect(zonesOf(actor, 'block')).toEqual([undefined, undefined, undefined])
    expect(scene.decors[sharedDecorId]!.zoneId).toBe('zone-root')
    actor.stop()
  })
})

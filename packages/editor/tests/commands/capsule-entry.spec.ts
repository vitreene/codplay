import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import type { Command } from '../../src/app/controller/types'
import type { CapsuleKind, EditorScene } from '../../src/app/commands/types'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'
import { resolveSceneBounds } from '../../src/scene-bounds/scene-bounds'
import { openEditorDatabase } from '../../src/server/projects/sqlite/editor-database'
import { SqliteEditorScenePersistence } from '../../src/server/projects/sqlite/sqlite-editor-scene-persistence'

const GEOMETRY = { translate: { x: 10, y: 10 }, width: 20, height: 15, rotate: 12 }

/** A capsule born at 1 s and two root blocks born at 0 s with a direct position. */
function actorWithCapsule(kind: CapsuleKind) {
  const actor = createActor(controllerMachine).start()
  actor.send({ type: 'SCENE_LOADED', scene: createEmptyEditorScene('Entrée') })
  run(actor, [
    { name: 'createCapsule', args: { itemId: 'cap', geometry: { translate: { x: 5, y: 5 }, width: 60, height: 40 }, capsuleDef: { kind, distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 } }, introTimeMs: 1000 } },
    { name: 'createItem', args: { itemId: 'a', geometry: GEOMETRY, introTimeMs: 0 } },
    { name: 'createItem', args: { itemId: 'b', geometry: GEOMETRY, introTimeMs: 0 } },
  ])
  return actor
}

/** Applies one document transaction through the controller. */
function run(actor: ReturnType<typeof createActor<typeof controllerMachine>>, commands: Command[]): void {
  actor.send({ type: 'RUN_TRANSACTION', commands })
}

/** Current document of the controller. */
function sceneOf(actor: ReturnType<typeof createActor<typeof controllerMachine>>): EditorScene {
  return actor.getSnapshot().context.scene!
}

/** Bound keyframes of one item, with their link and instant. */
function boundsOf(scene: EditorScene, itemId: string) {
  return scene.items.find((item) => item.id === itemId)!.keyframes.map((keyframe) => ({ autoBound: keyframe.autoBound, timeMs: keyframe.timeMs }))
}

/** Every decor of one item: initial first, then its keyframes'. */
function decorsOf(scene: EditorScene, itemId: string) {
  const item = scene.items.find((candidate) => candidate.id === itemId)!
  return [item.initialDecorId, ...item.keyframes.map((keyframe) => keyframe.decorId)].map((decorId) => scene.decors[decorId]!)
}

describe('entering a capsule (B-8) — the capsule takes the item in time and place', () => {
  it('links the bounds, writes the cell of each rank and removes the direct position', async () => {
    const actor = actorWithCapsule('grille')
    const database = await openEditorDatabase(':memory:')
    const persistence = new SqliteEditorScenePersistence(database)
    await persistence.saveScene(sceneOf(actor), null)

    run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: 'cap' } }])
    run(actor, [{ name: 'attachItem', args: { itemId: 'b', parentId: 'cap' } }])
    const scene = sceneOf(actor)

    // The capsule distributes the child: it now appears and leaves with it, no longer at 0 s.
    const node = resolveSceneBounds(scene).nodes.get('a')!
    expect(boundsOf(scene, 'a')).toEqual([
      { autoBound: 'intro', timeMs: node.intro.timeMs },
      { autoBound: 'outro', timeMs: node.outro.timeMs },
    ])
    expect(node.intro.timeMs).toBeGreaterThan(0)
    // Placement by rank, kept as written: first cell, then the next one.
    // The intro shares the initial decor; the outro keeps its own empty decor, which inherits.
    const [initialA, ...keyframesA] = decorsOf(scene, 'a')
    expect(initialA).toMatchObject({ cell: { row: 1, col: 1 }, offset: { rotate: 12 }, style: { width: '100%', height: '100%' } })
    expect(initialA!.offset).toEqual({ rotate: 12 })
    expect(keyframesA.map((decor) => decor.id === initialA!.id || decor.cell === undefined)).toEqual([true, true])
    expect(decorsOf(scene, 'b')[0]?.cell).toEqual({ row: 1, col: 2 })
    // A capsule born at 0 s starts its window in the pre-roll: the fused linked intro does too, and
    // the Builder still places the child in its cell.
    run(actor, [{ name: 'moveKeyframe', args: { itemId: 'cap', keyframeId: sceneOf(actor).items.find((item) => item.id === 'cap')!.keyframes[0]!.id, timeMs: 0 } }])
    expect(boundsOf(sceneOf(actor), 'a')[0]!.timeMs).toBeLessThan(0)
    const build = buildSceneDocV2(sceneOf(actor))
    expect(build.ok).toBe(true)
    const persos = build.ok ? build.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos : []
    expect(persos.find((perso) => perso.id === 'a')?.initial).toMatchObject({ move: { target: 'editor-cell-target:cap:1:1' } })
    await expect(persistence.saveScene(sceneOf(actor), 0)).resolves.toEqual({ kind: 'saved', revision: 1 })
    await database.close()
    actor.stop()
  })

  it('keeps time and place when the item only changes its order in the same capsule', () => {
    const actor = actorWithCapsule('grille')
    run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: 'cap' } }])
    run(actor, [{ name: 'attachItem', args: { itemId: 'b', parentId: 'cap' } }])
    const before = sceneOf(actor)

    run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: 'cap', afterItemId: 'b' } }])

    expect(decorsOf(sceneOf(actor), 'a')).toEqual(decorsOf(before, 'a'))
    expect(boundsOf(sceneOf(actor), 'a')).toEqual(boundsOf(before, 'a'))
  })

  it('freezes and locks the bounds at their instants when the item leaves for the root', async () => {
    const actor = actorWithCapsule('grille')
    run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: 'cap' } }])
    const inside = sceneOf(actor)
    const node = resolveSceneBounds(inside).nodes.get('a')!

    run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: null } }])
    const scene = sceneOf(actor)

    expect(boundsOf(scene, 'a')).toEqual([
      { autoBound: undefined, timeMs: node.intro.timeMs },
      { autoBound: undefined, timeMs: node.outro.timeMs },
    ])
    expect(decorsOf(scene, 'a').every((decor) => decor.cell === undefined)).toBe(true)
    const database = await openEditorDatabase(':memory:')
    await expect(new SqliteEditorScenePersistence(database).saveScene(scene, null)).resolves.toEqual({ kind: 'saved', revision: 0 })
    await database.close()
    actor.stop()
  })

  it('links the bounds of a list child but keeps its direct position: a list defines no cell', () => {
    const actor = actorWithCapsule('liste')
    run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: 'cap' } }])
    const scene = sceneOf(actor)

    expect(boundsOf(scene, 'a').map((bound) => bound.autoBound)).toEqual(['intro', 'outro'])
    expect(decorsOf(scene, 'a')[0]).toMatchObject({ offset: GEOMETRY })
    expect(decorsOf(scene, 'a')[0]?.cell).toBeUndefined()
    actor.stop()
  })
})

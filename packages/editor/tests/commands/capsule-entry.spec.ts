import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import type { Command } from '../../src/app/controller/types'
import type { CapsuleKind, EditorScene } from '../../src/app/commands/types'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'
import { automaticCell } from '../../src/capsule-editor/capsule-placement'
import { childrenOf, resolveSceneBounds } from '../../src/scene-bounds/scene-bounds'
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
  it('links the bounds, leaves the place to the capsule and removes the direct position', async () => {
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
    // The item fills its place, which is computed from its order and never stored.
    expect(decorsOf(scene, 'a')[0]).toMatchObject({ style: { width: '100%', height: '100%' } })
    expect(decorsOf(scene, 'a').some((decor) => decor.offset !== undefined || Object.hasOwn(decor, 'cell'))).toBe(false)
    // With a capsule born at 0 s, the linked intro is at 0 too: its fade is rendered before, never
    // stored. The Builder still places the child in its cell.
    run(actor, [{ name: 'moveKeyframe', args: { itemId: 'cap', keyframeId: sceneOf(actor).items.find((item) => item.id === 'cap')!.keyframes[0]!.id, timeMs: 0 } }])
    expect(boundsOf(sceneOf(actor), 'a')[0]!.timeMs).toBe(0)
    const build = buildSceneDocV2(sceneOf(actor))
    expect(build.ok).toBe(true)
    const persos = build.ok ? build.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos : []
    expect(persos.find((perso) => perso.id === 'a')?.initial).toMatchObject({ move: { target: 'cap' }, editorFrameClassName: expect.stringContaining('ac-cell-r1-c1') })
    await expect(persistence.saveScene(sceneOf(actor), 0)).resolves.toEqual({ kind: 'saved', revision: 1 })
    await database.close()
    actor.stop()
  })

  it('removes the paths and the tangent rotation, except in a list, and keeps them for another user of a decor', () => {
    const curved = (kind: CapsuleKind) => {
      const actor = actorWithCapsule(kind)
      const scene = sceneOf(actor)
      const shared = { id: 'curved', path: 'M 0 0 A 0.5 0.5 0 0 1 1 0' }
      // Both root blocks travel to the same decor at 2 s; `a` follows the tangent.
      const items = scene.items.map((item) => item.id === 'cap' ? item : {
        ...item,
        ...(item.id === 'a' ? { rotationMode: 'tangent' as const } : {}),
        keyframes: [item.keyframes[0]!, { id: `${item.id}-mid`, timeMs: 2000, decorId: 'curved', channel: 'pose' as const }, ...item.keyframes.slice(1)],
      })
      actor.send({ type: 'SCENE_LOADED', scene: { ...scene, items, decors: { ...scene.decors, curved: shared } } })
      run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: 'cap' } }])
      const dropped = sceneOf(actor)
      actor.stop()
      return dropped
    }

    const inGrid = curved('grille')
    expect(inGrid.items.find((item) => item.id === 'a')!.rotationMode).toBeUndefined()
    expect(decorsOf(inGrid, 'a').every((decor) => decor.path === undefined)).toBe(true)
    expect(decorsOf(inGrid, 'a')[0]!.offset).toBeUndefined()
    expect(inGrid.items.find((item) => item.id === 'b')!.keyframes[1]!.decorId).toBe('curved')
    expect(inGrid.decors.curved!.path).toBe('M 0 0 A 0.5 0.5 0 0 1 1 0')
    // The same pose all along: no path nor orientation is left for the runtime.
    const build = buildSceneDocV2(inGrid)
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    const perso = build.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((candidate) => candidate.id === 'a')!
    expect(JSON.stringify(perso.actions)).not.toMatch(/"path"|"orientToPath"|"rotateOffset"/)

    const inList = curved('liste')
    expect(inList.items.find((item) => item.id === 'a')!.rotationMode).toBe('tangent')
    expect(decorsOf(inList, 'a').some((decor) => decor.path !== undefined)).toBe(true)
  })

  describe('automatic places — always computed from the order of the children (2 × 3 grid)', () => {
    /** A grid capsule where the given root blocks have entered, in this order. */
    function gridWith(ids: string[]) {
      const actor = actorWithCapsule('grille')
      run(actor, ids.filter((itemId) => itemId !== 'a' && itemId !== 'b')
        .map((itemId) => ({ name: 'createItem', args: { itemId, geometry: GEOMETRY, introTimeMs: 0 } })))
      const move = (itemId: string, parentId: string | null, anchors = {}) => (
        run(actor, [{ name: 'attachItem', args: { itemId, parentId, ...anchors } }])
      )
      ids.forEach((itemId) => move(itemId, 'cap'))
      return { actor, move }
    }

    /** Children in their order, with the cell where the compiled scene shows each one. */
    function placesOf(scene: EditorScene): string[] {
      const build = buildSceneDocV2(scene)
      if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
      const persos = build.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos
      return childrenOf(scene.items, 'cap').map((item) => {
        const initial = persos.find((perso) => perso.id === item.id)!.initial as { move: { target: string }; editorFrameClassName: string }
        const cell = initial.move.target === 'cap'
          ? initial.editorFrameClassName.match(/ac-cell-r(\d+)-c(\d+)/)!.slice(1).join(':')
          : initial.move.target.replace('editor-cell-target:cap:', '')
        // The editor and Capsule Automation agree on every automatic place.
        if (initial.move.target === 'cap') expect(Object.values(automaticCell(scene, item)!).join(':')).toBe(cell)
        return `${item.id} ${cell}`
      })
    }

    it('gives each item its position, and stores none', () => {
      const { actor } = gridWith(['a', 'b', 'c'])
      expect(placesOf(sceneOf(actor))).toEqual(['a 1:1', 'b 1:2', 'c 1:3'])
      expect(['a', 'b', 'c'].flatMap((itemId) => decorsOf(sceneOf(actor), itemId)).some((decor) => Object.hasOwn(decor, 'cell'))).toBe(false)
      actor.stop()
    })

    it('recomputes them when an item leaves, comes back, enters between two others or changes its order', () => {
      const { actor, move } = gridWith(['a', 'b', 'c'])
      move('a', null)
      expect(placesOf(sceneOf(actor))).toEqual(['b 1:1', 'c 1:2'])
      move('a', 'cap')
      expect(placesOf(sceneOf(actor))).toEqual(['b 1:1', 'c 1:2', 'a 1:3'])
      move('a', null)
      move('a', 'cap', { afterItemId: 'b', beforeItemId: 'c' })
      expect(placesOf(sceneOf(actor))).toEqual(['b 1:1', 'a 1:2', 'c 1:3'])
      move('b', 'cap', { afterItemId: 'c' })
      expect(placesOf(sceneOf(actor))).toEqual(['a 1:1', 'c 1:2', 'b 1:3'])
      run(actor, [{ name: 'deleteItem', args: { itemId: 'a' } }])
      expect(placesOf(sceneOf(actor))).toEqual(['c 1:1', 'b 1:2'])
      actor.stop()
    })

    it('continues on the second row, then starts again from the first cell', () => {
      const { actor } = gridWith(['a', 'b', 'c', 'd', 'e', 'f', 'g'])
      expect(placesOf(sceneOf(actor))).toEqual(['a 1:1', 'b 1:2', 'c 1:3', 'd 2:1', 'e 2:2', 'f 2:3', 'g 1:1'])
      actor.stop()
    })

    it('keeps the cell chosen by the author until the children are placed automatically again', () => {
      const { actor, move } = gridWith(['a', 'b', 'c'])
      const decorId = sceneOf(actor).items.find((item) => item.id === 'b')!.initialDecorId
      run(actor, [{ name: 'setDecor', args: { decorId, patch: { cell: { row: 2, col: 3 }, zoneId: null } } }])
      move('a', null)
      move('a', 'cap')
      expect(placesOf(sceneOf(actor))).toEqual(['b 2:3', 'c 1:2', 'a 1:3'])

      run(actor, [{ name: 'placeChildrenAutomatically', args: { itemId: 'cap' } }])
      expect(placesOf(sceneOf(actor))).toEqual(['b 1:1', 'c 1:2', 'a 1:3'])
      actor.stop()
    })
  })

  it('drops the rotation, scale and pivot of every pose, so that going out and back adds none', () => {
    const actor = actorWithCapsule('grille')
    const turned = { rotate: -50, scale: { x: 0.8, y: 0.8 }, rotationOrigin: { fx: 0.2, fy: 0.3 } }
    const outro = sceneOf(actor).items.find((item) => item.id === 'a')!.keyframes.at(-1)!.decorId
    run(actor, [
      { name: 'setDecor', args: { decorId: outro, patch: { offset: turned } } },
      { name: 'attachItem', args: { itemId: 'a', parentId: 'cap' } },
    ])
    expect(decorsOf(sceneOf(actor), 'a').map((decor) => decor.offset)).toEqual([undefined, undefined, undefined])

    const item = sceneOf(actor).items.find((candidate) => candidate.id === 'a')!
    // The exit writes what the screen shows, the rotation and scale of the capsule included.
    const shown = { translate: { x: 5, y: 5 }, width: 20, height: 15, ...turned }
    run(actor, [{ name: 'attachItem', args: {
      itemId: 'a', parentId: null, freePoses: [null, ...item.keyframes.map(({ id }) => id)].map((keyframeId) => ({ keyframeId, offset: shown })),
    } }])
    expect(decorsOf(sceneOf(actor), 'a')[0]!.offset).toEqual(shown)
    run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: 'cap' } }])
    expect(decorsOf(sceneOf(actor), 'a').map((decor) => decor.offset)).toEqual([undefined, undefined, undefined])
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

  it('writes the given free poses when the item leaves for the root, without touching a shared decor', () => {
    const actor = actorWithCapsule('grille')
    run(actor, [{ name: 'attachItem', args: { itemId: 'a', parentId: 'cap' } }])
    const inside = sceneOf(actor)
    const item = inside.items.find((candidate) => candidate.id === 'a')!
    const [intro, outro] = item.keyframes
    // The intro of `a` also dresses `b`: `a` must receive its own copy.
    const shared = { id: 'shared', style: { color: 'red' }, offset: { rotate: 5 } }
    actor.send({ type: 'SCENE_LOADED', scene: {
      ...inside,
      decors: { ...inside.decors, shared },
      items: inside.items.map((candidate) => candidate.id === 'a'
        ? { ...candidate, keyframes: [{ ...intro!, decorId: 'shared' }, outro!] }
        : candidate.id === 'b' ? { ...candidate, initialDecorId: 'shared' } : candidate),
    } })
    const pose = (x: number) => ({ translate: { x, y: 8 }, width: 24, height: 17, rotate: 30, scale: { x: 1, y: 1 }, rotationOrigin: { fx: 0.5, fy: 0.5 } })

    run(actor, [{ name: 'attachItem', args: {
      itemId: 'a', parentId: null,
      freePoses: [{ keyframeId: null, offset: pose(10) }, { keyframeId: intro!.id, offset: pose(10) }, { keyframeId: outro!.id, offset: pose(40) }],
    } }])

    const scene = sceneOf(actor)
    const [initial, first, last] = decorsOf(scene, 'a')
    expect([initial!.offset, first!.offset, last!.offset]).toEqual([pose(10), pose(10), pose(40)])
    expect([initial!.cell, first!.cell, last!.cell]).toEqual([undefined, undefined, undefined])
    expect(first!.style).toEqual({ color: 'red' })
    expect(scene.decors.shared).toEqual(shared)
    expect(scene.items.find((candidate) => candidate.id === 'b')!.initialDecorId).toBe('shared')
    expect(buildSceneDocV2(scene).ok).toBe(true)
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

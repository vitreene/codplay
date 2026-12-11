/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { editedSceneOf } from '../../src/app/controller/edited-scene'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'
import { buildSceneDocV2 } from '../../src/builder-v2'
import { resolveSceneBounds, syncLinkedBoundTimes } from '../../src/scene-bounds/scene-bounds'
import { LAYOUT_STORY_ID, STORY_BLOCK_GEOMETRY } from '../../src/story-model/constants'
import { validateStories } from '../../src/story-model/story-validation'
import { storyOneId, storyOneItems } from './new-scene-fixture'

describe('a new scene: the layout, and Story 1 held by a block that lasts the scene', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy(); actor?.stop(); actor = actions = undefined })

  /** The real controller and facade on a new scene. */
  function started() {
    actor = createActor(controllerMachine)
    actor.start()
    actions = new EditorActionsFacade(actor)
    actions.createScene()
    return actor.getSnapshot().context
  }

  it('has Story 1 and one block of the layout that holds it, a valid document', () => {
    const scene = createEmptyEditorScene()
    const storyId = storyOneId(scene)
    expect(Object.keys(scene.stories!)).toEqual([storyId])
    expect(scene.stories![storyId]).toMatchObject({ label: 'Story 1', rootCapsule: { grid: { rows: 90, cols: 160 } } })
    expect(scene.items).toHaveLength(1)
    expect(scene.items[0]).toMatchObject({ type: 'story', parentId: null, storyId: LAYOUT_STORY_ID, storyBlock: { storyId } })
    expect(validateStories(scene)).toEqual([])
  })

  it('gives the block the whole surface of the scene, from the start to the end of the scene', () => {
    const scene = syncLinkedBoundTimes(createEmptyEditorScene())
    const [block] = scene.items
    expect(scene.decors[block!.initialDecorId]!.offset).toEqual(STORY_BLOCK_GEOMETRY)
    const node = resolveSceneBounds(scene).nodes.get(block!.id)!
    expect([node.intro.timeMs, node.outro.timeMs]).toEqual([0, scene.meta.durationMs])
    expect(block!.keyframes.map((keyframe) => [keyframe.timeMs, keyframe.autoBound])).toEqual([[0, undefined], [scene.meta.durationMs, 'outro']])
  })

  it('is edited in Story 1 from the first gesture: a new item is born in it, in one step of history', () => {
    const context = started()
    const storyId = storyOneId(context.scene!)
    expect(context.editedStoryId).toBe(storyId)
    expect(editedSceneOf(context)!.items).toEqual([])

    actions!.createItem({ type: 'text', geometry: { translate: { x: 10, y: 10 }, width: 30, height: 10 }, introTimeMs: 1000 })
    const scene = actor!.getSnapshot().context.scene!
    const [text] = storyOneItems(scene)
    expect(text).toMatchObject({ type: 'text', parentId: null, storyId })
    expect(validateStories(scene)).toEqual([])

    actions!.undo()
    expect(storyOneItems(actor!.getSnapshot().context.scene!)).toEqual([])
  })

  it('compiles with its block and the items of Story 1 on the canvas of that block', () => {
    const context = started()
    actions!.createItem({ type: 'text', geometry: { translate: { x: 10, y: 10 }, width: 30, height: 10 }, introTimeMs: 1000 })
    const scene = actor!.getSnapshot().context.scene!
    const built = buildSceneDocV2(scene)
    expect(built.ok).toBe(true)
    if (!built.ok) return
    const [block] = context.scene!.items
    const [text] = storyOneItems(scene)
    const persos = Object.values(built.sceneDoc.stories).flatMap((story) => story.persos)
    const moveTarget = (id: string) => (persos.find((perso) => perso.id === id)!.initial as { move: { target: string } }).move.target
    expect(moveTarget(block!.id)).toBe('story-main__root')
    expect(moveTarget(text!.id)).toBe(`${block!.id}-canvas`)
  })
})

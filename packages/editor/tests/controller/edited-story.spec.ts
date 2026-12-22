import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { EditorScene } from '../../src/app/commands/types'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { editedSceneOf } from '../../src/app/controller/edited-scene'
import { storyScene } from '../story-model/story-scene-fixture'

describe('controller — the edited story', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  afterEach(() => { actor?.stop(); actor = undefined })

  /** A started controller with the given document loaded. */
  function started(scene: EditorScene) {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene })
    return actor
  }
  const context = () => actor!.getSnapshot().context

  it('edits the first content story of a document with stories, and the document whole without', () => {
    started(storyScene())
    expect(context().editedStoryId).toBe('story-1')
    expect(editedSceneOf(context())!.items.map((item) => item.id)).toEqual(['text-1', 'block-2'])

    const { stories: _stories, ...before } = storyScene()
    started({ ...before, items: [] })
    expect(context().editedStoryId).toBeNull()
    expect(editedSceneOf(context())).toBe(context().scene)
  })

  it('runs a command on the edited story and gives its new item to that story', () => {
    started(storyScene())
    const committed: EditorScene[] = []
    actor!.on('documentCommitted', (event) => committed.push(event.afterScene))
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { itemId: 'new', geometry: { width: 10, height: 10 } } } })

    expect(context().failure).toBeNull()
    expect(context().scene!.items.find((item) => item.id === 'new')).toMatchObject({ parentId: null, storyId: 'story-1' })
    expect(committed).toHaveLength(1)
    expect(committed[0]).toBe(context().scene)
    expect(editedSceneOf(context())!.items.map((item) => item.id)).toContain('new')
  })

  it('runs a transaction on the edited story, one commit for the whole of it', () => {
    started(storyScene())
    const committed: number[] = []
    actor!.on('documentCommitted', () => committed.push(1))
    actor!.send({
      type: 'RUN_TRANSACTION',
      commands: [
        { name: 'createItem', args: { itemId: 'a', geometry: { width: 10, height: 10 } } },
        { name: 'createItem', args: { itemId: 'b', geometry: { width: 10, height: 10 } } },
      ],
    })
    expect(committed).toHaveLength(1)
    expect(context().scene!.items.filter((item) => item.storyId === 'story-1').map((item) => item.id)).toEqual(['text-1', 'block-2', 'a', 'b'])
  })

  it('refuses a command that names an item of another story, without changing the document', () => {
    started(storyScene())
    const before = context().scene
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'attachItem', args: { itemId: 'text-2', parentId: null } } })
    expect(context().failure).not.toBeNull()
    expect(context().scene).toBe(before)

    // A deletion of an item the edited story does not hold removes nothing.
    started(storyScene())
    const untouched = context().scene
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'deleteItem', args: { itemId: 'text-2' } } })
    expect(context().scene).toBe(untouched)
  })

  it('switches the edited story, clears the selection, and ignores a story that does not exist', () => {
    started(storyScene())
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['text-1'] })
    expect(context().selection.itemIds).toEqual(['text-1'])

    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    expect(context().editedStoryId).toBe('story-2')
    expect(context().selection.itemIds).toEqual([])
    expect(editedSceneOf(context())!.items.map((item) => item.id)).toEqual(['text-2', 'empty-block'])

    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'nowhere' })
    expect(context().editedStoryId).toBe('story-2')
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'scene-layout' })
    expect(editedSceneOf(context())!.items.map((item) => item.id)).toEqual(['block-1'])
  })

  it('selects only the items of the edited story', () => {
    started(storyScene())
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['text-2'] })
    expect(context().selection.itemIds).toEqual([])
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['text-1', 'text-2'], keyframeId: 'kf' })
    expect(context().selection).toEqual({ itemIds: ['text-1'], keyframeId: undefined })
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['block-2'], keyframeId: 'kf' })
    expect(context().selection).toEqual({ itemIds: ['block-2'], keyframeId: 'kf' })
  })

  it('selects any id of a document without stories, as before', () => {
    const { stories: _stories, ...before } = storyScene()
    started({ ...before, items: [] })
    actor!.send({ type: 'SELECT_ITEM', itemIds: ['anything'] })
    expect(context().selection.itemIds).toEqual(['anything'])
  })

  it('announces the switch like a commit, so that the editing circuits read the new story', () => {
    started(storyScene())
    const announced: string[] = []
    actor!.on('sceneCommitted', () => announced.push('committed'))
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    expect(announced).toEqual(['committed'])
  })

  it('keeps the edited story through an Undo or Redo, and falls back when it no longer exists', () => {
    started(storyScene())
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    actor!.send({ type: 'RESTORE_DOCUMENT', scene: storyScene(), selection: { itemIds: [] } })
    expect(context().editedStoryId).toBe('story-2')

    const withoutStory2: EditorScene = { ...storyScene(), stories: { 'story-1': storyScene().stories!['story-1']! }, items: storyScene().items.filter((item) => item.storyId !== 'story-2' && item.id !== 'block-2' && item.id !== 'empty-block') }
    actor!.send({ type: 'RESTORE_DOCUMENT', scene: withoutStory2, selection: { itemIds: [] } })
    expect(context().editedStoryId).toBe('story-1')
  })

  it('keeps the edited story when the same document is loaded again', () => {
    started(storyScene())
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    actor!.send({ type: 'SCENE_LOADED', scene: storyScene() })
    expect(context().editedStoryId).toBe('story-2')
  })
})

describe('controller — a story stays where it is when its frame is resized', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  afterEach(() => { actor?.stop(); actor = undefined })

  /** The fixture, with the layout edited and the decor of `block-1` as a frame at (10, 10), 40 × 20. */
  function started(): EditorScene {
    const scene = storyScene()
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: { ...scene, decors: { ...scene.decors, decor: { id: 'decor', offset: { translate: { x: 10, y: 10 }, width: 40, height: 20 } } } } })
    actor.send({ type: 'EDITED_STORY_SET', storyId: 'scene-layout' })
    return scene
  }
  const frame = (patch: Record<string, unknown>) => actor!.send({ type: 'RUN_COMMAND', command: { name: 'setDecor', args: { decorId: 'decor', patch: { offset: patch } } } })
  const offset = () => actor!.getSnapshot().context.scene!.decors.decor!.contentOffset

  it('offsets the story by what the resize takes from the center of its frame, and not when the frame only moves', () => {
    started()
    frame({ translate: { x: 30, y: 10 }, width: 40, height: 20 })
    expect(actor!.getSnapshot().context.failure).toBeNull()
    expect(offset()).toBeUndefined()

    frame({ translate: { x: 20, y: 10 }, width: 50, height: 20 })
    expect(actor!.getSnapshot().context.failure).toBeNull()
    // The center went from 50 to 45: the story, which stays, lies 5 to the right of it.
    expect(offset()).toEqual({ x: 5, y: 0 })
  })
})

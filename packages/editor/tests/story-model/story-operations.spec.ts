/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { EditorScene } from '../../src/app/commands/types'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { buildSceneDocV2 } from '../../src/builder-v2'
import { canAttachStory } from '../../src/story-model/story-commands'
import { validateStories } from '../../src/story-model/story-validation'
import { item, storyScene } from './story-scene-fixture'

describe('story operations, through the real controller and actions facade', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy?.(); actor?.stop(); actor = actions = undefined })

  /** The real controller and facade on a document. */
  function started(scene: EditorScene) {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene })
    actions = new EditorActionsFacade(actor)
    return actions
  }
  const context = () => actor!.getSnapshot().context
  const scene = () => context().scene!

  it('creates an empty story, held by no block, with the fine root grid', () => {
    const facade = started(storyScene())
    const storyId = facade.createStory('Nouvelle story')
    expect(scene().stories![storyId]).toMatchObject({ id: storyId, label: 'Nouvelle story', rootCapsule: { grid: { rows: 90, cols: 160 } } })
    expect(scene().items.some((entry) => entry.storyBlock?.storyId === storyId)).toBe(false)
    expect(context().editedStoryId).toBe('story-1')
    expect(validateStories(scene())).toEqual([])
  })

  it('refuses a story on a document without stories, and a second story with the same id', () => {
    const { stories: _stories, ...before } = storyScene()
    started({ ...before, items: [] })
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'createStory', args: { storyId: 'x', label: 'x' } } })
    expect(context().failure?.commandName).toBe('createStory')

    started(storyScene())
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'createStory', args: { storyId: 'story-2', label: 'again' } } })
    expect(context().failure?.commandName).toBe('createStory')
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'createStory', args: { storyId: 'scene-layout', label: 'layout' } } })
    expect(context().failure).not.toBeNull()
  })

  it('creates a story block in the edited story, born empty, in one step of history', () => {
    const facade = started(storyScene())
    const before = scene()
    facade.createItem({ type: 'story', geometry: {}, introTimeMs: 0 })
    const block = scene().items.find((entry) => !before.items.some((known) => known.id === entry.id))!
    expect(block).toMatchObject({ type: 'story', parentId: null, storyId: 'story-1', contentId: null, storyBlock: { storyId: null } })
    expect(validateStories(scene())).toEqual([])

    facade.undo()
    expect(scene().items.some((entry) => entry.id === block.id)).toBe(false)
  })

  it('attaches a story to a block and detaches it, leaving the story in the document', () => {
    const facade = started(storyScene())
    const storyId = facade.createStory('Extra')
    // `empty-block` belongs to story 2, which is not the edited story: the link is a document command.
    facade.attachStory('empty-block', storyId)
    expect(scene().items.find((entry) => entry.id === 'empty-block')!.storyBlock).toEqual({ storyId })
    facade.detachStory('empty-block')
    expect(scene().items.find((entry) => entry.id === 'empty-block')!.storyBlock).toEqual({ storyId: null })
    expect(scene().stories![storyId]).toBeDefined()
  })

  it('reaches a block of another story than the edited one, in one step of history', () => {
    const facade = started(storyScene())
    const storyId = facade.createStory('Extra')
    const edited = context().editedStoryId
    facade.attachStory('empty-block', storyId)
    expect(context().failure).toBeNull()
    expect(context().editedStoryId).toBe(edited)
    expect(scene().items.find((entry) => entry.id === 'empty-block')!.storyBlock).toEqual({ storyId })
    facade.undo()
    expect(scene().items.find((entry) => entry.id === 'empty-block')!.storyBlock).toEqual({ storyId: null })
  })

  it('refuses a block that the document does not hold', () => {
    started(storyScene())
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'attachStory', args: { blockId: 'nowhere-block', storyId: 'story-2' } } })
    expect(context().failure).toMatchObject({ commandName: 'attachStory' })
    expect(context().failure!.message).toContain("no item 'nowhere-block'")
  })

  it('refuses to attach a story that does not exist', () => {
    started(storyScene())
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'attachStory', args: { blockId: 'block-2', storyId: 'nowhere' } } })
    expect(context().failure).toMatchObject({ commandName: 'attachStory' })
    expect(context().failure!.message).toContain('story absente')
  })

  it('refuses to attach a story that would end up holding itself, and keeps the document', () => {
    started(storyScene())
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    const before = scene()
    // `empty-block` is in story 2; holding story 1 (which holds story 2 through `block-2`) closes a loop.
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'attachStory', args: { blockId: 'empty-block', storyId: 'story-1' } } })
    expect(context().failure!.message).toContain('propres descendants')
    expect(scene()).toBe(before)
  })

  it('tells beforehand whether a block may hold a story, without touching the document', () => {
    const document = storyScene()
    // `empty-block` is in story 2, which story 1 shows through `block-2`: holding story 1 closes a loop.
    expect(canAttachStory(document, 'empty-block', 'story-1')).toBe(false)
    expect(canAttachStory(document, 'empty-block', 'nowhere')).toBe(false)
    expect(canAttachStory(document, 'empty-block', 'story-2')).toBe(false)
    expect(canAttachStory(document, 'block-2', 'story-2')).toBe(true)
  })

  it('refuses to attach an item that is no story block', () => {
    started(storyScene())
    actor!.send({ type: 'RUN_COMMAND', command: { name: 'attachStory', args: { blockId: 'text-1', storyId: 'story-2' } } })
    expect(context().failure!.message).toContain('is not a story block')
  })

  it('undoes and redoes a story creation', () => {
    const facade = started(storyScene())
    const storyId = facade.createStory('Annulable')
    facade.undo()
    expect(scene().stories![storyId]).toBeUndefined()
    facade.redo()
    expect(scene().stories![storyId]).toBeDefined()
  })

  describe('duplicating a story', () => {
    /** A scene whose story 1 owns a capsule with a zone, a decor shared by two keyframes and a root zone. */
    function richScene(): EditorScene {
      const base = storyScene()
      const surfaces = { landscape: { row: 1, col: 1, rowSpan: 1, colSpan: 1 }, portrait: { row: 1, col: 1, rowSpan: 1, colSpan: 1 } }
      return {
        ...base,
        items: [
          ...base.items.map((entry) => entry.id === 'text-1' ? { ...entry, keyframes: [{ id: 'kf-a', timeMs: 0, channel: 'pose' as const, decorId: 'shared' }, { id: 'kf-b', timeMs: 1000, channel: 'pose' as const, decorId: 'shared' }] } : entry),
          item({ id: 'capsule', type: 'capsule', storyId: 'story-1', order: 'c', capsule: { kind: 'grille', distribution: { mode: 'sequential' } } }),
          item({ id: 'in-capsule', type: 'text', parentId: 'capsule', order: 'a', contentId: 'content', initialDecorId: 'zoned' }),
        ],
        decors: { ...base.decors, shared: { id: 'shared' }, zoned: { id: 'zoned', zoneId: 'capsule-zone' } },
        zones: {
          'root-zone': { id: 'root-zone', capsuleId: null, storyId: 'story-1', name: 'z-01', surfaces },
          'capsule-zone': { id: 'capsule-zone', capsuleId: 'capsule', name: 'z-01', surfaces },
        },
      }
    }

    it('copies the items, decors, contents and zones with new ids, shared by nobody', () => {
      const facade = started(richScene())
      const copyId = facade.duplicateStory('story-1')!
      expect(scene().stories![copyId]).toMatchObject({ label: 'Story 1 (copie)' })
      expect(validateStories(scene())).toEqual([])

      const original = scene().items.filter((entry) => ['text-1', 'block-2', 'capsule', 'in-capsule'].includes(entry.id))
      const copies = scene().items.filter((entry) => !richScene().items.some((known) => known.id === entry.id))
      expect(copies).toHaveLength(original.length)
      const roots = copies.filter((entry) => entry.parentId === null)
      expect(roots.map((entry) => entry.storyId)).toEqual([copyId, copyId, copyId])
      expect(copies.filter((entry) => entry.parentId !== null)[0]!.parentId).toBe(copies.find((entry) => entry.type === 'capsule')!.id)

      const decorsOf = (entries: typeof copies) => new Set(entries.flatMap((entry) => [entry.initialDecorId, ...entry.keyframes.map((keyframe) => keyframe.decorId)]))
      expect([...decorsOf(copies)].filter((id) => decorsOf(original).has(id))).toEqual([])
      expect(copies.map((entry) => entry.contentId).filter((id) => id !== null && id === 'content')).toEqual([])
      // Two keyframes that shared a decor still share a single decor in the copy.
      const copiedText = copies.find((entry) => entry.keyframes.length === 2)!
      expect(copiedText.keyframes[0]!.decorId).toBe(copiedText.keyframes[1]!.decorId)
    })

    it('copies the zones and points the decors of the copy at them', () => {
      const facade = started(richScene())
      const copyId = facade.duplicateStory('story-1')!
      const zones = Object.values(scene().zones)
      expect(zones).toHaveLength(4)
      expect(zones.filter((zone) => zone.storyId === copyId)).toHaveLength(1)
      const copiedCapsule = scene().items.find((entry) => entry.type === 'capsule' && entry.id !== 'capsule')!
      const copiedZone = zones.find((zone) => zone.capsuleId === copiedCapsule.id)!
      const copiedChild = scene().items.find((entry) => entry.parentId === copiedCapsule.id)!
      expect(scene().decors[copiedChild.initialDecorId]!.zoneId).toBe(copiedZone.id)
    })

    it('leaves the original untouched when the copy is edited', () => {
      const facade = started(richScene())
      const copyId = facade.duplicateStory('story-1')!
      facade.setEditedStory(copyId)
      const copiedText = scene().items.find((entry) => entry.storyId === copyId && entry.keyframes.length === 2)!
      actor!.send({ type: 'RUN_COMMAND', command: { name: 'setDecor', args: { decorId: copiedText.initialDecorId, patch: { style: { color: 'red' } } } } })
      expect(scene().decors[copiedText.initialDecorId]!.style).toEqual({ color: 'red' })
      expect(scene().decors['decor']).toEqual({ id: 'decor' })
    })

    it('builds both stories side by side, in two blocks, without a collision', () => {
      const facade = started(richScene())
      const copyId = facade.duplicateStory('story-1')!
      facade.setEditedStory('scene-layout')
      facade.createItem({ type: 'story', geometry: {}, introTimeMs: 0 })
      const block = scene().items.find((entry) => entry.type === 'story' && entry.storyBlock?.storyId === null && entry.storyId === 'scene-layout')!
      facade.attachStory(block.id, copyId)
      const result = buildSceneDocV2(scene())
      if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
      const ids = Object.values(result.sceneDoc.stories).flatMap((story) => story.persos.map((perso) => perso.id))
      expect(new Set(ids).size).toBe(ids.length)
      // The copy keeps the block that holds story 2: story 2 is now held twice, and shown once by each block.
      expect(Object.keys(result.sceneDoc.stories)).toEqual(expect.arrayContaining(['story-main', 'story-1', 'story-2', copyId, `story-2--1`]))
    })

    it('refuses a story that does not exist, and returns no id for it', () => {
      const facade = started(storyScene())
      expect(facade.duplicateStory('nowhere')).toBeNull()
      actor!.send({ type: 'RUN_COMMAND', command: { name: 'duplicateStory', args: { storyId: 'nowhere', newStoryId: 'x', label: 'x' } } })
      expect(context().failure?.commandName).toBe('duplicateStory')
    })
  })
})

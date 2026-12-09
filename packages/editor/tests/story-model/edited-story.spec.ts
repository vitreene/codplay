import { describe, expect, it } from 'vitest'
import type { EditorScene } from '../../src/app/commands/types'
import { runCommand } from '../../src/app/commands/facade'
import { defaultEditedStoryId, editedScene, hasStory, mergeEditedScene } from '../../src/story-model/edited-story'
import { validateStories } from '../../src/story-model/story-validation'
import { item, storyScene } from './story-scene-fixture'

const grille = { kind: 'grille' as const, distribution: { mode: 'sequential' as const } }
const FINE_GRID = { kind: 'card' as const, distribution: { mode: 'stagger' as const, staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 90, cols: 160 } }

/** The fixture with a capsule in story 1, and a fine-grid root for the layout. */
function scene(): EditorScene {
  const base = storyScene()
  return {
    ...base,
    rootCapsule: FINE_GRID,
    items: [...base.items, item({ id: 'capsule', type: 'capsule', storyId: 'story-1', order: 'c', capsule: grille })],
  }
}

/** Runs one document command on the edited story, as the controller does, and folds the result back. */
function edit(document: EditorScene, storyId: string, command: Parameters<typeof runCommand>[1]): EditorScene {
  const view = editedScene(document, storyId)
  return mergeEditedScene(document, storyId, view, runCommand(view, command))
}

describe('editedScene', () => {
  it('is the document itself without stories, or when no story is edited', () => {
    const { stories: _stories, ...before } = scene()
    expect(editedScene(before, 'story-1')).toBe(before)
    const document = scene()
    expect(editedScene(document, null)).toBe(document)
  })

  it('is the view of the story, the same object each time', () => {
    const document = scene()
    const view = editedScene(document, 'story-1')
    expect(view.items.map((entry) => entry.id)).toEqual(['text-1', 'block-2', 'capsule'])
    expect(editedScene(document, 'story-1')).toBe(view)
    expect(editedScene(document, 'scene-layout').items.map((entry) => entry.id)).toEqual(['block-1'])
  })

  it('names the first content story as the default, the layout without any, and none without stories', () => {
    expect(defaultEditedStoryId(scene())).toBe('story-1')
    expect(defaultEditedStoryId({ ...scene(), stories: {}, items: [] })).toBe('scene-layout')
    const { stories: _stories, ...before } = scene()
    expect(defaultEditedStoryId(before)).toBeNull()
    expect([hasStory(scene(), 'story-2'), hasStory(scene(), 'scene-layout'), hasStory(scene(), 'nowhere')]).toEqual([true, true, false])
  })
})

describe('commands run on the edited story', () => {
  it('give a new first-level item to the edited story, and touch nothing else', () => {
    const document = scene()
    const after = edit(document, 'story-1', { name: 'createItem', args: { itemId: 'new', geometry: { width: 10, height: 10 } } })
    expect(after.items.find((entry) => entry.id === 'new')).toMatchObject({ parentId: null, storyId: 'story-1' })
    for (const id of ['block-1', 'text-2', 'empty-block']) {
      expect(after.items.find((entry) => entry.id === id)).toBe(document.items.find((entry) => entry.id === id))
    }
    expect(validateStories(after)).toEqual([])
  })

  it('order a new item among the siblings of its story only', () => {
    const after = edit(scene(), 'story-1', { name: 'createItem', args: { itemId: 'new', geometry: { width: 10, height: 10 } } })
    // `story-2` and the layout also use the key `a`: the order keys are per story.
    const keys = after.items.filter((entry) => entry.storyId === 'story-1').map((entry) => entry.order)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('keep the other stories in place and in order, and remove only what the edit removed', () => {
    const document = scene()
    const after = edit(document, 'story-1', { name: 'deleteItem', args: { itemId: 'text-1' } })
    expect(after.items.map((entry) => entry.id)).toEqual(document.items.map((entry) => entry.id).filter((id) => id !== 'text-1'))
    expect(after.stories).toBe(document.stories)
  })

  it('remove the story of an item that moves into a capsule, and give it back when it leaves', () => {
    const into = edit(scene(), 'story-1', { name: 'attachItem', args: { itemId: 'text-1', parentId: 'capsule' } })
    expect(into.items.find((entry) => entry.id === 'text-1')).not.toHaveProperty('storyId')
    expect(validateStories(into)).toEqual([])
    const out = edit(into, 'story-1', { name: 'attachItem', args: { itemId: 'text-1', parentId: null } })
    expect(out.items.find((entry) => entry.id === 'text-1')).toMatchObject({ parentId: null, storyId: 'story-1' })
    expect(validateStories(out)).toEqual([])
  })

  it('return the same document when the edit changes nothing', () => {
    const document = scene()
    const view = editedScene(document, 'story-1')
    expect(mergeEditedScene(document, 'story-1', view, view)).toBe(document)
  })
})

describe('root settings and root zones follow the edited story', () => {
  it('write the placement mode of a content story in the story, not in the layout', () => {
    const document = scene()
    const after = edit(document, 'story-1', { name: 'setRootPlacementMode', args: { mode: 'fine-grid' } })
    expect(after.stories!['story-1']!.rootCapsule?.grid).toEqual({ rows: 90, cols: 160 })
    expect(after.rootCapsule).toBe(document.rootCapsule)
    expect(after.stories!['story-2']).toBe(document.stories!['story-2'])
  })

  it('write the placement mode of the layout in the scene', () => {
    const document = scene()
    const after = edit(document, 'scene-layout', { name: 'setRootPlacementMode', args: { mode: 'transform' } })
    expect(after.rootCapsule?.grid).toEqual({ rows: 1, cols: 1 })
    expect(after.stories).toBe(document.stories)
  })

  it('give a root zone created in a story to that story', () => {
    const inFineGrid = edit(scene(), 'story-1', { name: 'setRootPlacementMode', args: { mode: 'fine-grid' } })
    const after = edit(inFineGrid, 'story-1', { name: 'createRootZone', args: { zoneId: 'z', area: { row: 1, col: 1, rowSpan: 2, colSpan: 2 } } })
    expect(after.zones['z']).toMatchObject({ capsuleId: null, storyId: 'story-1' })
    expect(validateStories(after)).toEqual([])
  })
})

describe('what a story edit must not lose', () => {
  it('keeps the decors and contents that the other stories and the layout still use', () => {
    const document = scene()
    const view = editedScene(document, 'story-1')
    // An edit that drops every decor and content it no longer sees in use, as a cleanup of orphans would.
    const after: EditorScene = { ...view, decors: {}, contents: {}, items: view.items.filter((entry) => entry.id !== 'text-1') }
    const merged = mergeEditedScene(document, 'story-1', view, after)
    expect(Object.keys(merged.decors)).toEqual(['decor'])
    expect(Object.keys(merged.contents)).toEqual(['content'])
  })

  it('leaves the duration of the scene alone when a story view says another', () => {
    const document = scene()
    const view = editedScene(document, 'story-1')
    const after: EditorScene = { ...view, meta: { ...view.meta, durationMs: 123, title: 'Renommée' } }
    const merged = mergeEditedScene(document, 'story-1', view, after)
    expect(merged.meta.durationMs).toBe(document.meta.durationMs)
    expect(merged.meta.title).toBe('Renommée')
  })
})

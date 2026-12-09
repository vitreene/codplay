import { describe, expect, it } from 'vitest'
import type { EditorScene } from '../../src/app/commands/types'
import { storyOfItem, validateStories } from '../../src/story-model/story-validation'
import { item, storyScene } from './story-scene-fixture'

/** The scene with one item replaced, to break exactly one rule. */
function withItem(scene: EditorScene, id: string, change: Partial<EditorScene['items'][number]>): EditorScene {
  return { ...scene, items: scene.items.map((candidate) => (candidate.id === id ? { ...candidate, ...change } : candidate)) }
}

describe('validateStories', () => {
  it('accepts a scene of nested stories', () => {
    expect(validateStories(storyScene())).toEqual([])
  })

  it('has nothing to check in a scene of the model before stories', () => {
    const { stories: _stories, ...before } = storyScene()
    expect(validateStories({ ...before, items: [item({ id: 'text', type: 'text' })] })).toEqual([])
  })

  it('refuses a first-level item that names no existing story, and a deeper item that names one', () => {
    expect(validateStories(withItem(storyScene(), 'text-1', { storyId: 'nowhere' }))).toHaveLength(1)
    expect(validateStories(withItem(storyScene(), 'text-1', { storyId: undefined }))).toHaveLength(1)
    const nested = { ...storyScene(), items: [...storyScene().items, item({ id: 'deep', type: 'text', parentId: 'text-1', storyId: 'story-1' })] }
    expect(validateStories(nested)).toHaveLength(1)
  })

  it('admits only story blocks and the master video at the root of the layout', () => {
    expect(validateStories(withItem(storyScene(), 'text-1', { storyId: 'scene-layout' }))).toEqual([
      expect.stringContaining('Seuls des blocs story'),
    ])
    const master: EditorScene = {
      ...storyScene(),
      masterItemId: 'video',
      items: [...storyScene().items, item({ id: 'video', type: 'video', storyId: 'scene-layout', order: 'c' })],
    }
    expect(validateStories(master)).toEqual([])
    expect(validateStories({ ...master, masterItemId: undefined })).toHaveLength(1)
  })

  it('ties the block definition to the story type, and the attached story to an existing one', () => {
    expect(validateStories(withItem(storyScene(), 'block-1', { storyBlock: undefined }))).toHaveLength(1)
    expect(validateStories(withItem(storyScene(), 'text-1', { storyBlock: { storyId: null } }))).toHaveLength(1)
    expect(validateStories(withItem(storyScene(), 'block-1', { storyBlock: { storyId: 'nowhere' } }))).toHaveLength(1)
    // The layout is no content story: it cannot be attached (it is also its own ancestor).
    expect(validateStories(withItem(storyScene(), 'block-1', { storyBlock: { storyId: 'scene-layout' } })))
      .toContainEqual(expect.stringContaining('story absente'))
  })

  it('refuses a story attached to one of its own descendants, but allows one story in two blocks', () => {
    expect(validateStories(withItem(storyScene(), 'empty-block', { storyBlock: { storyId: 'story-1' } }))).toEqual([
      expect.stringContaining('attachée à l\'un de ses propres descendants'),
    ])
    const twice: EditorScene = {
      ...storyScene(),
      items: [...storyScene().items, item({ id: 'block-again', type: 'story', storyId: 'scene-layout', order: 'b', storyBlock: { storyId: 'story-2' } })],
    }
    expect(validateStories(twice)).toEqual([])
  })

  it('gives a root zone its story, and no story to a capsule zone', () => {
    const zone = { id: 'z', name: 'z', surfaces: { landscape: { row: 1, col: 1, rowSpan: 1, colSpan: 1 }, portrait: { row: 1, col: 1, rowSpan: 1, colSpan: 1 } } }
    const base = storyScene()
    expect(validateStories({ ...base, zones: { z: { ...zone, capsuleId: null, storyId: 'story-1' } } })).toEqual([])
    expect(validateStories({ ...base, zones: { z: { ...zone, capsuleId: null } } })).toHaveLength(1)
    expect(validateStories({ ...base, zones: { z: { ...zone, capsuleId: 'text-1', storyId: 'story-1' } } })).toHaveLength(1)
  })

  it('refuses an inconsistent story key and the reserved layout id', () => {
    expect(validateStories({ ...storyScene(), stories: { 'story-1': { id: 'other', label: 'x' } } }).length).toBeGreaterThan(0)
    expect(validateStories({ ...storyScene(), stories: { 'scene-layout': { id: 'scene-layout', label: 'x' } } })[0]).toContain('réservé')
  })
})

describe('storyOfItem', () => {
  it('reads the story of the first-level ancestor', () => {
    const scene = { ...storyScene(), items: [...storyScene().items, item({ id: 'deep', type: 'text', parentId: 'text-2' })] }
    expect(storyOfItem(scene, 'block-1')).toBe('scene-layout')
    expect(storyOfItem(scene, 'text-2')).toBe('story-2')
    expect(storyOfItem(scene, 'deep')).toBe('story-2')
    expect(storyOfItem(scene, 'missing')).toBeNull()
  })
})

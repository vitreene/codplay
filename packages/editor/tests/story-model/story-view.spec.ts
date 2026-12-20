import { describe, expect, it } from 'vitest'
import type { EditorScene } from '../../src/app/commands/types'
import { itemStoryIds, storyBlocksOf, storyView } from '../../src/story-model/story-view'
import { item, storyScene } from './story-scene-fixture'

const surfaces = { landscape: { row: 1, col: 1, rowSpan: 1, colSpan: 1 }, portrait: { row: 1, col: 1, rowSpan: 1, colSpan: 1 } }
const grid = { kind: 'grille' as const, distribution: { mode: 'sequential' as const } }

/** The fixture with a capsule in story 1, a zone of its own and a root zone per story. */
function richScene(): EditorScene {
  const base = storyScene()
  return {
    ...base,
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 } },
    stories: { ...base.stories, 'story-1': { id: 'story-1', label: 'Story 1', rootCapsule: grid } },
    items: [...base.items, item({ id: 'capsule', type: 'capsule', storyId: 'story-1', order: 'c', capsule: grid }), item({ id: 'in-capsule', type: 'text', parentId: 'capsule', contentId: 'content' })],
    zones: {
      'root-1': { id: 'root-1', capsuleId: null, storyId: 'story-1', name: 'z-01', surfaces },
      'root-2': { id: 'root-2', capsuleId: null, storyId: 'story-2', name: 'z-01', surfaces },
      'capsule-zone': { id: 'capsule-zone', capsuleId: 'capsule', name: 'z-01', surfaces },
    },
  }
}

describe('storyView', () => {
  it('keeps the items of one story, descendants included, and nothing of the others', () => {
    const scene = richScene()
    expect(storyView(scene, 'scene-layout', 5000).items.map((entry) => entry.id)).toEqual(['block-1'])
    expect(storyView(scene, 'story-1', 5000).items.map((entry) => entry.id)).toEqual(['text-1', 'block-2', 'capsule', 'in-capsule'])
    expect(storyView(scene, 'story-2', 5000).items.map((entry) => entry.id)).toEqual(['text-2', 'empty-block'])
  })

  it('gives the master track to the layout alone: a story counts from its own zero', () => {
    const scene: EditorScene = { ...richScene(), masterTrack: { ranges: [{ id: 'range-1', mediaId: 'media-1', source: '/api/media/media-1.mp3', startMs: 0, durationMs: 5000 }] } }
    expect(storyView(scene, 'scene-layout', 5000).masterTrack).toEqual(scene.masterTrack)
    expect(storyView(scene, 'story-1', 5000)).not.toHaveProperty('masterTrack')
    expect(storyView(scene, 'story-2', 5000)).not.toHaveProperty('masterTrack')
  })

  it('takes the root zones of its story and the zones of its own capsules', () => {
    const scene = richScene()
    expect(Object.keys(storyView(scene, 'story-1', 5000).zones).sort()).toEqual(['capsule-zone', 'root-1'])
    expect(Object.keys(storyView(scene, 'story-2', 5000).zones)).toEqual(['root-2'])
    expect(Object.keys(storyView(scene, 'scene-layout', 5000).zones)).toEqual([])
  })

  it('reads the root settings of its story: the layout\'s are the scene\'s, a story\'s are its own', () => {
    const scene = richScene()
    expect(storyView(scene, 'scene-layout', 5000).rootCapsule).toBe(scene.rootCapsule)
    expect(storyView(scene, 'story-1', 5000).rootCapsule).toBe(scene.stories!['story-1']!.rootCapsule)
    expect(storyView(scene, 'story-2', 5000).rootCapsule).toBeUndefined()
  })

  it('carries the root decor of the layout only, and the duration it is given', () => {
    const scene = richScene()
    expect(storyView(scene, 'scene-layout', 5000).rootDecorId).toBe('decor')
    expect(storyView(scene, 'story-1', 2500).rootDecorId).toBeUndefined()
    expect(storyView(scene, 'story-1', 2500).meta.durationMs).toBe(2500)
    expect(storyView(scene, 'story-1', 2500).stories).toBeUndefined()
  })

  it('shares the contents and the decors, and returns one object per scene, story and duration', () => {
    const scene = richScene()
    expect(storyView(scene, 'story-1', 5000).contents).toBe(scene.contents)
    expect(storyView(scene, 'story-1', 5000)).toBe(storyView(scene, 'story-1', 5000))
    expect(storyView(scene, 'story-1', 5000)).not.toBe(storyView(scene, 'story-1', 4000))
  })
})

describe('itemStoryIds and storyBlocksOf', () => {
  it('names the story of every item through its first-level ancestor', () => {
    const owners = itemStoryIds(richScene())
    expect(owners.get('block-1')).toBe('scene-layout')
    expect(owners.get('in-capsule')).toBe('story-1')
    expect(owners.get('empty-block')).toBe('story-2')
  })

  it('lists the story blocks with the story they hold', () => {
    expect(storyBlocksOf(storyScene().items).map(({ block, storyId }) => [block.id, storyId])).toEqual([
      ['block-1', 'story-1'], ['block-2', 'story-2'], ['empty-block', null],
    ])
  })
})

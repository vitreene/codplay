import { describe, expect, it } from 'vitest'
import { storyGraphOf } from '../../src/app/story-graph/story-graph-data'
import type { EditorScene } from '../../src/app/commands/types'
import { endReferenceOf } from '../../src/story-model/time-references'
import { item, storyScene } from '../story-model/story-scene-fixture'

describe('the graph of a scene', () => {
  it('shows each story as a node, with a port for each block of the story, and not the layout', () => {
    const graph = storyGraphOf(storyScene())
    expect(graph.stories.map((story) => [story.id, story.blocks.map((block) => block.id)])).toEqual([
      ['story-1', ['block-2']],
      ['story-2', ['empty-block']],
    ])
    expect(graph.stories.map((story) => story.label)).toEqual(['Story 1', 'Story 2'])
  })

  it('links each block of a story to the story it shows, a block that shows none has no link, and the layout has none', () => {
    const graph = storyGraphOf(storyScene())
    expect(graph.links).toEqual([
      { id: 'link-block-2', fromStoryId: 'story-1', blockId: 'block-2', toStoryId: 'story-2' },
    ])
  })

  it('tells the stories that no block shows', () => {
    const scene = storyScene()
    const graph = storyGraphOf({ ...scene, stories: { ...scene.stories, 'story-3': { id: 'story-3', label: 'Story 3' } } })
    expect(graph.stories.map((story) => [story.id, story.unused])).toEqual([['story-1', false], ['story-2', false], ['story-3', true]])
  })

  it('names the blocks of a story by the label the author gave, else by their rank', () => {
    const scene = storyScene()
    const graph = storyGraphOf({
      ...scene,
      items: [
        ...scene.items,
        item({ id: 'block-3', type: 'story', storyId: 'scene-layout', order: 'b', storyBlock: { storyId: null } }),
        item({ id: 'block-4', type: 'story', storyId: 'scene-layout', order: 'c', label: 'Générique', storyBlock: { storyId: 'story-2' } }),
      ],
    })
    expect(graph.stories[0]!.blocks.map((block) => block.label)).toEqual(['Bloc story'])
  })

  it('shows a story held by two blocks with a link from each, and keeps one graph for one document', () => {
    const scene = storyScene()
    const twice = { ...scene, items: [...scene.items, item({ id: 'block-again', type: 'story', storyId: 'story-1', order: 'z', storyBlock: { storyId: 'story-2' } })] }
    const graph = storyGraphOf(twice)
    expect(graph.links.filter((link) => link.toStoryId === 'story-2').map((link) => link.blockId)).toEqual(['block-2', 'block-again'])
    expect(storyGraphOf(twice)).toBe(graph)
  })

  it('is empty for a document without stories', () => {
    const { stories: _stories, ...single } = storyScene()
    expect(storyGraphOf({ ...single, items: [] })).toEqual({ stories: [], links: [], timeLinks: [] })
  })

  it('gives time ports to a story with one instance only, and draws a time link from the intro that applies an end', () => {
    const base = storyScene()
    const bounds = (id: string, intro: number, outro: number) => [
      { id: `${id}-in`, timeMs: intro, channel: 'pose' as const, decorId: 'decor' },
      { id: `${id}-out`, timeMs: outro, channel: 'pose' as const, decorId: 'decor' },
    ]
    const scene: EditorScene = {
      ...base,
      items: [
        ...base.items.filter((entry) => entry.id !== 'block-1' && entry.id !== 'block-2'),
        item({ id: 'block-a', type: 'story', storyId: 'scene-layout', order: 'a', storyBlock: { storyId: 'story-1' }, keyframes: bounds('block-a', 0, 2000) }),
        item({ id: 'block-b', type: 'story', storyId: 'scene-layout', order: 'b', storyBlock: { storyId: 'story-2' }, keyframes: [{ id: 'block-b-in', timeMs: 2000, channel: 'pose', decorId: 'decor', referenceId: endReferenceOf('block-a') }, { id: 'block-b-out', timeMs: 4000, channel: 'pose', decorId: 'decor' }] }),
      ],
    }
    const graph = storyGraphOf(scene)
    expect(graph.stories.map((story) => [story.id, story.timed])).toEqual([['story-1', true], ['story-2', true]])
    expect(graph.timeLinks).toEqual([{ id: 'time-block-b', fromStoryId: 'story-1', toStoryId: 'story-2' }])
    const twice = storyGraphOf({ ...scene, items: [...scene.items, item({ id: 'block-again', type: 'story', storyId: 'scene-layout', order: 'z', storyBlock: { storyId: 'story-1' } })] })
    expect(twice.stories.find((story) => story.id === 'story-1')!.timed).toBe(false)
    expect(twice.timeLinks).toEqual([])
  })

  it('gives no time ports to a story that is the child of a block of another story', () => {
    const graph = storyGraphOf(storyScene())
    expect(graph.stories.map((story) => [story.id, story.timed])).toEqual([['story-1', true], ['story-2', false]])
  })
})

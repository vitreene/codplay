import { describe, expect, it } from 'vitest'
import { storyGraphOf } from '../../src/app/story-graph/story-graph-data'
import { item, storyScene } from '../story-model/story-scene-fixture'

describe('the graph of a scene', () => {
  it('shows the layout and each story as a node, with a port for each block of the story', () => {
    const graph = storyGraphOf(storyScene())
    expect(graph.stories.map((story) => [story.id, story.kind, story.blocks.map((block) => block.id)])).toEqual([
      ['scene-layout', 'layout', ['block-1']],
      ['story-1', 'story', ['block-2']],
      ['story-2', 'story', ['empty-block']],
    ])
    expect(graph.stories.map((story) => story.label)).toEqual(['Layout', 'Story 1', 'Story 2'])
  })

  it('links each block to the story it shows, and a block that shows none has no link', () => {
    const graph = storyGraphOf(storyScene())
    expect(graph.links).toEqual([
      { id: 'link-block-1', fromStoryId: 'scene-layout', blockId: 'block-1', toStoryId: 'story-1' },
      { id: 'link-block-2', fromStoryId: 'story-1', blockId: 'block-2', toStoryId: 'story-2' },
    ])
  })

  it('tells the stories that no block shows', () => {
    const scene = storyScene()
    const graph = storyGraphOf({ ...scene, stories: { ...scene.stories, 'story-3': { id: 'story-3', label: 'Story 3' } } })
    expect(graph.stories.map((story) => [story.id, story.unused])).toEqual([['scene-layout', false], ['story-1', false], ['story-2', false], ['story-3', true]])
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
    expect(graph.stories[0]!.blocks.map((block) => block.label)).toEqual(['Bloc story 1', 'Bloc story 2', 'Générique'])
    expect(graph.stories[1]!.blocks.map((block) => block.label)).toEqual(['Bloc story'])
  })

  it('shows a story held by two blocks with a link from each, and keeps one graph for one document', () => {
    const scene = storyScene()
    const twice = { ...scene, items: [...scene.items, item({ id: 'block-again', type: 'story', storyId: 'scene-layout', order: 'z', storyBlock: { storyId: 'story-1' } })] }
    const graph = storyGraphOf(twice)
    expect(graph.links.filter((link) => link.toStoryId === 'story-1').map((link) => link.blockId)).toEqual(['block-1', 'block-again'])
    expect(storyGraphOf(twice)).toBe(graph)
  })

  it('has only its layout for a document without stories', () => {
    const { stories: _stories, ...single } = storyScene()
    expect(storyGraphOf({ ...single, items: [] })).toEqual({ stories: [{ id: 'scene-layout', label: 'Layout', kind: 'layout', unused: false, blocks: [] }], links: [] })
  })
})

import type { GraphStory, StoryGraphData } from '@codplay/story-graph'
import type { EditorScene } from '../commands/types'
import { LAYOUT_STORY_ID } from '../../story-model/constants'
import { itemStoryIds } from '../../story-model/story-view'

const graphsByScene = new WeakMap<EditorScene, StoryGraphData>()

/** Name of a block in the graph: the one the author gave it, else its rank among the blocks of its story. */
function blockLabel(label: string | undefined, rank: number, count: number): string {
  if (label !== undefined && label.trim() !== '') return label
  return count > 1 ? `Bloc story ${rank + 1}` : 'Bloc story'
}

/**
 * The graph of a scene: the layout and each story as a node, each story block as an output port of the story it is
 * in, and a link from a block to the story it shows. A document without stories has only its layout.
 */
export function storyGraphOf(scene: EditorScene): StoryGraphData {
  const known = graphsByScene.get(scene)
  if (known !== undefined) return known

  const owners = itemStoryIds(scene)
  const blocksOf = (storyId: string) => scene.items
    .filter((item) => item.storyBlock !== undefined && owners.get(item.id) === storyId)
    .sort((left, right) => left.order < right.order ? -1 : left.order > right.order ? 1 : left.id.localeCompare(right.id))
  const shownIds = new Set(scene.items.flatMap((item) => item.storyBlock?.storyId ?? []))

  const stories: GraphStory[] = [
    { id: LAYOUT_STORY_ID, label: 'Layout', kind: 'layout' as const, unused: false },
    ...Object.values(scene.stories ?? {}).map((story) => ({ id: story.id, label: story.label, kind: 'story' as const, unused: !shownIds.has(story.id) })),
  ].map((story) => {
    const blocks = blocksOf(story.id)
    return { ...story, blocks: blocks.map((block, rank) => ({ id: block.id, label: blockLabel(block.label, rank, blocks.length) })) }
  })

  const links = stories.flatMap((story) => blocksOf(story.id).flatMap((block) => block.storyBlock?.storyId == null
    ? []
    : [{ id: `link-${block.id}`, fromStoryId: story.id, blockId: block.id, toStoryId: block.storyBlock.storyId }]))

  const graph = { stories, links }
  graphsByScene.set(scene, graph)
  return graph
}

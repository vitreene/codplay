import type { GraphStory, GraphTimeLink, StoryGraphData } from '@codplay/story-graph'
import type { EditorScene } from '../commands/types'
import { boundKeyframesOf } from '../../scene-bounds/scene-bounds'
import { itemStoryIds } from '../../story-model/story-view'
import { blockOfEndReference, soleInstanceBlock } from '../../story-model/time-references'

const graphsByScene = new WeakMap<EditorScene, StoryGraphData>()

/** Name of a block in the graph: the one the author gave it, else its rank among the blocks of its story. */
function blockLabel(label: string | undefined, rank: number, count: number): string {
  if (label !== undefined && label.trim() !== '') return label
  return count > 1 ? `Bloc story ${rank + 1}` : 'Bloc story'
}

/**
 * The graph of a scene: each story as a node (the layout, the general context of the scene, is not one), each story
 * block of a story as an output port of it, a link from a block to the story it shows (placement), and a time link
 * from the end of a story instance to the start of another, written by the intro of the second block
 * (`referenceId` = `end:<block>`). A document without stories has an empty graph.
 */
export function storyGraphOf(scene: EditorScene): StoryGraphData {
  const known = graphsByScene.get(scene)
  if (known !== undefined) return known

  const owners = itemStoryIds(scene)
  const blocksOf = (storyId: string) => scene.items
    .filter((item) => item.storyBlock !== undefined && owners.get(item.id) === storyId)
    .sort((left, right) => left.order < right.order ? -1 : left.order > right.order ? 1 : left.id.localeCompare(right.id))
  const shownIds = new Set(scene.items.flatMap((item) => item.storyBlock?.storyId ?? []))

  const stories: GraphStory[] = Object.values(scene.stories ?? {}).map((story) => ({ id: story.id, label: story.label, unused: !shownIds.has(story.id) })).map((story) => {
    const blocks = blocksOf(story.id)
    return {
      ...story,
      blocks: blocks.map((block, rank) => ({ id: block.id, label: blockLabel(block.label, rank, blocks.length) })),
      timed: soleInstanceBlock(scene, story.id) !== undefined,
    }
  })
  const timedIds = new Set(stories.filter((story) => story.timed).map((story) => story.id))
  const timeLinks = scene.items.flatMap((block): GraphTimeLink[] => {
    const toStoryId = block.storyBlock?.storyId
    const intro = boundKeyframesOf(block).intro
    const sourceBlockId = intro?.referenceId === undefined ? null : blockOfEndReference(intro.referenceId)
    const fromStoryId = sourceBlockId === null ? undefined : scene.items.find((item) => item.id === sourceBlockId)?.storyBlock?.storyId
    if (toStoryId == null || fromStoryId == null || !timedIds.has(toStoryId) || !timedIds.has(fromStoryId)) return []
    return [{ id: `time-${block.id}`, fromStoryId, toStoryId }]
  })

  // The blocks of the layout are not ports of any node: the layout is not drawn.
  const links = stories.flatMap((story) => blocksOf(story.id).flatMap((block) => block.storyBlock?.storyId == null
    ? []
    : [{ id: `link-${block.id}`, fromStoryId: story.id, blockId: block.id, toStoryId: block.storyBlock.storyId }]))

  const graph = { stories, links, timeLinks }
  graphsByScene.set(scene, graph)
  return graph
}

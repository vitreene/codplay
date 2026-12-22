/**
 * What the graph shows, given by the application that hosts it: a scene as stories joined by the blocks that show
 * them, and by the time links between their instances. The graph reads these values and decides nothing about them.
 */

/** One block of a story: it can show one other story, and has an output port in the graph for it. */
export type GraphBlock = Readonly<{ id: string; label: string }>

/** One story of the scene, as a node. The layout, the general context of the scene, is not a node. */
export type GraphStory = Readonly<{
  id: string
  label: string
  /** True when no block shows the story. */
  unused: boolean
  /** The blocks of this story, each with an output port. */
  blocks: readonly GraphBlock[]
  /**
   * True when exactly one block shows the story: that instance has its time ports, `end` out and `start` in. A story
   * shown by several blocks has several instances, which the graph does not tell apart (first state).
   */
  timed: boolean
}>

/** A link: the block `blockId` of the story `fromStoryId` shows the story `toStoryId`. */
export type GraphLink = Readonly<{ id: string; fromStoryId: string; blockId: string; toStoryId: string }>

/** A time link: the instance of `toStoryId` starts when the instance of `fromStoryId` ends. */
export type GraphTimeLink = Readonly<{ id: string; fromStoryId: string; toStoryId: string }>

/** The whole graph of a scene: the placement of the blocks, and the time links between instances. */
export type StoryGraphData = Readonly<{ stories: readonly GraphStory[]; links: readonly GraphLink[]; timeLinks: readonly GraphTimeLink[] }>

/** Keys of the time ports of a story node: the end of its instance (out), the start of its instance (in). */
export const END_PORT_KEY = 'end'
export const START_PORT_KEY = 'start'

const PORT_PREFIX = 'block-'

/** Key of the output port of a block, in the node of its story. */
export function blockPortKey(blockId: string): string {
  return `${PORT_PREFIX}${blockId}`
}

/** The block an output port belongs to: the inverse of `blockPortKey`. */
export function blockIdOfPort(portKey: string): string {
  return portKey.slice(PORT_PREFIX.length)
}

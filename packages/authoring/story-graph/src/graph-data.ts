/**
 * What the graph shows, given by the application that hosts it: a scene as stories joined by the blocks that show
 * them. The graph reads these values and decides nothing about them.
 */

/** One block of a story: it can show one other story, and has an output port in the graph for it. */
export type GraphBlock = Readonly<{ id: string; label: string }>

/** One story of the scene, as a node. The layout is the frame of the scene: it is shown by no block. */
export type GraphStory = Readonly<{
  id: string
  label: string
  kind: 'layout' | 'story'
  /** True when no block shows the story. */
  unused: boolean
  /** The blocks of this story, each with an output port. */
  blocks: readonly GraphBlock[]
}>

/** A link: the block `blockId` of the story `fromStoryId` shows the story `toStoryId`. */
export type GraphLink = Readonly<{ id: string; fromStoryId: string; blockId: string; toStoryId: string }>

/** The whole graph of a scene. */
export type StoryGraphData = Readonly<{ stories: readonly GraphStory[]; links: readonly GraphLink[] }>

const PORT_PREFIX = 'block-'

/** Key of the output port of a block, in the node of its story. */
export function blockPortKey(blockId: string): string {
  return `${PORT_PREFIX}${blockId}`
}

/** The block an output port belongs to: the inverse of `blockPortKey`. */
export function blockIdOfPort(portKey: string): string {
  return portKey.slice(PORT_PREFIX.length)
}

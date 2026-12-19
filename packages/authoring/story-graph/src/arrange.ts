import type { StoryGraphData } from './graph-data'

/** Where a node is put in the plane of the graph. */
export type GraphPosition = Readonly<{ x: number; y: number }>

/** Width a column takes in the plane (a node is 15 rem wide, a rem being 16 px) and the gap that separates two columns. */
const COLUMN_STEP = 380
/** Height of the header of a node, of one row of blocks, and the gap that separates two nodes of a column. */
const HEADER_HEIGHT = 72
const BLOCK_ROW_HEIGHT = 36
const NODE_GAP = 40

/**
 * Puts every story of the graph in a column: a story is one column right of the story whose block shows it. A story
 * that no story shows (shown by a block of the layout, or by none) is in the first column. The order inside a column is
 * the order of the data. Pure: no measure of the page enters it.
 */
export function arrangeGraph(data: StoryGraphData): ReadonlyMap<string, GraphPosition> {
  const columnOf = new Map<string, number>()
  const unplaced = new Set(data.stories.map((story) => story.id))
  const shown = new Set(data.links.map((link) => link.toStoryId))
  let frontier = data.stories.filter((story) => !shown.has(story.id)).map((story) => story.id)
  for (let column = 0; frontier.length > 0; column += 1) {
    frontier.forEach((id) => { columnOf.set(id, column); unplaced.delete(id) })
    const next = new Set(data.links.filter((link) => frontier.includes(link.fromStoryId) && unplaced.has(link.toStoryId)).map((link) => link.toStoryId))
    frontier = [...next]
  }
  // What only a cycle of stories shows is reached from no first column: it starts the first one too.
  for (const id of unplaced) columnOf.set(id, 0)

  const heights = new Map<number, number>()
  return new Map(data.stories.map((story) => {
    const column = columnOf.get(story.id)!
    const y = heights.get(column) ?? 0
    heights.set(column, y + HEADER_HEIGHT + Math.max(1, story.blocks.length) * BLOCK_ROW_HEIGHT + NODE_GAP)
    return [story.id, { x: column * COLUMN_STEP, y }] as const
  }))
}

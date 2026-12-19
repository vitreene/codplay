import { describe, expect, it } from 'vitest'
import { arrangeGraph } from '../src/arrange'
import type { StoryGraphData } from '../src/graph-data'

/** `one` and `two` are shown by blocks of the layout (not a node); `two` has a block that shows `three`; `lone` is shown by none. */
const graph: StoryGraphData = {
  stories: [
    { id: 'one', label: 'Story 1', unused: false, blocks: [], timed: false },
    { id: 'two', label: 'Story 2', unused: false, blocks: [{ id: 'c', label: 'Bloc' }], timed: false },
    { id: 'three', label: 'Story 3', unused: false, blocks: [], timed: false },
    { id: 'lone', label: 'Story 4', unused: true, blocks: [], timed: false },
  ],
  links: [
    { id: 'l3', fromStoryId: 'two', blockId: 'c', toStoryId: 'three' },
  ],
  timeLinks: [],
}

describe('arrangeGraph', () => {
  const positions = arrangeGraph(graph)
  const columnOf = (id: string) => positions.get(id)!.x

  it('puts a story one column right of the story whose block shows it', () => {
    expect(columnOf('one')).toBe(0)
    expect(columnOf('two')).toBe(columnOf('one'))
    expect(columnOf('three')).toBeGreaterThan(columnOf('two'))
  })

  it('stacks the stories of a column in the order of the data, without overlap', () => {
    expect(positions.get('two')!.y).toBeGreaterThan(positions.get('one')!.y)
  })

  it('puts a story that no block shows in the first column, under the others', () => {
    expect(columnOf('lone')).toBe(columnOf('one'))
    expect(positions.get('lone')!.y).toBeGreaterThan(positions.get('two')!.y)
  })

  it('places every story, and none twice', () => {
    expect([...positions.keys()].sort()).toEqual(['lone', 'one', 'three', 'two'])
  })
})

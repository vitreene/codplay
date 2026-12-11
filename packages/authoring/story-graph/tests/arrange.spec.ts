import { describe, expect, it } from 'vitest'
import { arrangeGraph } from '../src/arrange'
import type { StoryGraphData } from '../src/graph-data'

/** A layout whose two blocks show `one` and `two`; `two` has a block that shows `three`; `lone` is shown by none. */
const graph: StoryGraphData = {
  stories: [
    { id: 'layout', label: 'Layout', kind: 'layout', unused: false, blocks: [{ id: 'a', label: 'Bloc 1' }, { id: 'b', label: 'Bloc 2' }] },
    { id: 'one', label: 'Story 1', kind: 'story', unused: false, blocks: [] },
    { id: 'two', label: 'Story 2', kind: 'story', unused: false, blocks: [{ id: 'c', label: 'Bloc' }] },
    { id: 'three', label: 'Story 3', kind: 'story', unused: false, blocks: [] },
    { id: 'lone', label: 'Story 4', kind: 'story', unused: true, blocks: [] },
  ],
  links: [
    { id: 'l1', fromStoryId: 'layout', blockId: 'a', toStoryId: 'one' },
    { id: 'l2', fromStoryId: 'layout', blockId: 'b', toStoryId: 'two' },
    { id: 'l3', fromStoryId: 'two', blockId: 'c', toStoryId: 'three' },
  ],
}

describe('arrangeGraph', () => {
  const positions = arrangeGraph(graph)
  const columnOf = (id: string) => positions.get(id)!.x

  it('puts a story one column right of the story whose block shows it', () => {
    expect(columnOf('layout')).toBe(0)
    expect(columnOf('one')).toBeGreaterThan(columnOf('layout'))
    expect(columnOf('two')).toBe(columnOf('one'))
    expect(columnOf('three')).toBeGreaterThan(columnOf('two'))
  })

  it('stacks the stories of a column in the order of the data, without overlap', () => {
    expect(positions.get('two')!.y).toBeGreaterThan(positions.get('one')!.y)
  })

  it('puts a story that no block shows in the first column, under the stories that are shown', () => {
    expect(columnOf('lone')).toBe(columnOf('one'))
    expect(positions.get('lone')!.y).toBeGreaterThan(positions.get('two')!.y)
  })

  it('places every story, and none twice', () => {
    expect([...positions.keys()].sort()).toEqual(['layout', 'lone', 'one', 'three', 'two'])
  })
})

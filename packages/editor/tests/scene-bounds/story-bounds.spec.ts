import { describe, expect, it } from 'vitest'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { resolveSceneBounds, resolveStoryResolutions } from '../../src/scene-bounds/scene-bounds'
import { item, storyScene } from '../story-model/story-scene-fixture'

/** The bound keyframes of an item: its intro and its outro, locked at the given times. */
function lockedBounds(id: string, introMs: number, outroMs: number): Item['keyframes'] {
  return [
    { id: `${id}-in`, timeMs: introMs, channel: 'pose', decorId: 'decor' },
    { id: `${id}-out`, timeMs: outroMs, channel: 'pose', decorId: 'decor' },
  ]
}

/** The fixture whose blocks have locked bounds: block-1 from 2 s to 4 s, block-2 (in story 1) from 0.5 s to 1.5 s. */
function boundedScene(): EditorScene {
  const base = storyScene()
  return {
    ...base,
    items: base.items.map((entry) => entry.id === 'block-1'
      ? { ...entry, keyframes: lockedBounds('block-1', 2000, 4000) }
      : entry.id === 'block-2' ? { ...entry, keyframes: lockedBounds('block-2', 500, 1500) } : entry),
  }
}

describe('resolveStoryResolutions', () => {
  it('resolves the layout, then each story from the bounds of its block', () => {
    const resolutions = resolveStoryResolutions(boundedScene())
    expect(resolutions.map((resolution) => [resolution.storyId, resolution.blockId, resolution.parentStoryId])).toEqual([
      ['scene-layout', null, null], ['story-1', 'block-1', 'scene-layout'], ['story-2', 'block-2', 'story-1'],
    ])
  })

  it('makes the intro of a block the zero of its story and its length the duration of the story', () => {
    const [layout, story1, story2] = resolveStoryResolutions(boundedScene())
    expect([layout!.startMs, layout!.view.meta.durationMs]).toEqual([0, 5000])
    expect([story1!.startMs, story1!.view.meta.durationMs]).toEqual([2000, 2000])
    // The nested block starts 0.5 s into story 1, which itself starts at 2 s of the scene.
    expect([story2!.startMs, story2!.view.meta.durationMs]).toEqual([2500, 1000])
  })

  it('lets a story its block leaves implicit last the whole scene', () => {
    const [, story1] = resolveStoryResolutions(storyScene())
    expect([story1!.startMs, story1!.view.meta.durationMs]).toEqual([0, 5000])
  })

  it('still resolves a story no block holds, over the scene duration', () => {
    const base = storyScene()
    const detached: EditorScene = { ...base, items: base.items.map((entry) => entry.id === 'block-1' ? { ...entry, storyBlock: { storyId: null } } : entry) }
    const resolutions = resolveStoryResolutions(detached)
    expect(resolutions.map((resolution) => resolution.storyId)).toEqual(['scene-layout', 'story-1', 'story-2'])
    expect(resolutions[1]).toMatchObject({ blockId: null, parentStoryId: null, startMs: 0 })
    expect(resolutions[1]!.view.meta.durationMs).toBe(5000)
  })

  it('takes the first block that holds a story as its container', () => {
    const base = storyScene()
    const twice: EditorScene = { ...base, items: [...base.items, item({ id: 'block-again', type: 'story', storyId: 'scene-layout', order: 'b', storyBlock: { storyId: 'story-1' } })] }
    expect(resolveStoryResolutions(twice).filter((resolution) => resolution.storyId === 'story-1')).toHaveLength(1)
  })
})

describe('resolveSceneBounds on a document with stories', () => {
  it('reads the bounds of every story in one union, in the local time of each story', () => {
    const bounds = resolveSceneBounds(boundedScene())
    expect([bounds.nodes.get('block-1')!.intro.timeMs, bounds.nodes.get('block-1')!.outro.timeMs]).toEqual([2000, 4000])
    // Items without bounds of their own span their story, whose zero is the intro of its block.
    expect([bounds.nodes.get('text-1')!.intro.timeMs, bounds.nodes.get('text-1')!.outro.timeMs]).toEqual([0, 2000])
    expect([bounds.nodes.get('text-2')!.intro.timeMs, bounds.nodes.get('text-2')!.outro.timeMs]).toEqual([0, 1000])
  })

  it('is the resolution of the document itself when it has no stories', () => {
    const { stories: _stories, ...before } = storyScene()
    const flat: EditorScene = { ...before, items: [item({ id: 'only', type: 'bloc' })] }
    expect([resolveSceneBounds(flat).nodes.get('only')!.intro.timeMs, resolveSceneBounds(flat).nodes.get('only')!.outro.timeMs]).toEqual([0, 5000])
  })
})

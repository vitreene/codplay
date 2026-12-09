import type { EditorScene, Item } from '../../src/app/commands/types'

/** One item with the fields every item needs; the test sets only what it is about. */
export function item(fields: Partial<Item> & Pick<Item, 'id' | 'type'>): Item {
  return {
    parentId: null,
    order: 'a',
    visible: true,
    contentId: null,
    initialDecorId: 'decor',
    keyframes: [],
    ...fields,
  }
}

/**
 * A scene with two content stories: `story-1` is attached to the first block of `scene-layout`; it
 * holds a text and a block that attaches `story-2`, which holds a text of its own.
 */
export function storyScene(): EditorScene {
  return {
    id: 'story-scene',
    meta: { title: 'Stories', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
    items: [
      item({ id: 'block-1', type: 'story', storyId: 'scene-layout', order: 'a', storyBlock: { storyId: 'story-1' } }),
      item({ id: 'text-1', type: 'text', storyId: 'story-1', order: 'a', contentId: 'content' }),
      item({ id: 'block-2', type: 'story', storyId: 'story-1', order: 'b', storyBlock: { storyId: 'story-2' } }),
      item({ id: 'text-2', type: 'text', storyId: 'story-2', order: 'a', contentId: 'content' }),
      item({ id: 'empty-block', type: 'story', storyId: 'story-2', order: 'b', storyBlock: { storyId: null } }),
    ],
    contents: { content: { id: 'content', type: 'text', text: 'Bonjour' } },
    decors: { decor: { id: 'decor' } },
    zones: {},
    markerTracks: {},
    rootDecorId: 'decor',
    stories: {
      'story-1': { id: 'story-1', label: 'Story 1' },
      'story-2': { id: 'story-2', label: 'Story 2' },
    },
  }
}

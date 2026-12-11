import { createId } from '../commands/ids'
import { assignType, createItem } from '../commands/base-commands'
import type { EditorScene } from '../commands/types'
import { ROOT_PLACEMENT_GRID } from '../commands/root-placement-commands'
import { LAYOUT_STORY_ID, STORY_BLOCK_GEOMETRY } from '../../story-model/constants'
import { attachStory, createStory } from '../../story-model/story-commands'

/** Label of the first story of a new scene. */
const FIRST_STORY_LABEL = 'Story 1'

/**
 * Creates an empty document using the current EditorScene model: the scene layout, and Story 1 held by a story
 * block that lasts the scene (intro at the start, outro linked to the end). The author works in Story 1 from the
 * first gesture. The block is made by the commands that create it for the author, so it is an item like any other.
 */
export function createEmptyEditorScene(title = 'Nouvelle scène'): EditorScene {
  const layout: EditorScene = {
    id: createId('editor-scene'),
    meta: {
      title,
      durationMs: 5000,
      durationSource: 'arbitrary',
      timeUnit: 's',
      capsuleOrder: 'forward',
    },
    items: [],
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
    rootCapsule: {
      kind: 'card',
      distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 },
      grid: { ...ROOT_PLACEMENT_GRID['fine-grid'] },
    },
    stories: {},
  }
  const storyId = createId('story')
  const blockId = createId('item')
  const withStory = createStory(layout, { storyId, label: FIRST_STORY_LABEL })
  const created = createItem(withStory, { itemId: blockId, geometry: STORY_BLOCK_GEOMETRY, introTimeMs: 0 }).scene
  const typed = assignType(created, { itemId: blockId, type: 'story' })
  const owned = { ...typed, items: typed.items.map((item) => item.id === blockId ? { ...item, storyId: LAYOUT_STORY_ID } : item) }
  return attachStory(owned, { blockId, storyId })
}

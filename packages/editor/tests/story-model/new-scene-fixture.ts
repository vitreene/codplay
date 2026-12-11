import type { EditorScene, Item } from '../../src/app/commands/types'
import { createId } from '../../src/app/commands/ids'
import { ROOT_PLACEMENT_GRID } from '../../src/app/commands/root-placement-commands'
import { itemStoryIds } from '../../src/story-model/story-view'

/**
 * An empty document with a single root and no stories: what the circuits written for one root read (a story view).
 * The tests of those circuits (creation, selection, placement) own this document instead of the product's new scene.
 */
export function emptyRootScene(title = 'Racine seule'): EditorScene {
  return {
    id: createId('editor-scene'),
    meta: { title, durationMs: 5000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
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
  }
}

/** The id of Story 1, the one story of a new scene, which the author edits from the first gesture. */
export function storyOneId(scene: EditorScene): string {
  return Object.keys(scene.stories!)[0]!
}

/** The items Story 1 owns, at any depth: what the author created in a new scene (its block is in the layout). */
export function storyOneItems(scene: EditorScene): Item[] {
  const owners = itemStoryIds(scene)
  const storyId = storyOneId(scene)
  return scene.items.filter((item) => owners.get(item.id) === storyId)
}

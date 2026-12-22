import type { Content, Decor, EditorScene, Item, Zone } from '../app/commands/types'
import { resolveStoryResolutions } from '../scene-bounds/scene-bounds'
import { LAYOUT_STORY_ID } from './constants'
import { itemStoryIds } from './story-view'

/**
 * The story the author edits when a document is loaded: the first content story, the layout when there is
 * none, and null for a document of the model before stories, which is edited whole.
 */
export function defaultEditedStoryId(scene: EditorScene): string | null {
  if (scene.stories === undefined) return null
  return Object.keys(scene.stories)[0] ?? LAYOUT_STORY_ID
}

/** True when the story exists in the document (the layout always does). */
export function hasStory(scene: EditorScene, storyId: string): boolean {
  return storyId === LAYOUT_STORY_ID || scene.stories?.[storyId] !== undefined
}

/**
 * The document the author edits: the view of the edited story, which every editing circuit reads as a
 * document with a single root. The document itself when it has no stories or no story is edited.
 */
export function editedScene(scene: EditorScene, storyId: string | null): EditorScene {
  if (storyId === null || scene.stories === undefined) return scene
  const cached = editedByScene.get(scene)?.get(storyId)
  if (cached !== undefined) return cached
  const view = resolveStoryResolutions(scene).find((resolution) => resolution.storyId === storyId)?.view ?? scene
  const byStory = editedByScene.get(scene) ?? new Map<string, EditorScene>()
  byStory.set(storyId, view)
  editedByScene.set(scene, byStory)
  return view
}

/** Documents are immutable: one edited view per document and story, read by many circuits at each frame. */
const editedByScene = new WeakMap<EditorScene, Map<string, EditorScene>>()

/**
 * The time base of the edited story: the scene time of its zero (the intro of its block) and its duration.
 * The author time of the editing circuits counts from that zero; the player counts from the scene's.
 * Null when no story is edited: author time is then scene time.
 */
export function editedTimeBase(scene: EditorScene, storyId: string | null): Readonly<{ startMs: number; durationMs: number }> | null {
  if (storyId === null || scene.stories === undefined) return null
  const resolution = resolveStoryResolutions(scene).find((candidate) => candidate.storyId === storyId)
  return resolution === undefined ? null : { startMs: resolution.startMs, durationMs: resolution.view.meta.durationMs }
}

/**
 * Folds the result of an edit made on the view of a story back into the document. What the edit did
 * to the story (items, root zones, root settings) replaces the story's part; the other stories stay.
 * First-level items and root zones the edit created are given to the story.
 */
export function mergeEditedScene(scene: EditorScene, storyId: string, before: EditorScene, after: EditorScene): EditorScene {
  if (after === before) return scene
  const owners = itemStoryIds(scene)
  const items = mergeItems(scene.items, owners, storyId, after.items)
  const zones = mergeZones(scene, owners, storyId, after.zones)
  const { contents, decors } = keepReferenced(scene, items, after)
  const isLayout = storyId === LAYOUT_STORY_ID

  const merged: EditorScene = {
    ...scene,
    // The duration of a story view is the one of its block: only the layout view speaks for the scene.
    meta: isLayout ? after.meta : { ...after.meta, durationMs: scene.meta.durationMs },
    items,
    contents,
    decors,
    zones,
    markerTracks: after.markerTracks,
    ...(scene.masterItemId === undefined && after.masterItemId === undefined ? {} : { masterItemId: after.masterItemId ?? scene.masterItemId }),
  }
  if (isLayout) return withLayoutRoot(merged, after)
  return withStoryRoot(merged, storyId, after)
}

/** The layout's root settings and root decor follow the edit; an undefined value leaves no key behind. */
function withLayoutRoot(scene: EditorScene, after: EditorScene): EditorScene {
  const { rootCapsule: _rootCapsule, rootDecorId: _rootDecorId, ...rest } = scene
  return {
    ...rest,
    ...(after.rootCapsule === undefined ? {} : { rootCapsule: after.rootCapsule }),
    ...(after.rootDecorId === undefined ? {} : { rootDecorId: after.rootDecorId }),
  }
}

/** The root settings of a content story are part of its definition. */
function withStoryRoot(scene: EditorScene, storyId: string, after: EditorScene): EditorScene {
  const story = scene.stories?.[storyId]
  if (story === undefined || after.rootCapsule === story.rootCapsule) return scene
  const { rootCapsule: _rootCapsule, ...rest } = story
  return { ...scene, stories: { ...scene.stories, [storyId]: after.rootCapsule === undefined ? rest : { ...rest, rootCapsule: after.rootCapsule } } }
}

/**
 * The items of the document after an edit of one story: the other stories' items untouched and in their
 * place, the story's items as the edit left them (removed ones gone), the new ones at the end. A first-level
 * item names the story; an item that left the first level no longer does.
 */
function mergeItems(items: readonly Item[], owners: ReadonlyMap<string, string>, storyId: string, edited: readonly Item[]): Item[] {
  const editedById = new Map(edited.map((item) => [item.id, item]))
  const placed = new Set<string>()
  const merged = items.flatMap((item) => {
    if (owners.get(item.id) !== storyId) return [item]
    const next = editedById.get(item.id)
    if (next === undefined) return []
    placed.add(item.id)
    return [belonging(next, storyId)]
  })
  return [...merged, ...edited.filter((item) => !placed.has(item.id)).map((item) => belonging(item, storyId))]
}

/** An item with the story it owes: first-level items name it, the others do not. */
function belonging(item: Item, storyId: string): Item {
  if (item.parentId === null) return item.storyId === storyId ? item : { ...item, storyId }
  if (item.storyId === undefined) return item
  const { storyId: _storyId, ...rest } = item
  return rest
}

/** The zones of the other stories untouched, those of the edited story as the edit left them. */
function mergeZones(scene: EditorScene, owners: ReadonlyMap<string, string>, storyId: string, edited: Readonly<Record<string, Zone>>): Record<string, Zone> {
  const ownedByStory = (zone: Zone): boolean => zone.capsuleId === null ? zone.storyId === storyId : owners.get(zone.capsuleId) === storyId
  const others = Object.values(scene.zones).filter((zone) => !ownedByStory(zone))
  const editedZones = Object.values(edited).map((zone) => zone.capsuleId === null && zone.storyId !== storyId ? { ...zone, storyId } : zone)
  return Object.fromEntries([...others, ...editedZones].map((zone) => [zone.id, zone]))
}

/**
 * The contents and decors tables of the edit, with back what the other stories and the layout still
 * reference: a command that clears the orphans of a view cannot see their users.
 */
function keepReferenced(scene: EditorScene, items: readonly Item[], after: EditorScene): { contents: Record<string, Content>; decors: Record<string, Decor> } {
  const contents = { ...after.contents }
  const decors = { ...after.decors }
  const decorIds = [scene.rootDecorId, after.rootDecorId, ...items.flatMap((item) => [item.initialDecorId, ...item.keyframes.map((keyframe) => keyframe.decorId)])]
  for (const id of decorIds) {
    if (id !== undefined && decors[id] === undefined && scene.decors[id] !== undefined) decors[id] = scene.decors[id]!
  }
  for (const item of items) {
    if (item.contentId !== null && contents[item.contentId] === undefined && scene.contents[item.contentId] !== undefined) {
      contents[item.contentId] = scene.contents[item.contentId]!
    }
  }
  return { contents, decors }
}

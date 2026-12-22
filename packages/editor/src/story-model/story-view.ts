import type { CapsuleDef, EditorScene, Item, Zone } from '../app/commands/types'
import { LAYOUT_STORY_ID } from './constants'

/** Ids of the stories that own each item, in one pass over the tree (a first-level ancestor names it). */
export function itemStoryIds(scene: EditorScene): ReadonlyMap<string, string> {
  const itemsById = new Map(scene.items.map((item) => [item.id, item]))
  const owners = new Map<string, string>()
  const ownerOf = (item: Item, depth: number): string | undefined => {
    const known = owners.get(item.id)
    if (known !== undefined) return known
    if (depth > scene.items.length) return undefined
    const owner = item.parentId === null ? item.storyId : ownerOfParent(item.parentId, depth)
    if (owner !== undefined) owners.set(item.id, owner)
    return owner
  }
  const ownerOfParent = (parentId: string, depth: number): string | undefined => {
    const parent = itemsById.get(parentId)
    return parent === undefined ? undefined : ownerOf(parent, depth + 1)
  }
  for (const item of scene.items) ownerOf(item, 0)
  return owners
}

/** The story blocks of a document, in tree order, with the story each one holds (null: none yet). */
export function storyBlocksOf(items: readonly Item[]): Array<Readonly<{ block: Item; storyId: string | null }>> {
  return items.flatMap((item) => item.storyBlock === undefined ? [] : [{ block: item, storyId: item.storyBlock.storyId }])
}

const viewsByScene = new WeakMap<EditorScene, Map<string, EditorScene>>()

/**
 * The document of one story alone: a document with a single root, which every circuit written for
 * one root reads as it is (bounds, Builder, timeline, commands). Its first-level items are those of
 * the story, its root settings are the story's, and its duration is the one of its block (the scene
 * for the layout). Contents, decors and markers stay the shared ones. The master track is the layout's: it counts
 * from the zero of the scene, which no story shares.
 *
 * One view per scene, story and duration is kept, so readers that cache by document see one object.
 */
export function storyView(scene: EditorScene, storyId: string, durationMs: number): EditorScene {
  const cached = viewsByScene.get(scene)?.get(`${storyId}:${durationMs}`)
  if (cached !== undefined) return cached

  const owners = itemStoryIds(scene)
  const items = scene.items.filter((item) => owners.get(item.id) === storyId)
  const itemIds = new Set(items.map((item) => item.id))
  const zones = Object.values(scene.zones).filter((zone: Zone) => zone.capsuleId === null ? zone.storyId === storyId : itemIds.has(zone.capsuleId))
  const rootCapsule: CapsuleDef | undefined = storyId === LAYOUT_STORY_ID ? scene.rootCapsule : scene.stories?.[storyId]?.rootCapsule
  const { stories: _stories, rootCapsule: _rootCapsule, rootDecorId: _rootDecorId, masterTrack, ...shared } = scene

  const view: EditorScene = {
    ...shared,
    meta: { ...scene.meta, durationMs },
    items,
    zones: Object.fromEntries(zones.map((zone) => [zone.id, zone])),
    ...(rootCapsule === undefined ? {} : { rootCapsule }),
    ...(storyId === LAYOUT_STORY_ID && scene.rootDecorId !== undefined ? { rootDecorId: scene.rootDecorId } : {}),
    ...(storyId === LAYOUT_STORY_ID && masterTrack !== undefined ? { masterTrack } : {}),
  }
  const views = viewsByScene.get(scene) ?? new Map<string, EditorScene>()
  views.set(`${storyId}:${durationMs}`, view)
  viewsByScene.set(scene, views)
  return view
}

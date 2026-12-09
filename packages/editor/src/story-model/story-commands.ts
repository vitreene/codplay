import type { Content, Decor, EditorScene, Item, Keyframe, StoryDef, Zone } from '../app/commands/types'
import { createId } from '../app/commands/ids'
import { ROOT_PLACEMENT_GRID } from '../app/commands/root-placement-commands'
import { LAYOUT_STORY_ID } from './constants'
import { itemStoryIds } from './story-view'

/** Names of the commands that act on the whole document: the others act on the edited story (its view). */
const DOCUMENT_COMMANDS: ReadonlySet<string> = new Set(['createStory', 'duplicateStory'])

/** True for a command that reads and writes the whole document, because it works on the list of stories. */
export function isDocumentCommand(name: string): boolean {
  return DOCUMENT_COMMANDS.has(name)
}

/** Placement of the root of a new story: the fine grid, like the root of a new scene. */
function newStoryRootCapsule(): NonNullable<StoryDef['rootCapsule']> {
  return {
    kind: 'card',
    distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 },
    grid: { ...ROOT_PLACEMENT_GRID['fine-grid'] },
  }
}

/** The stories of a document, or the refusal of a document of the model before stories. */
function storiesOf(scene: EditorScene, command: string): Record<string, StoryDef> {
  if (scene.stories === undefined) throw new Error(`${command}: the document has no stories`)
  return scene.stories
}

/** Refuses an id the layout reserves or another story already has. */
function assertFreeStoryId(stories: Readonly<Record<string, StoryDef>>, storyId: string, command: string): void {
  if (storyId.trim() === '' || storyId === LAYOUT_STORY_ID || stories[storyId] !== undefined) {
    throw new Error(`${command}: story id '${storyId}' is empty, reserved or already exists`)
  }
}

/** Creates an empty story, held by no block: it exists apart from its containers. */
export function createStory(scene: EditorScene, args: { storyId: string; label: string }): EditorScene {
  const stories = storiesOf(scene, 'createStory')
  assertFreeStoryId(stories, args.storyId, 'createStory')
  return { ...scene, stories: { ...stories, [args.storyId]: { id: args.storyId, label: args.label, rootCapsule: newStoryRootCapsule() } } }
}

/** The story block that a command names, from the view of the story that holds it. */
function requireBlock(scene: EditorScene, blockId: string, command: string): Item {
  const block = scene.items.find((item) => item.id === blockId)
  if (block === undefined) throw new Error(`${command}: no item '${blockId}'`)
  if (block.storyBlock === undefined) throw new Error(`${command}: item '${blockId}' is not a story block`)
  return block
}

/** Replaces the story a block holds. The existence of the story and the absence of cycles are checked on the document. */
function withAttachedStory(scene: EditorScene, blockId: string, storyId: string | null, command: string): EditorScene {
  requireBlock(scene, blockId, command)
  return { ...scene, items: scene.items.map((item) => item.id === blockId ? { ...item, storyBlock: { storyId } } : item) }
}

/** Makes a block hold a story: the block is the container of that story. */
export function attachStory(scene: EditorScene, args: { blockId: string; storyId: string }): EditorScene {
  return withAttachedStory(scene, args.blockId, args.storyId, 'attachStory')
}

/** Empties a block: its story stays in the document, no longer shown. */
export function detachStory(scene: EditorScene, args: { blockId: string }): EditorScene {
  return withAttachedStory(scene, args.blockId, null, 'detachStory')
}

/**
 * Copies a story into a new, distinct one: its items, keyframes, decors, contents and zones get new ids, so
 * that editing the copy never touches the original. A block of the story keeps holding the story it holds.
 */
export function duplicateStory(scene: EditorScene, args: { storyId: string; newStoryId: string; label: string }): EditorScene {
  const stories = storiesOf(scene, 'duplicateStory')
  const source = stories[args.storyId]
  if (source === undefined) throw new Error(`duplicateStory: no story '${args.storyId}'`)
  assertFreeStoryId(stories, args.newStoryId, 'duplicateStory')

  const owners = itemStoryIds(scene)
  const items = scene.items.filter((item) => owners.get(item.id) === args.storyId)
  const itemIds = new Map(items.map((item) => [item.id, createId('item')]))
  const zones = Object.values(scene.zones).filter((zone) => zone.capsuleId === null ? zone.storyId === args.storyId : itemIds.has(zone.capsuleId))
  const zoneIds = new Map(zones.map((zone) => [zone.id, createId('zone')]))
  const decorIds = new Map<string, string>()
  const contentIds = new Map<string, string>()

  const decorCopyId = (decorId: string): string => {
    const known = decorIds.get(decorId)
    if (known !== undefined) return known
    const created = createId('decor')
    decorIds.set(decorId, created)
    return created
  }
  const contentCopyId = (contentId: string): string => {
    const known = contentIds.get(contentId)
    if (known !== undefined) return known
    const created = createId('content')
    contentIds.set(contentId, created)
    return created
  }

  const copiedItems = items.map((item): Item => {
    const { storyId: _storyId, ...rest } = item
    return {
      ...rest,
      id: itemIds.get(item.id)!,
      parentId: item.parentId === null ? null : itemIds.get(item.parentId)!,
      ...(item.parentId === null ? { storyId: args.newStoryId } : {}),
      contentId: item.contentId === null ? null : contentCopyId(item.contentId),
      initialDecorId: decorCopyId(item.initialDecorId),
      keyframes: item.keyframes.map((keyframe): Keyframe => ({ ...keyframe, id: createId('keyframe'), decorId: decorCopyId(keyframe.decorId) })),
    }
  })
  const copiedDecors = [...decorIds].map(([from, to]): [string, Decor] => {
    const decor = scene.decors[from]!
    return [to, { ...decor, id: to, ...(decor.zoneId == null ? {} : { zoneId: zoneIds.get(decor.zoneId) ?? decor.zoneId }) }]
  })
  const copiedContents = [...contentIds].map(([from, to]): [string, Content] => [to, { ...scene.contents[from]!, id: to }])
  const copiedZones = zones.map((zone): [string, Zone] => {
    const id = zoneIds.get(zone.id)!
    const { storyId: _storyId, ...rest } = zone
    return [id, { ...rest, id, capsuleId: zone.capsuleId === null ? null : itemIds.get(zone.capsuleId)!, ...(zone.capsuleId === null ? { storyId: args.newStoryId } : {}) }]
  })

  return {
    ...scene,
    stories: { ...stories, [args.newStoryId]: { ...source, id: args.newStoryId, label: args.label } },
    items: [...scene.items, ...copiedItems],
    decors: { ...scene.decors, ...Object.fromEntries(copiedDecors) },
    contents: { ...scene.contents, ...Object.fromEntries(copiedContents) },
    zones: { ...scene.zones, ...Object.fromEntries(copiedZones) },
  }
}

import type { CapsuleDef, Content, Decor, EditorScene, Item, Keyframe, StoryDef, Zone } from '../app/commands/types'
import { collectDescendantIds } from '../app/commands/base-commands'
import { createId } from '../app/commands/ids'
import { ROOT_PLACEMENT_GRID } from '../app/commands/root-placement-commands'
import { resolveSceneBounds } from '../scene-bounds/scene-bounds'
import { LAYOUT_STORY_ID } from './constants'
import { editedScene } from './edited-story'
import { validateStories } from './story-validation'
import { itemStoryIds } from './story-view'
import { followTimeReferences } from './time-references'
import { attachReferenceToKeyframe } from '../sequence-editor/commands'

/**
 * Names of the commands that act on the whole document: the others act on the edited story (its view). The markers
 * are the scene's, and the keyframes of the layout that hang on them are in no story the author may be editing. The
 * story a block holds is a link between two stories, which the graph edits for the blocks of every story; so is a
 * keyframe that applies the end of another story instance. The master track is the layout's: it conducts the duration
 * of the whole scene, whichever story the author edits.
 */
const DOCUMENT_COMMANDS: ReadonlySet<string> = new Set(['createStory', 'duplicateStory', 'moveItemsToStory', 'attachStory', 'detachStory', 'moveMarker', 'removeMarker', 'removeMarkerTrack', 'attachReferenceToKeyframe', 'detachReferenceFromKeyframe', 'placeMaster', 'clearMaster'])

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

/** Creates an empty story, held by no block: it exists apart from its containers. Its root is the one given, else the fine grid. */
export function createStory(scene: EditorScene, args: { storyId: string; label: string; rootCapsule?: CapsuleDef }): EditorScene {
  const stories = storiesOf(scene, 'createStory')
  assertFreeStoryId(stories, args.storyId, 'createStory')
  return { ...scene, stories: { ...stories, [args.storyId]: { id: args.storyId, label: args.label, rootCapsule: args.rootCapsule ?? newStoryRootCapsule() } } }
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

/**
 * Whether a block may hold a story: the document stays valid, that is the story exists, it is not the layout and no
 * story ends up holding itself. A refused command stops the editor, so a gesture asks before it sends one.
 */
export function canAttachStory(scene: EditorScene, blockId: string, storyId: string): boolean {
  return validateStories(attachStory(scene, { blockId, storyId })).length === 0
}

/**
 * Whether a keyframe may apply a time reference: the document stays valid (`validateTimeReferences`). A refused command
 * stops the editor, so a gesture asks before it sends one.
 */
export function canAttachReference(scene: EditorScene, args: { itemId: string; keyframeId: string; referenceId: string }): boolean {
  return validateStories(followTimeReferences(attachReferenceToKeyframe(scene, args))).length === 0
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

/**
 * Moves first-level items, with their subtrees, from their story into another one, keeping each of them where it is in
 * the scene: `deltaMs` is the time of the zero of the destination in the source story, and every keyframe loses it. The
 * bounds the parent distributed (linked) are locked first, at the instants the source resolved for them, because the
 * destination would distribute them again. The root zones the items are placed by follow them. A keyframe cannot hang
 * on a marker of the scene in a content story: the marker is detached, the instant kept.
 */
export function moveItemsToStory(scene: EditorScene, args: { itemIds: string[]; storyId: string; deltaMs: number }): EditorScene {
  const stories = storiesOf(scene, 'moveItemsToStory')
  if (stories[args.storyId] === undefined) throw new Error(`moveItemsToStory: no story '${args.storyId}'`)
  const roots = args.itemIds.map((itemId) => {
    const item = scene.items.find((candidate) => candidate.id === itemId)
    if (item === undefined) throw new Error(`moveItemsToStory: no item '${itemId}'`)
    if (item.parentId !== null) throw new Error(`moveItemsToStory: item '${itemId}' is inside a capsule; only first-level items change story`)
    if (item.id === scene.masterItemId) throw new Error(`moveItemsToStory: the master '${itemId}' stays with the layout`)
    return item
  })
  const sources = new Set(roots.map((item) => item.storyId))
  const [sourceId] = sources
  if (roots.length === 0 || sources.size !== 1 || sourceId === undefined) throw new Error('moveItemsToStory: the items must come from a single story')
  if (sourceId === args.storyId) throw new Error(`moveItemsToStory: the items already belong to story '${args.storyId}'`)

  const movedIds = new Set(roots.flatMap((item) => [...collectDescendantIds(scene, item.id)]))
  const resolved = resolveSceneBounds(editedScene(scene, sourceId)).nodes
  const rootIds = new Set(roots.map((item) => item.id))

  const items = scene.items.map((item): Item => {
    if (!movedIds.has(item.id)) return item
    const node = resolved.get(item.id)
    const keyframes = item.keyframes.map((keyframe): Keyframe => {
      // A bound the parent placed is frozen at its resolved instant, whatever it is placed by in the destination.
      const { autoBound, referenceId: _referenceId, ...own } = keyframe
      const timeMs = (autoBound !== undefined && rootIds.has(item.id) && node !== undefined ? node[autoBound].timeMs : keyframe.timeMs) - args.deltaMs
      if (timeMs < 0) throw new Error(`moveItemsToStory: a keyframe of '${item.id}' would come before the zero of the story`)
      return { ...own, ...(autoBound !== undefined && !rootIds.has(item.id) ? { autoBound } : {}), timeMs }
    })
    return { ...item, keyframes, ...(rootIds.has(item.id) ? { storyId: args.storyId } : {}) }
  })

  // The root zones that place a moved item follow it, unless an item that stays is placed by them as well.
  const decorZones = (itemList: readonly Item[]) => new Set(itemList.flatMap((item) => [item.initialDecorId, ...item.keyframes.map((keyframe) => keyframe.decorId)])
    .flatMap((decorId) => scene.decors[decorId]?.zoneId ?? []))
  const movedZones = decorZones(scene.items.filter((item) => movedIds.has(item.id)))
  const keptZones = decorZones(scene.items.filter((item) => !movedIds.has(item.id)))
  const zones = Object.fromEntries(Object.entries(scene.zones).map(([zoneId, zone]): [string, Zone] => {
    if (zone.capsuleId !== null || !movedZones.has(zoneId)) return [zoneId, zone]
    if (keptZones.has(zoneId)) throw new Error(`moveItemsToStory: the zone '${zoneId}' places an item that stays as well as one that moves`)
    return [zoneId, { ...zone, storyId: args.storyId }]
  }))

  return { ...scene, items, zones }
}

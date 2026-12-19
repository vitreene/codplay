import type { EditorScene, Item } from '../app/commands/types'
import { LAYOUT_STORY_ID } from './constants'
import { itemStoryIds } from './story-view'
import { blockOfEndReference, validateTimeReferences } from './time-references'

/**
 * Checks the story invariants of a document and returns every violation, in a stable order.
 *
 * `temp`: a scene without `stories` is a scene of the model before stories; it has none to check.
 * `EditorScene.stories` becomes required once the Builder compiles story blocks (removal condition).
 */
export function validateStories(scene: EditorScene): string[] {
  const stories = scene.stories
  if (stories === undefined) return []

  const issues: string[] = []
  const storyIds = new Set([LAYOUT_STORY_ID, ...Object.keys(stories)])

  for (const [storyId, story] of Object.entries(stories)) {
    if (storyId !== story.id) issues.push(`Clé de story incohérente : « ${storyId} » ≠ « ${story.id} ».`)
    if (storyId === LAYOUT_STORY_ID) issues.push(`L'identifiant « ${LAYOUT_STORY_ID} » est réservé à la story de layout.`)
  }

  const itemsById = new Map(scene.items.map((item) => [item.id, item]))
  for (const item of scene.items) issues.push(...validateItem(scene, item, storyIds))
  issues.push(...validateAttachments(scene, itemsById))
  issues.push(...validateMarkerLinks(scene))
  issues.push(...validateTimeReferences(scene))

  for (const zone of Object.values(scene.zones)) {
    if (zone.capsuleId === null && (zone.storyId === undefined || !storyIds.has(zone.storyId))) {
      issues.push(`La zone racine « ${zone.id} » n'appartient à aucune story existante.`)
    }
    if (zone.capsuleId !== null && zone.storyId !== undefined) {
      issues.push(`La zone « ${zone.id} » d'une capsule ne porte pas de story.`)
    }
  }
  return issues
}

/**
 * The markers belong to the scene and its time; a story counts from its own zero. Only the keyframes of the layout hang
 * on a marker, which is how the scene places the blocks; a keyframe inside a story never does.
 */
function validateMarkerLinks(scene: EditorScene): string[] {
  const owners = itemStoryIds(scene)
  return scene.items.flatMap((item) => {
    const owner = owners.get(item.id)
    if (owner === undefined || owner === LAYOUT_STORY_ID || !item.keyframes.some((keyframe) => keyframe.referenceId !== undefined && blockOfEndReference(keyframe.referenceId) === null)) return []
    return [`Un keyframe de l'item « ${item.id} » de la story « ${owner} » est lié à un repère de scène : seuls ceux du layout le sont.`]
  })
}

/** The story that owns an item: the one a first-level ancestor names, else null when the tree is broken. */
export function storyOfItem(scene: EditorScene, itemId: string): string | null {
  const itemsById = new Map(scene.items.map((item) => [item.id, item]))
  let current = itemsById.get(itemId)
  for (let depth = 0; current !== undefined && depth <= scene.items.length; depth += 1) {
    if (current.parentId === null) return current.storyId ?? null
    current = itemsById.get(current.parentId)
  }
  return null
}

/** Ownership, block shape and layout-root rules of one item. */
function validateItem(scene: EditorScene, item: Item, storyIds: ReadonlySet<string>): string[] {
  const issues: string[] = []
  if (item.parentId === null) {
    if (item.storyId === undefined || !storyIds.has(item.storyId)) {
      issues.push(`L'item de premier niveau « ${item.id} » n'appartient à aucune story existante.`)
    } else if (item.storyId === LAYOUT_STORY_ID && item.type !== 'story' && !isMasterVideo(scene, item)) {
      issues.push(`Seuls des blocs story (et la vidéo master) sont admis à la racine : « ${item.id} » est de type « ${item.type} ».`)
    }
  } else if (item.storyId !== undefined) {
    issues.push(`L'item « ${item.id} » n'est pas de premier niveau : il ne porte pas de story.`)
  }

  if (item.type === 'story') {
    if (item.storyBlock === undefined) issues.push(`Le bloc story « ${item.id} » n'a pas de définition de bloc.`)
    else if (item.storyBlock.storyId !== null && !(item.storyBlock.storyId in (scene.stories ?? {}))) {
      issues.push(`Le bloc story « ${item.id} » désigne une story absente : « ${item.storyBlock.storyId} ».`)
    }
  } else if (item.storyBlock !== undefined) {
    issues.push(`L'item « ${item.id} » de type « ${item.type} » ne peut pas porter de définition de bloc story.`)
  }
  return issues
}

/** A story must not be attached, directly or through its descendants, to a block that it contains. */
function validateAttachments(scene: EditorScene, itemsById: ReadonlyMap<string, Item>): string[] {
  const edges = new Map<string, Set<string>>()
  for (const item of scene.items) {
    const attached = item.storyBlock?.storyId
    if (attached === null || attached === undefined) continue
    const owner = storyOfItem(scene, item.id)
    if (owner === null || !itemsById.has(item.id)) continue
    edges.set(owner, (edges.get(owner) ?? new Set()).add(attached))
  }
  const issues: string[] = []
  const visiting = new Set<string>()
  const done = new Set<string>()
  const visit = (storyId: string): void => {
    if (done.has(storyId)) return
    if (visiting.has(storyId)) {
      issues.push(`La story « ${storyId} » est attachée à l'un de ses propres descendants.`)
      return
    }
    visiting.add(storyId)
    for (const next of edges.get(storyId) ?? []) visit(next)
    visiting.delete(storyId)
    done.add(storyId)
  }
  for (const storyId of edges.keys()) visit(storyId)
  return issues
}

/** `temp`: the master video is recognised by the existing provisional `masterItemId` until audio lands. */
function isMasterVideo(scene: EditorScene, item: Item): boolean {
  return item.type === 'video' && item.id === scene.masterItemId
}

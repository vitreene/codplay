import type { EditorScene, Item, Keyframe } from '../app/commands/types'
import { isSameAuthorTime } from '../app/config/author-time'
import { boundKeyframesOf, resolveSceneBounds, syncLinkedBoundTimes } from '../scene-bounds/scene-bounds'
import { LAYOUT_STORY_ID } from './constants'
import { itemStoryIds } from './story-view'

/**
 * The time references a keyframe applies (`Keyframe.referenceId`) create the occurrences of the scene; a keyframe takes
 * their instant. A marker is named by its id; the end of a story instance by its block, `end:<blockId>`: the block's
 * resolved outro, since the duration of an instance is the window of its block. The Builder names it `<instance>:end`.
 */
const END_REFERENCE_PREFIX = 'end:'

/** The reference to the end of the story instance a block shows. */
export function endReferenceOf(blockId: string): string {
  return `${END_REFERENCE_PREFIX}${blockId}`
}

/** The block whose end a reference names, or null for another reference (a marker). */
export function blockOfEndReference(referenceId: string): string | null {
  return referenceId.startsWith(END_REFERENCE_PREFIX) ? referenceId.slice(END_REFERENCE_PREFIX.length) : null
}


/**
 * The block of the layout that is the one instance of a story (the only block that shows it), or undefined when no
 * block, several, or a block of another story do: only such a story follows another one, and has time ports in the
 * graph (first state; a story held by a block of another story is its child).
 */
export function soleInstanceBlock(scene: EditorScene, storyId: string): Item | undefined {
  const blocks = scene.items.filter((item) => item.storyBlock?.storyId === storyId)
  const [block] = blocks
  return blocks.length === 1 && block?.storyId === LAYOUT_STORY_ID ? block : undefined
}

/** The intro keyframe of a story block: the one that takes the end of another instance as its instant. */
export function introKeyframeIdOf(block: Item): string | undefined {
  return boundKeyframesOf(block).intro?.id
}

/** One keyframe that applies the end of a story instance: the intro of block `itemId`, which waits for block `sourceId`. */
type EndLink = Readonly<{ item: Item; keyframe: Keyframe; sourceId: string }>

/** Every keyframe of the document that applies the end of a story instance. */
function endLinksOf(scene: EditorScene): EndLink[] {
  return scene.items.flatMap((item) => item.keyframes.flatMap((keyframe) => {
    const sourceId = keyframe.referenceId === undefined ? null : blockOfEndReference(keyframe.referenceId)
    return sourceId === null ? [] : [{ item, keyframe, sourceId }]
  }))
}

/**
 * Checks the keyframes that apply the end of a story instance. The end is the outro of a story block; only the locked
 * intro of a story block applies it. First state (utilisateur, 19 déc.): a story is either a child or a follower, never
 * both. A story held by a block of another story is a child: it takes its start and its end from the intro and the outro
 * of that block, inside the parent story. Only stories held by blocks of the layout follow one another. A block never
 * waits, even indirectly, for itself.
 */
export function validateTimeReferences(scene: EditorScene): string[] {
  const links = endLinksOf(scene)
  if (links.length === 0) return []
  const itemsById = new Map(scene.items.map((item) => [item.id, item]))
  const owners = itemStoryIds(scene)

  const issues = links.flatMap(({ item, keyframe, sourceId }): string[] => {
    if (itemsById.get(sourceId)?.storyBlock === undefined) return [`Le keyframe « ${keyframe.id} » de « ${item.id} » applique la fin d'un bloc story absent : « ${sourceId} ».`]
    if (item.storyBlock === undefined || boundKeyframesOf(item).intro?.id !== keyframe.id || keyframe.autoBound !== undefined) {
      return [`Seule l'intro verrouillée d'un bloc story applique la fin d'une story : keyframe « ${keyframe.id} » de « ${item.id} ».`]
    }
    if (owners.get(item.id) !== LAYOUT_STORY_ID || owners.get(sourceId) !== LAYOUT_STORY_ID) {
      return [`Le bloc « ${item.id} » applique la fin de « ${sourceId} » : seules les stories montrées par le layout se suivent, une story imbriquée tient son début et sa fin du bloc qui la montre.`]
    }
    return []
  })

  const waitsFor = new Map(links.map((link) => [link.item.id, link.sourceId]))
  const cycles = [...waitsFor.keys()].filter((start) => {
    const seen = new Set<string>()
    for (let current = waitsFor.get(start); current !== undefined; current = waitsFor.get(current)) {
      if (current === start) return true
      if (seen.has(current)) return false
      seen.add(current)
    }
    return false
  })
  return [...issues, ...cycles.map((blockId) => `Le bloc « ${blockId} » attend, par une chaîne de fins de story, sa propre fin.`)]
}

/**
 * Gives every intro that applies the end of a story instance the instant of that end (both blocks are in the layout, so
 * the two share the scene time); its other keyframes move by the same amount, so the instance keeps its duration.
 * Runs over the whole document after each mutation, until the chain settles: an intro that moves moves the end it is
 * the start of. A refused document (cycle) stops after one pass per link, and its validation refuses it.
 */
export function followTimeReferences(scene: EditorScene): EditorScene {
  const linkCount = endLinksOf(scene).length
  let current = scene
  for (let pass = 0; pass < linkCount; pass += 1) {
    const next = followOnce(current)
    if (next === current) return current
    current = next
  }
  return current
}

/** One pass of `followTimeReferences` over the resolved bounds of `scene`. */
function followOnce(scene: EditorScene): EditorScene {
  const links = endLinksOf(scene)
  const nodes = resolveSceneBounds(scene).nodes
  const deltas = new Map(links.flatMap(({ item, keyframe, sourceId }) => {
    const end = nodes.get(sourceId)?.outro.timeMs
    if (end === undefined) return []
    const delta = end - keyframe.timeMs
    return isSameAuthorTime(delta, 0) ? [] : [[item.id, delta] as const]
  }))
  if (deltas.size === 0) return scene
  const items = scene.items.map((item) => {
    const delta = deltas.get(item.id)
    if (delta === undefined) return item
    // A keyframe tied to a marker keeps the marker's instant.
    const moves = (keyframe: Keyframe) => keyframe.referenceId === undefined || blockOfEndReference(keyframe.referenceId) !== null
    return { ...item, keyframes: item.keyframes.map((keyframe) => moves(keyframe) ? { ...keyframe, timeMs: keyframe.timeMs + delta } : keyframe) }
  })
  return syncLinkedBoundTimes({ ...scene, items })
}

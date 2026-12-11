/** The StoryDocs of the build: which StoryDoc holds each story instance, and the ids of an instance's persos. */
import type { Move } from 'codplay'
import type { EditorScene } from '../app/commands/types'
import { LAYOUT_STORY_ID } from '../story-model/constants'
import { itemStoryIds } from '../story-model/story-view'
import { EDITOR_V2_STORY_ID } from './types'
import { ITEM_ATTRIBUTE, type V2Perso } from './item-persos'

/**
 * True when the build gives each story instance a StoryDoc of its own: as soon as the document has a second story, or a
 * story that several blocks hold. Until then the layout and the one story are written in a single StoryDoc.
 */
export function splitsStoryDocs(scene: EditorScene): boolean {
  if (scene.stories === undefined) return false
  if (Object.keys(scene.stories).length > 1) return true
  return scene.items.filter((item) => item.storyBlock?.storyId != null).length > 1
}

/** What an instance of a story adds to the ids of its persos: nothing for the first one, which the author edits. */
export function instanceSuffix(instance: number): string {
  return instance === 0 ? '' : `--${instance}`
}

/** Id of the StoryDoc that holds one instance of a story; `null` is the layout, which keeps the main StoryDoc. */
export function storyDocId(scene: EditorScene, storyId: string | null, instance = 0): string {
  if (storyId === null || !splitsStoryDocs(scene)) return EDITOR_V2_STORY_ID
  return `${storyId}${instanceSuffix(instance)}`
}

/** Id of the StoryDoc whose persos carry an item of the document (the instance the author edits). */
export function storyDocIdOfItem(scene: EditorScene, itemId: string): string {
  const owner = itemStoryIds(scene).get(itemId)
  return storyDocId(scene, owner === undefined || owner === LAYOUT_STORY_ID ? null : owner)
}

/**
 * The persos of one instance of a story, other than the first: perso ids are unique in the scene, so each gets the
 * suffix of its instance, and the placements that name one of them follow. The instance is not an item the author
 * edits: its persos do not carry the attribute that names an item.
 */
export function asStoryInstance(persos: readonly V2Perso[], suffix: string): V2Perso[] {
  const ids = new Set(persos.map((perso) => perso.id))
  const renamed = (move: Move | undefined): Move | undefined =>
    move === undefined || typeof move === 'string' || !ids.has(move.target) ? move : { ...move, target: `${move.target}${suffix}` }
  return persos.map((perso) => {
    const { attr, move, ...initial } = perso.initial as typeof perso.initial & { attr?: Record<string, string>; move?: Move }
    const { [ITEM_ATTRIBUTE]: _item, ...otherAttr } = attr ?? {}
    const actions = Object.fromEntries(Object.entries(perso.actions ?? {}).map(([name, action]) => {
      const move = (action as { move?: Move } | null)?.move
      return [name, move === undefined ? action : { ...action, move: renamed(move) }]
    }))
    return { ...perso, id: `${perso.id}${suffix}`, initial: { ...initial, ...(attr === undefined ? {} : { attr: otherAttr }), ...(move === undefined ? {} : { move: renamed(move) }) }, actions } as V2Perso
  })
}

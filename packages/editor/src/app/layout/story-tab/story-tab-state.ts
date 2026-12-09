import type { EditorScene } from '../../commands/types'
import { LAYOUT_STORY_ID } from '../../../story-model/constants'

/** One story of the list: the layout first, then the content stories in the order of the document. */
export type StoryRow = Readonly<{
  id: string
  label: string
  /** The story the author edits. */
  edited: boolean
  isLayout: boolean
  /** True when a story block holds the story: an unused story is not shown. */
  held: boolean
}>

export type StoryTabState = Readonly<{
  /** False for a scene of the model before stories: the tab only says so. */
  available: boolean
  rows: readonly StoryRow[]
  /** Switching and creating are refused while the player runs or an item is being traced. */
  locked: boolean
}>

/** The list of stories, as the « Scène » tab shows it. */
export function storyTabState(scene: EditorScene | null, editedStoryId: string | null, locked: boolean): StoryTabState {
  if (scene === null || scene.stories === undefined) return { available: false, rows: [], locked }
  const stories = scene.stories
  const isHeld = (storyId: string): boolean => scene.items.some((item) => item.storyBlock?.storyId === storyId)
  const editedId = editedStoryId ?? LAYOUT_STORY_ID
  return {
    available: true,
    locked,
    rows: [
      { id: LAYOUT_STORY_ID, label: 'Layout', edited: editedId === LAYOUT_STORY_ID, isLayout: true, held: true },
      ...Object.values(stories).map((story) => ({ id: story.id, label: story.label, edited: editedId === story.id, isLayout: false, held: isHeld(story.id) })),
    ],
  }
}

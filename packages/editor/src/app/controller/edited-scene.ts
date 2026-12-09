import type { EditorScene } from '../commands/types'
import { editedScene } from '../../story-model/edited-story'
import type { ControllerContext } from './types'

/**
 * The document that the editing circuits read: the view of the edited story, which has a single root.
 * The whole document when it has no stories. Null without a document.
 */
export function editedSceneOf(context: Pick<ControllerContext, 'scene' | 'editedStoryId'>): EditorScene | null {
  return context.scene === null ? null : editedScene(context.scene, context.editedStoryId)
}

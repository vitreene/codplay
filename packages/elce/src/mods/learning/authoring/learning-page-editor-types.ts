import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'
import type { RemixRenderHandle } from '../../../app/remix/remix-render-handle'
import type { LearningEditorFacade } from './learning-editor-facade'
import type { createLearningPageEditorFacade } from './learning-page-editor-facade'

/** Provides the current page, shared resource sessions, and bound authoring interactions. */
export interface PageEditorRenderState {
  readonly actions: LearningEditorFacade
  readonly handle: RemixRenderHandle
  readonly editor: ReturnType<typeof createLearningPageEditorFacade>
  readonly draggedBdcId: () => string | null
  readonly setDraggedBdcId: (bdcId: string | null) => void
  readonly dropTargetId: () => string | null
  readonly updateDropTarget: (targetId: string | null) => void
  readonly trashAnimationToken: () => number
  readonly animateTrashDropSuccess: () => void
  readonly hasBdc: (bdcId: string) => boolean
  readonly editingAnchorBdcId: string | null
  readonly setEditingAnchorBdc: (bdcId: string | null) => void
  readonly isAddContentMenuOpen: () => boolean
  readonly updateAddContentMenuOpen: (isOpen: boolean) => void
  readonly onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void
  readonly canMoveBdcToPage: (bdcId: string, pageId: string, index: number) => boolean
}

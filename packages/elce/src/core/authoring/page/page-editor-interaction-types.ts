/** Transient interaction state for the shared page content editor. */
export interface PageEditorInteractionState {
  readonly draggedBdcId: string | null
  readonly dropTargetId: string | null
  readonly addMenuOpen: boolean
  readonly trashAnimationToken: number
}

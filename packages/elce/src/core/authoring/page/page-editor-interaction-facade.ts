import { Store } from '../../state/store'
import type { PageEditorInteractionState } from './page-editor-interaction-types'

/** Owns the drag, insertion menu, and delete animation shared by page editors. */
class PageEditorInteraction {
  /** Per-view interaction state, independent of the selected document. */
  private readonly state = new Store<PageEditorInteractionState>({
    draggedBdcId: null,
    dropTargetId: null,
    addMenuOpen: false,
    trashAnimationToken: 0,
  })
  /** Clears the last delete animation after its display interval. */
  private trashTimer: ReturnType<typeof setTimeout> | undefined

  /** Notifies the page view when the interaction changes. */
  private readonly redraw: () => void

  /** Receives the redraw callback of the page view that owns the interaction. */
  public constructor(redraw: () => void) {
    this.redraw = redraw
  }

  /** Returns the current page interaction snapshot for rendering. */
  public get view(): PageEditorInteractionState { return this.state.getState() }

  /** Records the dragged BDC without forcing a redraw during dragstart. */
  public readonly setDraggedBdcId = (id: string | null): void => {
    this.state.setState({ draggedBdcId: id })
  }

  /** Repaints the current drag target when it changes. */
  public readonly setDropTarget = (id: string | null): void => {
    if (this.view.dropTargetId === id) return
    this.state.setState({ dropTargetId: id })
    this.redraw()
  }

  /** Opens or closes the page's content creation menu. */
  public readonly setAddMenuOpen = (open: boolean): void => {
    if (this.view.addMenuOpen === open) return
    this.state.setState({ addMenuOpen: open })
    this.redraw()
  }

  /** Restarts the success animation after a BDC is dropped onto the trash. */
  public readonly animateTrashDrop = (): void => {
    if (this.trashTimer !== undefined) clearTimeout(this.trashTimer)
    this.state.setState({ trashAnimationToken: this.view.trashAnimationToken + 1 })
    this.redraw()
    this.trashTimer = setTimeout(() => {
      this.trashTimer = undefined
      this.state.setState({ trashAnimationToken: 0 })
      this.redraw()
    }, 420)
  }

  /** Stops the animation timer when the view is destroyed. */
  public destroy(): void {
    if (this.trashTimer !== undefined) clearTimeout(this.trashTimer)
    this.trashTimer = undefined
  }
}

/** Creates the interaction owner for a page view. */
export function createPageEditorInteraction(redraw: () => void) {
  return new PageEditorInteraction(redraw)
}

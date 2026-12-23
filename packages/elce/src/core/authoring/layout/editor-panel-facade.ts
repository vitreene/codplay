import type { EditorPanelName, EditorPanelVisibility } from './editor-frame'
import {
  editorPanelVisibilityFromResponsiveState,
  initialEditorPanelVisibility,
  resizedEditorPanelVisibility,
} from './editor-panel-state'

export { editorPanelVisibilityFromResponsiveState } from './editor-panel-state'

interface EditorPanelOptions {
  readonly initialWidth: number
  readonly getWidth: () => number
  readonly update: () => Promise<unknown>
}

/** Owns shared panel visibility, resize transitions, and focus return. */
class EditorPanelFacade {
  /** Visibility after the latest panel action or resize. */
  private panels: EditorPanelVisibility
  /** Panel chosen in the narrow-screen view. */
  private mobilePanel: EditorPanelName | null = null
  /** Width used to detect when the viewport crosses a breakpoint. */
  private previousWidth: number
  /** Trigger to refocus when the panel closes. */
  private returnFocusId: string | null = null

  /** Viewport and redraw ports from the mounted project view. */
  private readonly options: EditorPanelOptions

  /** Starts with the shared defaults for the host viewport. */
  public constructor(options: EditorPanelOptions) {
    this.options = options
    this.panels = initialEditorPanelVisibility(options.initialWidth)
    this.previousWidth = options.initialWidth
  }

  /** Returns the current visibility of the two editor panels. */
  public get visibility(): EditorPanelVisibility { return this.panels }

  /** Returns the current selection used by the responsive controls. */
  public get responsivePanel(): EditorPanelName | null { return this.mobilePanel }

  /** Sets one panel while preserving the exclusive narrow-screen rule. */
  public readonly setPanelVisibility = (panel: EditorPanelName, isOpen: boolean, triggerId?: string): void => {
    const width = this.options.getWidth()
    if (isOpen) this.returnFocusId = triggerId ?? this.returnFocusId
    const focusId = isOpen ? null : this.returnFocusId
    this.panels = isOpen && width <= 800
      ? { outline: panel === 'outline', properties: panel === 'properties' }
      : { ...this.panels, [panel]: isOpen }
    if (width <= 800) this.mobilePanel = isOpen ? panel : null
    if (!isOpen) this.returnFocusId = null
    this.updateAndRestoreFocus(focusId)
  }

  /** Selects the exclusive responsive panel and its default visibility. */
  public readonly setResponsivePanel = (panel: EditorPanelName | null, triggerId?: string): void => {
    if (panel !== null) this.returnFocusId = triggerId ?? this.returnFocusId
    const focusId = panel === null ? this.returnFocusId : null
    this.mobilePanel = panel
    this.panels = editorPanelVisibilityFromResponsiveState(panel, this.options.getWidth())
    if (panel === null) this.returnFocusId = null
    this.updateAndRestoreFocus(focusId)
  }

  /** Applies the shared visibility defaults when crossing a width breakpoint. */
  public resize(nextWidth: number): void {
    this.panels = resizedEditorPanelVisibility(this.panels, this.previousWidth, nextWidth)
    this.previousWidth = nextWidth
    if (nextWidth > 800) this.mobilePanel = null
  }

  /** Renders the panel transition and returns focus to the trigger after a close. */
  private updateAndRestoreFocus(focusId: string | null): void {
    void this.options.update().then(() => {
      if (focusId !== null) document.getElementById(focusId)?.focus()
    })
  }
}

/** Creates the common panel owner for a mounted project view. */
export function createEditorPanelFacade(options: EditorPanelOptions) {
  return new EditorPanelFacade(options)
}

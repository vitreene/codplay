import { Store } from '../../../core/state/store'
import { CLIPBOARD_TAB, type ClipboardTab } from './learning-authoring-config'
import type { DraggedScenarioEntry, LearningWorkspaceStateReader, LearningWorkspaceUiState, SidePanelTab } from './learning-workspace-types'
import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'
import type { ProfileDefinition } from '../profile/domain/learning-profile-types'
import type { InlineTextLabelSelection } from '../profile/authoring/profile-token-events'

/** Holds Learning-only workspace state that the shared project view does not own. */
export class LearningWorkspaceState implements LearningWorkspaceStateReader {
  /** Shared snapshot for the authoring workspace and its isolated regions. */
  private readonly store = new Store<LearningWorkspaceUiState>({
    summarySettingsOpen: false,
    clipboardTab: CLIPBOARD_TAB.PAGES,
    profileDraft: null,
    profileTokenTargetId: null,
    selectedInlineLabel: null,
    draggedEntry: null,
    authoringError: null,
    previewError: null,
    sidePanelTab: 'clipboard',
    appearanceTarget: { kind: 'document' },
    dropTarget: null,
  })

  /** Returns the current Learning-only workspace state. */
  public getState(): LearningWorkspaceUiState {
    return this.store.getState()
  }

  /** Subscribes only to draft and error changes used by Summary/Profile settings. */
  public subscribeToSummaryProfile(listener: () => void): () => void {
    return this.store.subscribeTo(
      (state) => [state.profileDraft, state.authoringError] as const,
      listener,
      (left, right) => left[0] === right[0] && left[1] === right[1],
    )
  }

  /** Reads whether the Summary settings scene is open. */
  public get summarySettingsOpen(): boolean { return this.store.getState().summarySettingsOpen }
  /** Sets whether the Summary settings scene is open. */
  public set summarySettingsOpen(value: boolean) { this.store.setState({ summarySettingsOpen: value }) }
  /** Reads the selected clipboard tab. */
  public get clipboardTab(): ClipboardTab { return this.store.getState().clipboardTab }
  /** Selects a clipboard tab. */
  public set clipboardTab(value: ClipboardTab) { this.store.setState({ clipboardTab: value }) }
  /** Reads the profile definition draft. */
  public get profileDraft(): ProfileDefinition | null { return this.store.getState().profileDraft }
  /** Stores an unsaved profile definition draft. */
  public set profileDraft(value: ProfileDefinition | null) { this.store.setState({ profileDraft: value }) }
  /** Reads the inline field that accepts profile tokens. */
  public get profileTokenTargetId(): string | null { return this.store.getState().profileTokenTargetId }
  /** Selects the inline field that accepts profile tokens. */
  public set profileTokenTargetId(value: string | null) { this.store.setState({ profileTokenTargetId: value }) }
  /** Reads the currently selected inline label. */
  public get selectedInlineLabel(): InlineTextLabelSelection | null { return this.store.getState().selectedInlineLabel }
  /** Stores the currently selected inline label. */
  public set selectedInlineLabel(value: InlineTextLabelSelection | null) { this.store.setState({ selectedInlineLabel: value }) }
  /** Reads the dragged scenario entry. */
  public get draggedEntry(): DraggedScenarioEntry { return this.store.getState().draggedEntry }
  /** Stores the dragged scenario entry. */
  public set draggedEntry(value: DraggedScenarioEntry) { this.store.setState({ draggedEntry: value }) }
  /** Reads the current authoring form error. */
  public get authoringError(): string | null { return this.store.getState().authoringError }
  /** Stores the current authoring form error. */
  public set authoringError(value: string | null) { this.store.setState({ authoringError: value }) }
  /** Reads the current popup preview error. */
  public get previewError(): string | null { return this.store.getState().previewError }
  /** Stores the current popup preview error. */
  public set previewError(value: string | null) { this.store.setState({ previewError: value }) }
  /** Reads the selected workspace side-panel tab. */
  public get sidePanelTab(): SidePanelTab { return this.store.getState().sidePanelTab }
  /** Selects a side-panel tab. */
  public set sidePanelTab(value: SidePanelTab) { this.store.setState({ sidePanelTab: value }) }
  /** Reads the target selected for appearance editing. */
  public get appearanceTarget(): AppearanceTarget { return this.store.getState().appearanceTarget }
  /** Selects a document, page, or BDC appearance target. */
  public set appearanceTarget(value: AppearanceTarget) { this.store.setState({ appearanceTarget: value }) }
  /** Reads the visible insertion target in the scenario or catalogue. */
  public get dropTarget(): string | null { return this.store.getState().dropTarget }
  /** Updates the transient insertion target. */
  public set dropTarget(value: string | null) { this.store.setState({ dropTarget: value }) }
}

/** Creates the state owned by the mounted Learning workspace. */
export function createLearningWorkspaceState() {
  return new LearningWorkspaceState()
}

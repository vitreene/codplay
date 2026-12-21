import type { RemixNode } from 'remix/component'

import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { SCENARIO_ENTRY_KIND } from '../organization/learning-organization-config'
import type { PagePlacement } from '../organization/learning-page-placement'
import type { ScenarioEntry } from '../organization/learning-scenario-entry-types'
import type { ScenarioEntryPlacement } from '../organization/learning-scenario-entry-types'
import { renderChapterSettings } from './chapter-settings'
import { renderLearningContentCatalogPanel } from './learning-content-catalog-panel'
import { renderScenarioPanel } from './scenario-panel'
import type { EditorWorkspaceViewProps, LearningWorkspaceStateReader, LearningWorkspaceUiState, WorkspacePanelName } from './learning-workspace-types'
import type { ScenarioPanelProps } from './scenario-panel-types'
import { renderSummaryProfileSettings } from './summary-profile-settings'
import { CLIPBOARD_TAB } from './learning-authoring-config'
import type { ClipboardTab } from './learning-authoring-config'
import { renderEditorFrame } from '../../../core/authoring/layout/editor-frame'
import { IsolatedRegion } from '../../../core/authoring/layout/isolated-region'
import type { DraggedScenarioEntry } from './learning-workspace-types'
import { editorPanelVisibilityFromResponsiveState } from '../../../core/authoring/layout/editor-panel-state'
import { createLearningTextFieldFeature } from '../inline-text/learning-inline-text-field'
import type { ProfileDefinition } from '../profile/domain/learning-profile-types'
import type { InlineTextLabelSelection } from '../profile/authoring/profile-token-events'
import { Store } from '../../../core/state/store'

const EMPTY_ADMIN_THEME_PANEL = {
  projectId: '',
  themes: [],
  settings: { assignedThemeIds: [], activeThemeIds: [] },
  name: '',
  loading: false,
  saving: false,
  error: null,
  onNameChange: () => undefined,
  onCreate: () => undefined,
  onDelete: () => undefined,
  onAssign: () => undefined,
  onActivate: () => undefined,
} as const

/** Holds Learning-only workspace state that the shared project view does not own. */
export class LearningWorkspaceState implements LearningWorkspaceStateReader {
  private readonly store = new Store<LearningWorkspaceUiState>({
    summarySettingsOpen: false,
    clipboardTab: CLIPBOARD_TAB.PAGES,
    profileDraft: null,
    profileTokenTargetId: null,
    selectedInlineLabel: null,
    draggedEntry: null,
    authoringError: null,
    previewError: null,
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
}

/** Composes the native Remix scenario, chapter-settings and catalog surfaces. */
export function renderEditorWorkspace(props: EditorWorkspaceViewProps): RemixNode {
  const clipboardTab = props.clipboardTab ?? CLIPBOARD_TAB.PAGES
  const setClipboardTab = props.onSetClipboardTab ?? (() => {})
  const panelVisibility = props.panelVisibility
    ?? editorPanelVisibilityFromResponsiveState(props.responsivePanel, typeof window === 'undefined' ? 1280 : window.innerWidth)
  const chapterView = props.view.selectedChapterId === null
    ? null
    : props.unitRegion.currentChapterView()
  const scenarioProps: ScenarioPanelProps = {
    workspace: {
      ...props,
      selectedPageId: props.view.selectedPageId,
      selectedChapterId: props.view.selectedChapterId,
    },
    getDraggedEntry: props.getDraggedEntry,
    onSetDropTarget: props.onSetDropTarget,
    onDragStartPage: (event, pageId) => beginPageDrag(event, { kind: SCENARIO_ENTRY_KIND.PAGE, pageId }, props.onSetDraggedEntry),
    onDragStartChapter: (event, chapterId) => beginPageDrag(event, { kind: SCENARIO_ENTRY_KIND.CHAPTER, chapterId }, props.onSetDraggedEntry),
    onDragEnd: () => finishPageDrag(props.onSetDraggedEntry, props.onSetDropTarget),
    onDragOverScenarioEntry: (event, targetId) => dragOverRoot(event, targetId, props.getDraggedEntry, props.onSetDropTarget),
    onDragOverPage: (event, targetId) => dragOverPage(event, targetId, props.getDraggedEntry, props.onSetDropTarget),
    onDropScenarioEntry: (event, placement) => dropScenarioEntry(event, placement, props),
    onDropPage: (event, placement) => dropPageEntry(event, placement, props),
    onDragLeave: (event) => dragLeaveSeparator(event, props.onSetDropTarget),
  }
  const center = props.summarySettingsOpen
    ? <div id="elce-summary-profile-settings-host" className="elce-remix-center-column">
      <IsolatedRegion
        id="elce-summary-profile-settings-content-region"
        controller={props.unitRegion.controller}
        kinds={['catalog']}
        keys={() => props.unitRegion.currentSummaryProfileView().unitKeys}
        subscribeTo={(listener) => props.workspaceState.subscribeToSummaryProfile(listener)}
        signature={[props.view.mediaSourceKey]}
        render={() => {
          const state = props.workspaceState.getState()
          return renderSummaryProfileSettings({
            view: props.unitRegion.currentSummaryProfileView(),
            mediaSources: props.view.mediaSources,
            actions: props.actions,
            profileDraft: state.profileDraft,
            getProfileDraft: props.getProfileDraft,
            onProfileDraftChange: props.onSetProfileDraft,
            error: state.authoringError,
            onClose: () => props.onSetSummarySettingsOpen(false),
            onError: props.onSetAuthoringError,
          })
        }}
      />
    </div>
    : props.view.selectedChapterId === null
    ? <div
      id="elce-remix-page-editor-host-container"
      className="elce-remix-page-editor-host elce-remix-center-column"
    >
      {props.pageEditorHost}
    </div>
    : chapterView?.chapter === undefined ? null : <div
      id="elce-remix-chapter-settings-host"
      className="elce-remix-center-column"
    >
      {renderChapterSettings({
        chapter: chapterView.chapter,
        actions: props.actions,
        textFieldFeature: createLearningTextFieldFeature(
          chapterView.profileProperties,
          chapterView.scenarioPages,
        ),
      })}
    </div>

  const properties = <IsolatedRegion
    id="elce-properties-content-region"
    controller={props.unitRegion.controller}
    kinds={[]}
    signature={[
      props.view.selectedPageId,
      props.view.selectedChapterId,
      props.view.catalogTab,
      props.sidePanelTab,
      props.appearanceTarget.kind,
      props.appearanceTarget.kind === 'page' ? props.appearanceTarget.pageId : null,
      props.appearanceTarget.kind === 'bdc' ? props.appearanceTarget.bdcId : null,
      props.clipboardTab,
      props.profileTokenTargetId,
      props.selectedInlineLabel,
    ]}
    render={() => renderLearningContentCatalogPanel({
      actions: props.actions,
      unitRegion: props.unitRegion,
      selectedPageId: props.view.selectedPageId,
      responsivePanel: props.responsivePanel,
      panelOpen: panelVisibility.properties,
      onSetPanelVisibility: props.onSetPanelVisibility,
      onSetResponsivePanel: props.onSetResponsivePanel,
      sidePanelTab: props.sidePanelTab,
      adminEnabled: props.adminEnabled ?? false,
      adminThemePanel: props.adminThemePanel ?? EMPTY_ADMIN_THEME_PANEL,
      appearanceTarget: props.appearanceTarget,
      onSetSidePanelTab: props.onSetSidePanelTab,
      profileTokenTargetId: props.profileTokenTargetId,
      selectedInlineLabel: props.selectedInlineLabel,
      scenario: scenarioProps,
      clipboardTab,
      dropTarget: props.dropTarget,
      getDraggedEntry: props.getDraggedEntry,
      onSetClipboardTab: setClipboardTab,
      onSetDropTarget: props.onSetDropTarget,
      onSetDraggedEntry: props.onSetDraggedEntry,
      onOpenAppearanceTarget: props.onOpenAppearanceTarget,
    })}
  />

  return renderEditorFrame({
    leftPanel: renderScenarioPanel(scenarioProps),
    center,
    rightPanel: properties,
    workspaceAction: null,
    workspaceOverlay: null,
    panelVisibility,
    propertiesPanelLabel: 'Presse-papiers',
    visible: props.visible,
    editable: props.editable,
    onSetPanelVisibility: (panel: WorkspacePanelName, open: boolean, triggerId?: string) => {
      if (props.onSetPanelVisibility !== undefined) props.onSetPanelVisibility(panel, open, triggerId)
      else props.onSetResponsivePanel(open ? panel : null, triggerId)
    },
    onPreview: props.onPreview,
    previewError: props.previewError,
    exportBusy: props.exportBusy,
    exportKind: props.exportKind ?? null,
    exportError: props.exportError,
    exportNotice: props.exportNotice,
  })
}

/** Starts a native page or chapter drag and stores its typed source. */
function beginPageDrag(event: DragEvent, entry: ScenarioEntry, setDraggedEntry: (entry: ScenarioEntry | null) => void): void {
  const transfer = event.dataTransfer
  if (transfer === null) return
  setDraggedEntry(entry)
  transfer.effectAllowed = 'move'
  switch (entry.kind) {
    case SCENARIO_ENTRY_KIND.PAGE:
      transfer.setData('text/plain', entry.pageId)
      return
    case SCENARIO_ENTRY_KIND.CHAPTER:
      transfer.setData('text/plain', entry.chapterId)
      return
  }
}

/** Clears transient drag state after the browser ends a page or chapter drag. */
function finishPageDrag(
  setDraggedEntry: (entry: ScenarioEntry | null) => void,
  setDropTarget: (targetId: string | null) => void,
): void {
  setDraggedEntry(null)
  setDropTarget(null)
}

/** Accepts a page or chapter drag at a root insertion separator. */
function dragOverRoot(
  event: DragEvent,
  targetId: string,
  getDraggedEntry: () => ScenarioEntry | null,
  setDropTarget: (targetId: string | null) => void,
): void {
  if (getDraggedEntry() === null) return
  const transfer = event.dataTransfer
  if (transfer === null) return
  event.preventDefault()
  event.stopPropagation()
  transfer.dropEffect = 'move'
  setDropTarget(targetId)
}

/** Accepts only a page at a chapter or catalog insertion separator. */
function dragOverPage(
  event: DragEvent,
  targetId: string,
  getDraggedEntry: () => ScenarioEntry | null,
  setDropTarget: (targetId: string | null) => void,
): void {
  const entry = getDraggedEntry()
  switch (entry?.kind) {
    case SCENARIO_ENTRY_KIND.PAGE:
      break
    case SCENARIO_ENTRY_KIND.CHAPTER:
      event.stopPropagation()
      return
    default:
      return
  }
  const transfer = event.dataTransfer
  if (transfer === null) return
  event.preventDefault()
  event.stopPropagation()
  transfer.dropEffect = 'move'
  setDropTarget(targetId)
}

/** Clears the active insertion line after the pointer leaves its separator. */
function dragLeaveSeparator(event: DragEvent, setDropTarget: (targetId: string | null) => void): void {
  const currentTarget = event.currentTarget
  if (currentTarget instanceof Node && event.relatedTarget instanceof Node && currentTarget.contains(event.relatedTarget)) return
  setDropTarget(null)
}

/** Applies a page or chapter move to one mixed scenario entry list. */
function dropScenarioEntry(event: DragEvent, placement: ScenarioEntryPlacement, props: EditorWorkspaceViewProps): void {
  const entry = props.getDraggedEntry()
  switch (entry?.kind) {
    case SCENARIO_ENTRY_KIND.PAGE:
      event.preventDefault()
      event.stopPropagation()
      props.onMovePage(entry.pageId, placement.parentChapterId === null
        ? { kind: PAGE_LOCATION.SCENARIO, index: placement.index }
        : { kind: PAGE_LOCATION.CHAPTER, chapterId: placement.parentChapterId, index: placement.index })
      finishPageDrag(props.onSetDraggedEntry, props.onSetDropTarget)
      return
    case SCENARIO_ENTRY_KIND.CHAPTER:
      event.preventDefault()
      event.stopPropagation()
      props.onMoveChapter(entry.chapterId, placement.index, placement.parentChapterId)
      finishPageDrag(props.onSetDraggedEntry, props.onSetDropTarget)
      return
    default:
      return
  }
}

/** Applies a page move within or between page lists using its explicit placement. */
function dropPageEntry(event: DragEvent, placement: PagePlacement, props: EditorWorkspaceViewProps): void {
  const entry = props.getDraggedEntry()
  switch (entry?.kind) {
    case SCENARIO_ENTRY_KIND.PAGE:
      event.preventDefault()
      event.stopPropagation()
      props.onMovePage(entry.pageId, placement)
      finishPageDrag(props.onSetDraggedEntry, props.onSetDropTarget)
      return
    case SCENARIO_ENTRY_KIND.CHAPTER:
      event.stopPropagation()
      return
    default:
      return
  }
}

import type { RemixNode } from 'remix/component'
import type { ScenarioEntry } from '../organization/learning-scenario-entry-types'
import type { LearningEditorFacade } from './learning-editor-facade'
import type { EditorWorkspaceViewModel } from './learning-authoring-service'
import type { ChapterId, PageId } from '../../../core/document/content-document-types'
import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'
import type { PagePlacement } from '../organization/learning-page-placement'
import type { InlineTextLabelSelection } from '../profile/authoring/profile-token-events'
import type { ProfileDefinition } from '../profile/domain/learning-profile-types'
import type { ClipboardTab } from './learning-authoring-config'
import type { EditorPanelName, EditorPanelVisibility } from '../../../core/authoring/layout/editor-frame'
import type { LearningAdminThemePanelProps } from './learning-admin-theme-panel'
import type { ScenarioUnitRegion } from './scenario-panel-types'

export interface LearningWorkspaceUiState {
  readonly summarySettingsOpen: boolean
  readonly clipboardTab: ClipboardTab
  readonly profileDraft: ProfileDefinition | null
  readonly profileTokenTargetId: string | null
  readonly selectedInlineLabel: InlineTextLabelSelection | null
  readonly draggedEntry: DraggedScenarioEntry
  readonly authoringError: string | null
  readonly previewError: string | null
  readonly sidePanelTab: SidePanelTab
  readonly appearanceTarget: AppearanceTarget
  readonly dropTarget: string | null
}

export interface LearningWorkspaceStateReader {
  getState(): LearningWorkspaceUiState
  subscribeToSummaryProfile(listener: () => void): () => void
}

export type ResponsivePanel = 'outline' | 'properties' | null
export type WorkspacePanelName = EditorPanelName
export type WorkspacePanelVisibility = EditorPanelVisibility
export type SidePanelTab = 'clipboard' | 'variables' | 'style' | 'admin'
export type DraggedScenarioEntry = ScenarioEntry | null

export interface EditorWorkspaceViewProps {
  readonly view: EditorWorkspaceViewModel
  readonly workspaceState: LearningWorkspaceStateReader
  readonly actions: LearningEditorFacade
  readonly pageEditorHost: RemixNode
  readonly responsivePanel: ResponsivePanel
  readonly panelVisibility?: WorkspacePanelVisibility
  readonly sidePanelTab: SidePanelTab
  readonly appearanceTarget: AppearanceTarget
  readonly adminEnabled?: boolean
  readonly adminThemePanel?: LearningAdminThemePanelProps
  readonly summarySettingsOpen: boolean
  readonly clipboardTab?: ClipboardTab
  readonly profileDraft?: ProfileDefinition | null
  readonly getProfileDraft?: () => ProfileDefinition | null
  readonly profileTokenTargetId: string | null
  readonly selectedInlineLabel: InlineTextLabelSelection | null
  readonly authoringError: string | null
  readonly dropTarget: string | null
  readonly visible: boolean
  readonly editable?: boolean
  readonly onSetResponsivePanel: (panel: ResponsivePanel, triggerId?: string) => void
  readonly onSetPanelVisibility?: (panel: WorkspacePanelName, open: boolean, triggerId?: string) => void
  readonly onSetSidePanelTab: (tab: SidePanelTab) => void
  readonly onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void
  readonly onSetSummarySettingsOpen: (open: boolean) => void
  readonly onSetClipboardTab?: (tab: ClipboardTab) => void
  readonly onSetProfileDraft?: (profile: ProfileDefinition | null) => void
  readonly onSetAuthoringError: (error: string | null) => void
  readonly onSetDropTarget: (targetId: string | null) => void
  readonly onSetDraggedEntry: (entry: DraggedScenarioEntry) => void
  readonly getDraggedEntry: () => DraggedScenarioEntry
  readonly onPreview: () => void
  readonly previewError: string | null
  readonly exportBusy: boolean
  readonly exportKind?: 'sighty' | 'scorm' | null
  readonly exportError: string | null
  readonly exportNotice: string | null
  readonly onMovePage: (pageId: PageId, placement: PagePlacement) => void
  readonly onMoveChapter: (chapterId: ChapterId, index: number, parentChapterId?: ChapterId | null) => void
  /** The scenario list reads the document itself and ignores gestures that do not concern it. */
  readonly unitRegion: ScenarioUnitRegion
}

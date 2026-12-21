import type { LearningEditorFacade } from './learning-editor-facade'
import type { ScenarioUnitRegion } from './scenario-panel-types'
import type { ResponsivePanel } from './learning-workspace-types'
import type { AppearanceTarget } from '../commands/learning-document-command-types'
import type { PageId } from '../../../core/document/content-document-types'
import type { SidePanelTab } from './learning-workspace-types'
import type { WorkspacePanelName } from './learning-workspace-types'
import type { InlineTextLabelSelection } from '../profile/authoring/profile-token-events'
import type { ClipboardTab } from './learning-authoring-config'
import type { DraggedScenarioEntry } from './learning-workspace-types'
import type { ScenarioPanelProps } from './scenario-panel-types'
import type { LearningAdminThemePanelProps } from './learning-admin-theme-panel'

export interface LearningContentCatalogPanelProps {
  readonly actions: LearningEditorFacade
  readonly unitRegion: ScenarioUnitRegion
  readonly selectedPageId: PageId | null
  readonly responsivePanel: ResponsivePanel
  readonly panelOpen?: boolean
  readonly onSetPanelVisibility?: (panel: WorkspacePanelName, open: boolean) => void
  readonly onSetResponsivePanel: (panel: ResponsivePanel, triggerId?: string) => void
  readonly sidePanelTab: SidePanelTab
  readonly adminEnabled: boolean
  readonly adminThemePanel: LearningAdminThemePanelProps
  readonly appearanceTarget: AppearanceTarget
  readonly onSetSidePanelTab: (tab: SidePanelTab) => void
  readonly profileTokenTargetId: string | null
  readonly selectedInlineLabel: InlineTextLabelSelection | null
  readonly scenario: ScenarioPanelProps
  readonly clipboardTab: ClipboardTab
  readonly dropTarget: string | null
  readonly getDraggedEntry: () => DraggedScenarioEntry
  readonly onSetClipboardTab: (tab: ClipboardTab) => void
  readonly onSetDropTarget: (targetId: string | null) => void
  readonly onSetDraggedEntry: (entry: DraggedScenarioEntry) => void
  readonly onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void
}

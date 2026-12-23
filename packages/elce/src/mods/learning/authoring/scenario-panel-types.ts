import type { PageId, ChapterId } from '../../../core/document/content-document-types'
import type { PagePlacement } from '../organization/learning-page-placement'
import type { ScenarioEntryPlacement } from '../organization/learning-scenario-entry-types'
import type { DraggedScenarioEntry } from './learning-workspace-types'
import type { ScenarioViewModel } from './learning-authoring-service'
import type {
  ChapterSettingsViewModel,
  LearningAppearanceViewModel,
  LearningCatalogViewModel,
  LearningSummaryProfileViewModel,
} from './learning-authoring-service'
import type { LearningEditorFacade } from './learning-editor-facade'
import type { UnitControllerLike } from '../../../core/units/controller-unit-change-source'
import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'
import type { WorkspacePanelName, WorkspacePanelVisibility } from './learning-workspace-types'

export type LearningResponsivePanel = 'outline' | 'properties' | null

/** Lets the scenario list read the current document itself and redraw on the commits that concern it. */
export interface ScenarioUnitRegion {
  /** The controller whose commits redraw the list. */
  readonly controller: UnitControllerLike
  /** Builds the Scenario rows from the controller's current unit snapshot. */
  readonly currentView: () => ScenarioViewModel
  /** Selects catalogue rows from their owning units and the current page placement. */
  readonly currentCatalogView: () => LearningCatalogViewModel
  /** Selects one appearance scope and the units it inherits from. */
  readonly currentAppearanceView: (target: AppearanceTarget) => LearningAppearanceViewModel
  /** Selects only the unit values shown in Chapter Settings. */
  readonly currentChapterView: () => ChapterSettingsViewModel
  /** Selects only the units used by the Summary and profile settings panel. */
  readonly currentSummaryProfileView: () => LearningSummaryProfileViewModel
}

export interface LearningScenarioWorkspaceProps {
  readonly selectedPageId: PageId | null
  readonly selectedChapterId: ChapterId | null
  readonly actions: Pick<LearningEditorFacade,
    'createChapter' | 'createEvaluationChapter' | 'createPage' | 'selectPage' | 'deletePage' | 'selectChapter' | 'deleteChapter' | 'movePage'
  >
  readonly responsivePanel: LearningResponsivePanel
  readonly panelVisibility?: WorkspacePanelVisibility
  readonly summarySettingsOpen: boolean
  readonly dropTarget: string | null
  readonly onSetSummarySettingsOpen: (open: boolean) => void
  readonly onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void
  readonly onSetResponsivePanel: (panel: LearningResponsivePanel, triggerId?: string) => void
  readonly onSetPanelVisibility?: (panel: WorkspacePanelName, open: boolean) => void
  /** Where the scenario list reads the document: it is drawn in an isolated region that follows the controller. */
  readonly unitRegion: ScenarioUnitRegion
}

export interface ScenarioPanelProps {
  readonly workspace: LearningScenarioWorkspaceProps
  readonly getDraggedEntry: () => DraggedScenarioEntry
  readonly onSetDropTarget: (targetId: string | null) => void
  readonly onDragStartPage: (event: DragEvent, pageId: PageId) => void
  readonly onDragStartChapter: (event: DragEvent, chapterId: ChapterId) => void
  readonly onDragEnd: () => void
  readonly onDragOverPage: (event: DragEvent, targetId: string) => void
  readonly onDragOverScenarioEntry: (event: DragEvent, targetId: string) => void
  readonly onDropScenarioEntry: (event: DragEvent, placement: ScenarioEntryPlacement) => void
  readonly onDropPage: (event: DragEvent, placement: PagePlacement) => void
  readonly onDragLeave: (event: DragEvent) => void
}

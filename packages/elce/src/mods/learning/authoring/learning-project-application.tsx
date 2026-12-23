import type { Handle, RemixNode } from 'remix/component'
import { LearningEditorContextProvider } from '../composition/learning-editor-context'
import type { LearningEditorFacade } from './learning-editor-facade'
import { CATALOG_TAB, INLINE_TEXT_LABEL_SELECTION_EVENT } from './learning-authoring-config'
import type { ClipboardTab } from './learning-authoring-config'
import { renderCoreProjectApplication } from '../../../core/authoring/layout/project-application'
import { createEditorPanelFacade } from '../../../core/authoring/layout/editor-panel-facade'
import { followAuthoringMenus } from '../../../core/authoring/menus/authoring-menu-facade'
import { renderEditorWorkspace } from './learning-workspace'
import { createLearningWorkspaceState } from './learning-workspace-state-facade'
import { createLearningProjectView } from './learning-project-view-facade'
import { createLearningPreview } from './learning-preview-facade'
import { createLearningAdminThemeFacade } from './learning-admin-theme-facade'
import { createLearningExportFacade } from './learning-export-facade'
import type { ScormVersion } from '../../../scorm/scorm-types'
import { LearningPageEditor } from './learning-page-editor'
import type { DraggedScenarioEntry, SidePanelTab } from './learning-workspace-types'
import type { ProjectApplicationView, ProjectApplicationWorkspaceState } from './learning-project-application-types'
import type { AppearanceTarget } from '../commands/learning-document-command-types'
import type { InlineTextLabelSelectionEventDetail } from '../profile/authoring/profile-token-events'
import type { ProfileDefinition } from '../profile/domain/learning-profile-types'

/** Renders project management and the native Remix authoring workspace. */
export function LearningProjectApplication(handle: Handle) {
  const { controller, actions } = handle.context.get(LearningEditorContextProvider)
  if (controller === null || actions === null) {
    return () => <div
      id="elce-remix-project-app"
    />
  }

  const project = createLearningProjectView(controller, actions.authoring)
  const learningWorkspaceState = createLearningWorkspaceState()
  const panelController = createEditorPanelFacade({
    initialWidth: window.innerWidth,
    getWidth: () => window.innerWidth,
    update: () => handle.update(),
  })
  const setResponsivePanel = panelController.setResponsivePanel
  const setPanelVisibility = panelController.setPanelVisibility
  const adminEnabled = window.__ELCE_ADMIN_ENABLED__ === true
  const adminThemes = createLearningAdminThemeFacade(() => { void handle.update() })
  const popupPreview = createLearningPreview(controller, actions, () => adminThemes.stylesheet)
  const stopAdminStylesheetEvents = adminThemes.stylesheetChanged.subscribe(({ projectId, cssText }) => {
    popupPreview.notifyThemeStylesheet(projectId, cssText)
  })
  const exportFacade = createLearningExportFacade(() => { void handle.update() })
  adminThemes.setProject(project.view.activeProject?.id ?? null, adminEnabled)
  const setSidePanelTab = (tab: SidePanelTab): void => {
    if (tab === 'variables') actions.selectCatalogTab(CATALOG_TAB.PROFILE)
    if (learningWorkspaceState.sidePanelTab === tab) return
    learningWorkspaceState.sidePanelTab = tab
    void handle.update()
  }
  const setClipboardTab = (tab: ClipboardTab): void => {
    if (learningWorkspaceState.clipboardTab === tab) return
    learningWorkspaceState.clipboardTab = tab
    learningWorkspaceState.dropTarget = null
    void handle.update()
  }
  const openAppearanceTarget = (target: AppearanceTarget, triggerId: string): void => {
    learningWorkspaceState.appearanceTarget = target
    learningWorkspaceState.sidePanelTab = 'style'
    setResponsivePanel('properties', triggerId)
  }
  const setDropTarget = (targetId: string | null): void => {
    if (learningWorkspaceState.dropTarget === targetId) return
    learningWorkspaceState.dropTarget = targetId
    void handle.update()
  }
  const setSummarySettingsOpen = (open: boolean): void => {
    learningWorkspaceState.summarySettingsOpen = open
    learningWorkspaceState.profileDraft = null
    learningWorkspaceState.authoringError = null
    void handle.update()
  }
  /** Keeps profile-property edits in the Summary panel until its Save action. */
  const setProfileDraft = (profile: ProfileDefinition | null): void => {
    learningWorkspaceState.profileDraft = profile
  }
  /** Keeps profile-variable insertion available only for the active text target. */
  const setProfileTokenTarget = (targetId: string | null): void => {
    const targetIsCurrent = learningWorkspaceState.profileTokenTargetId === targetId
    if (targetId !== null) {
      learningWorkspaceState.sidePanelTab = 'variables'
      if (project.view.workspace.catalogTab !== CATALOG_TAB.PROFILE) actions.selectCatalogTab(CATALOG_TAB.PROFILE)
      if (targetIsCurrent) {
        void handle.update()
        return
      }
    }
    if (targetIsCurrent) return
    learningWorkspaceState.profileTokenTargetId = targetId
    if (targetId === null && project.view.workspace.catalogTab === CATALOG_TAB.PROFILE) {
      actions.selectCatalogTab(CATALOG_TAB.AVAILABLE_BDCS)
    }
    void handle.update()
  }
  const handleInlineTextLabelSelection = (event: Event): void => {
    const detail = (event as CustomEvent<InlineTextLabelSelectionEventDetail>).detail
    if (detail === undefined) return
    learningWorkspaceState.selectedInlineLabel = detail.selection === null
      ? null
      : { targetId: detail.targetId, ...detail.selection }
    if (detail.selection !== null) {
      setProfileTokenTarget(detail.targetId)
      if (!panelController.visibility.properties) setPanelVisibility('properties', true)
    }
    void handle.update()
  }
  const setAuthoringError = (error: string | null): void => {
    learningWorkspaceState.authoringError = error
  }
  const setDraggedEntry = (entry: DraggedScenarioEntry): void => {
    learningWorkspaceState.draggedEntry = entry
  }
  /** Opens the active project's reader through the shared preview host. */
  const openPreview = (): void => {
    learningWorkspaceState.previewError = popupPreview.open() ? null : 'Le navigateur a bloqué la fenêtre de lecture.'
    void handle.update()
  }
  /** Opens the export choices from the project title bar. */
  const openExportDialog = (): void => {
    const dialog = document.getElementById('elce-export-dialog') as HTMLDialogElement | null
    if (dialog !== null && !dialog.open) dialog.showModal()
  }
  /** Closes the shared export choices dialog. */
  const closeExportDialog = (): void => {
    const dialog = document.getElementById('elce-export-dialog') as HTMLDialogElement | null
    if (dialog?.open === true) dialog.close()
  }
  /** Packages the current actor snapshot and downloads it without saving or initializing it. */
  const exportScenario = (): void => {
    closeExportDialog()
    const context = controller.getSnapshot().context
    if (context.activeProject === null || context.projectStatus !== 'active' || context.editAccess !== 'active') return
    exportFacade.exportSighty(context.units.view(), context.mediaSources)
  }
  /** Builds the existing Sighty archive, then lets the dedicated SCORM CLI package it. */
  const exportScorm = (version: ScormVersion, monoSco: boolean): void => {
    closeExportDialog()
    const context = controller.getSnapshot().context
    if (context.activeProject === null || context.projectStatus !== 'active' || context.editAccess !== 'active') return
    exportFacade.exportScorm(context.units.view(), context.mediaSources, version, monoSco)
  }
  /** Routes either button or shortcut through the same controller gesture. */
  const runHistoryAction = (kind: 'undo' | 'redo'): void => {
    if (project.view.activeProject === null || project.view.projectStatus !== 'active' || project.view.editAccess !== 'active') return
    if (kind === 'undo') commitFocusedInlineTitle()
    if (kind === 'undo') actions.core.undo()
    else actions.core.redo()
  }
  handle.queueTask(() => {
    const subscription = controller.subscribe((snapshot) => {
      const previousProjectId = project.view.activeProject?.id ?? null
      if (!project.update(snapshot)) return
      const nextProjectId = project.view.activeProject?.id ?? null
      if (previousProjectId !== nextProjectId) {
        adminThemes.setProject(nextProjectId, adminEnabled)
        learningWorkspaceState.appearanceTarget = { kind: 'document' }
        learningWorkspaceState.profileDraft = null
      }
      void handle.update()
    })
    const stopMenus = followAuthoringMenus(
      { getRoot: () => document.getElementById('elce-project-menu') },
      { getRoot: () => document.getElementById('elce-scenario-add') },
    )
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && panelController.responsivePanel !== null) setResponsivePanel(null)
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return
      if (project.view.activeProject === null || project.view.projectStatus !== 'active' || project.view.editAccess !== 'active') return
      event.preventDefault()
      event.stopPropagation()
      runHistoryAction(event.shiftKey ? 'redo' : 'undo')
    }
    /** Refreshes Undo availability for drafts owned by the inline title field. */
    const handleInput = (event: Event): void => {
      const input = event.target
      if (!(input instanceof HTMLInputElement) || !isInlineTitle(input)) return
      void handle.update()
    }
    /** Tracks the text or rich-text field whose profile variable can be inserted. */
    const handleProfileTokenFocusIn = (event: FocusEvent): void => {
      if (event.target instanceof Element) {
        const target = event.target.closest<HTMLElement>('[data-elce-profile-token-target="true"]')
        if (target !== null && target.id.length > 0) {
          setProfileTokenTarget(target.id)
          return
        }
        if (event.target.closest('#elce-properties, #elce-properties-toggle') !== null) return
      }
      setProfileTokenTarget(null)
    }
    /** Clears the insertion context when the author clicks outside its field and panel. */
    const handleProfileTokenPointerDown = (event: PointerEvent): void => {
      if (!(event.target instanceof Element)) {
        setProfileTokenTarget(null)
        return
      }
      if (event.target.closest('[data-elce-profile-token-target="true"]') !== null
        || event.target.closest('#elce-properties, #elce-properties-toggle') !== null) return
      setProfileTokenTarget(null)
    }
    document.addEventListener('drop', preventUnclaimedFileNavigation)
    const handleResize = (): void => {
      const nextWidth = window.innerWidth
      panelController.resize(nextWidth)
      void handle.update()
    }
    document.addEventListener('keydown', handleKeyDown, true)
    document.addEventListener('input', handleInput)
    document.addEventListener('focusin', handleProfileTokenFocusIn, true)
    document.addEventListener('pointerdown', handleProfileTokenPointerDown, true)
    document.addEventListener(INLINE_TEXT_LABEL_SELECTION_EVENT, handleInlineTextLabelSelection)
    window.addEventListener('resize', handleResize)
    const dispose = (): void => {
      subscription.unsubscribe()
      stopAdminStylesheetEvents()
      adminThemes.dispose()
      document.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('input', handleInput)
      document.removeEventListener('focusin', handleProfileTokenFocusIn, true)
      document.removeEventListener('pointerdown', handleProfileTokenPointerDown, true)
      document.removeEventListener(INLINE_TEXT_LABEL_SELECTION_EVENT, handleInlineTextLabelSelection)
      document.removeEventListener('drop', preventUnclaimedFileNavigation)
      stopMenus()
      window.removeEventListener('resize', handleResize)
      popupPreview.destroy()
    }
    handle.signal.addEventListener('abort', dispose, { once: true })
  })

  const unitRegion = {
    controller,
    currentView: () => actions.authoring.selectScenarioViewModel(controller.getSnapshot()),
    currentCatalogView: () => actions.authoring.selectCatalogViewModel(controller.getSnapshot()),
    currentAppearanceView: (target: AppearanceTarget) => actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), target),
    currentChapterView: () => actions.authoring.selectChapterSettingsViewModel(controller.getSnapshot()),
    currentSummaryProfileView: () => actions.authoring.selectSummaryProfileViewModel(controller.getSnapshot()),
  }

  return () => {
    const exportView = exportFacade.getView()
    return renderApplication(project.view, actions, {
    workspaceState: learningWorkspaceState,
    unitRegion,
    responsivePanel: panelController.responsivePanel,
    panelVisibility: panelController.visibility,
    sidePanelTab: learningWorkspaceState.sidePanelTab,
    appearanceTarget: learningWorkspaceState.appearanceTarget,
    adminEnabled,
    adminThemePanel: {
      ...adminThemes.getView(),
      onNameChange: (name) => adminThemes.setName(name),
      onCreate: () => { void adminThemes.create() },
      onDelete: (themeId) => { void adminThemes.delete(themeId) },
      onAssign: (themeId, assigned) => adminThemes.assign(themeId, assigned),
      onActivate: (themeId, active) => adminThemes.activate(themeId, active),
    },
    summarySettingsOpen: learningWorkspaceState.summarySettingsOpen,
    clipboardTab: learningWorkspaceState.clipboardTab,
    profileDraft: learningWorkspaceState.profileDraft,
    getProfileDraft: () => learningWorkspaceState.profileDraft,
    profileTokenTargetId: learningWorkspaceState.profileTokenTargetId,
    selectedInlineLabel: learningWorkspaceState.selectedInlineLabel,
    authoringError: learningWorkspaceState.authoringError,
    dropTarget: learningWorkspaceState.dropTarget,
    visible: project.view.activeProject !== null && project.view.projectStatus === 'active' && project.view.editAccess === 'active',
    setResponsivePanel,
    setPanelVisibility,
    setSidePanelTab,
    openAppearanceTarget,
    setSummarySettingsOpen,
    setClipboardTab,
    setProfileDraft,
    setAuthoringError,
    setDropTarget,
    setDraggedEntry,
    getDraggedEntry: () => learningWorkspaceState.draggedEntry,
    onPreview: openPreview,
    previewError: learningWorkspaceState.previewError,
    onExport: openExportDialog,
    onCloseExportDialog: closeExportDialog,
    onExportSighty: exportScenario,
    onExportScorm: exportScorm,
    exportBusy: exportView.busy,
    exportKind: exportView.kind,
    exportError: exportView.error,
    exportNotice: exportView.notice,
    movePage: (pageId, placement) => actions.movePage(pageId, placement),
    moveChapter: (chapterId, index, parentChapterId) => actions.moveChapter(chapterId, index, parentChapterId ?? null),
    }, runHistoryAction)
  }
}

/** Prevents the browser from navigating when no authoring target accepts a file drop. */
function preventUnclaimedFileNavigation(event: DragEvent): void {
  if (!event.defaultPrevented && (event.dataTransfer?.files.length ?? 0) > 0) event.preventDefault()
}

/** Identifies the title fields handled by the shared history controls. */
function isInlineTitle(input: HTMLInputElement): boolean {
  return input.classList.contains('elce-inline-title-input')
}

/** Commits the active dirty title before Undo enters the global history. */
function commitFocusedInlineTitle(): void {
  const active = document.activeElement
  if (active instanceof HTMLInputElement && isInlineTitle(active)) active.blur()
}

/** Composes the Learning workspace inside the shared project-management view. */
function renderApplication(
  view: ProjectApplicationView,
  actions: LearningEditorFacade,
  workspace: ProjectApplicationWorkspaceState,
  runHistoryAction: (kind: 'undo' | 'redo') => void,
): RemixNode {
  return renderCoreProjectApplication({
    mod: 'learning',
    view: {
      projects: view.projects,
      activeProject: view.activeProject,
      projectName: view.activeProject === null ? null : view.projectName,
      projectStatus: view.projectStatus,
      projectError: view.projectError,
      accessRecoveryAvailable: view.accessRecoveryAvailable,
      recoverableLocalCopy: view.recoverableLocalCopy,
      editAccess: view.editAccess,
      history: view.history,
      importPending: view.importPending,
      syncStatus: view.syncStatus,
    },
    actions: actions.core,
    editorWorkspace: renderEditorWorkspace({
      view: view.workspace,
      workspaceState: workspace.workspaceState,
      actions,
      pageEditorHost: view.activeProject !== null && view.projectStatus !== 'loading' && view.projectStatus !== 'busy'
        && view.workspace.selectedChapterId === null
        ? <LearningPageEditor onOpenAppearanceTarget={workspace.openAppearanceTarget} />
        : null,
      responsivePanel: workspace.responsivePanel,
      panelVisibility: workspace.panelVisibility,
      sidePanelTab: workspace.sidePanelTab,
      adminEnabled: workspace.adminEnabled,
      adminThemePanel: workspace.adminThemePanel,
      appearanceTarget: workspace.appearanceTarget,
      summarySettingsOpen: workspace.summarySettingsOpen,
      clipboardTab: workspace.clipboardTab,
      profileDraft: workspace.profileDraft,
      getProfileDraft: workspace.getProfileDraft,
      profileTokenTargetId: workspace.profileTokenTargetId,
      selectedInlineLabel: workspace.selectedInlineLabel,
      authoringError: workspace.authoringError,
      dropTarget: workspace.dropTarget,
      visible: view.activeProject !== null && view.projectStatus !== 'loading' && view.projectStatus !== 'busy',
      editable: view.activeProject !== null && view.projectStatus === 'active' && view.editAccess === 'active',
      onSetResponsivePanel: workspace.setResponsivePanel,
      onSetPanelVisibility: workspace.setPanelVisibility,
      onSetSidePanelTab: workspace.setSidePanelTab,
      onOpenAppearanceTarget: workspace.openAppearanceTarget,
      onSetSummarySettingsOpen: workspace.setSummarySettingsOpen,
      onSetClipboardTab: workspace.setClipboardTab,
      onSetProfileDraft: workspace.setProfileDraft,
      onSetAuthoringError: workspace.setAuthoringError,
      onSetDropTarget: workspace.setDropTarget,
      onSetDraggedEntry: workspace.setDraggedEntry,
      getDraggedEntry: workspace.getDraggedEntry,
      onPreview: workspace.onPreview,
      previewError: workspace.previewError,
      exportBusy: workspace.exportBusy,
      exportKind: workspace.exportKind,
      exportError: workspace.exportError,
      exportNotice: workspace.exportNotice,
      onMovePage: workspace.movePage,
      onMoveChapter: workspace.moveChapter,
      unitRegion: workspace.unitRegion,
    }),
    export: {
      onExport: workspace.onExport,
      onCloseExportDialog: workspace.onCloseExportDialog,
      onExportSighty: workspace.onExportSighty,
      onExportScorm: workspace.onExportScorm,
      exportBusy: workspace.exportBusy,
    },
    runHistoryAction,
  })
}

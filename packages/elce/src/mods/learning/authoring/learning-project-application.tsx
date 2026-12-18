import type { Handle, RemixNode } from 'remix/component'
import type { SnapshotFrom } from 'xstate'
import { isImportChange, type controllerMachine } from '../../../app/controller/controller-machine'
import { LearningEditorContextProvider } from '../composition/learning-editor-context'
import type { LearningEditorFacade } from './learning-editor-facade'
import { editorViewModelEqual, type LearningAuthoringService } from './learning-authoring-service'
import { CATALOG_TAB } from './learning-authoring-config'
import type { ClipboardTab } from './learning-authoring-config'
import { PopupPreviewHost } from '../../../core/preview/popup-preview-host'
import { learningDocumentService } from '../document/learning-document-service'
import type { LearningDocument } from '../document/learning-document'
import type { LearningDocumentData } from '../document/learning-document-types'
import { renderCoreProjectApplication } from '../../../core/authoring/layout/project-application'
import { createEditorPanelController } from '../../../core/authoring/layout/editor-panel-controller'
import { installOutsideMenuDismissal } from '../../../core/authoring/menus/outside-menu-dismissal'
import {
  downloadLearningSightyPackage,
  requestLearningSightyPackage,
} from '../persistence/learning-sighty-export-client'
import {
  downloadLearningScormPackage,
  requestLearningScormPackage,
} from '../persistence/learning-scorm-export-client'
import type { ScormVersion } from '../../../scorm/scorm-types'
import { LearningWorkspaceState, renderEditorWorkspace } from './learning-workspace'
import { LearningPageEditor } from './learning-page-editor'
import type { DraggedScenarioEntry, SidePanelTab } from './learning-workspace-types'
import type { ProjectApplicationView, ProjectApplicationWorkspaceState } from './learning-project-application-types'
import type { AppearanceTarget } from '../commands/learning-document-command-types'
import { INLINE_TEXT_LABEL_SELECTION_EVENT, type InlineTextLabelSelectionEventDetail } from '../profile/authoring/profile-token-events'
import type { ProfileDefinition } from '../profile/domain/learning-profile-types'
import { LearningProjectApiClient } from '../persistence/learning-project-api-client'
import type { LearningTheme, LearningThemeSettings } from '../themes/theme-types'

const learningPreviewDocumentCodec = {
  encode: (document: LearningDocument) => document.toJSON(),
  decode: (payload: unknown) => learningDocumentService.readDocument(payload),
}

/** Renders project management and the native Remix authoring workspace. */
export function LearningProjectApplication(handle: Handle) {
  const { controller, actions } = handle.context.get(LearningEditorContextProvider)
  if (controller === null || actions === null) {
    return () => <div
      id="elce-remix-project-app"
    />
  }

  let view = selectProjectView(controller.getSnapshot(), actions.authoring)
  const learningWorkspaceState = new LearningWorkspaceState()
  const panelController = createEditorPanelController({
    initialWidth: window.innerWidth,
    getWidth: () => window.innerWidth,
    update: () => handle.update(),
  })
  const setResponsivePanel = panelController.setResponsivePanel
  const setPanelVisibility = panelController.setPanelVisibility
  let sidePanelTab: SidePanelTab = 'clipboard'
  let appearanceTarget: AppearanceTarget = { kind: 'document' }
  let appearanceProjectId = view.activeProject?.id ?? null
  let authoringError: string | null = null
  let dropTarget: string | null = null
  let previewError: string | null = null
  let exportBusy = false
  let exportKind: 'sighty' | 'scorm' | null = null
  let exportError: string | null = null
  let exportNotice: string | null = null
  let popupPreviewHost: PopupPreviewHost<LearningDocument, LearningDocumentData> | null = null
  const adminEnabled = window.__ELCE_ADMIN_ENABLED__ === true
  const projectApi = new LearningProjectApiClient()
  let adminThemes: readonly LearningTheme[] = []
  let adminThemeSettings: LearningThemeSettings = { assignedThemeIds: [], activeThemeIds: [] }
  let adminThemeName = ''
  let adminThemeLoading = false
  let adminThemeSaving = false
  let adminThemeError: string | null = null
  let themeProjectId: string | null = null
  let themeStylesheetEventRevision = 0
  let adminStylesheet = ''
  let stopWatchingThemeStylesheet: (() => void) | null = null
  const watchProjectThemeStylesheet = (projectId: string | null): void => {
    stopWatchingThemeStylesheet?.()
    stopWatchingThemeStylesheet = null
    themeProjectId = projectId
    adminStylesheet = ''
    if (projectId === null) return
    const readRevision = themeStylesheetEventRevision
    stopWatchingThemeStylesheet = projectApi.watchProjectStylesheet(projectId, (cssText) => {
      if (themeProjectId !== projectId) return
      themeStylesheetEventRevision += 1
      adminStylesheet = cssText
      popupPreviewHost?.notifyThemeStylesheet(projectId, cssText)
    })
    void projectApi.readProjectStylesheet(projectId).then((cssText) => {
      if (themeProjectId !== projectId || themeStylesheetEventRevision !== readRevision) return
      adminStylesheet = cssText
      popupPreviewHost?.notifyThemeStylesheet(projectId, cssText)
    }).catch((cause: unknown) => {
      console.warn('La feuille CSS admin du projet Elcé est indisponible.', cause)
    })
  }
  const loadAdminThemes = async (projectId: string | null): Promise<void> => {
    adminThemeError = null
    adminThemes = []
    adminThemeSettings = { assignedThemeIds: [], activeThemeIds: [] }
    if (!adminEnabled || projectId === null) {
      adminThemeLoading = false
      return
    }
    adminThemeLoading = true
    void handle.update()
    try {
      const [themes, settings] = await Promise.all([
        projectApi.listThemes(),
        projectApi.readThemeSettings(projectId),
      ])
      if (view.activeProject?.id !== projectId) return
      adminThemes = themes
      adminThemeSettings = settings
    } catch (cause: unknown) {
      if (view.activeProject?.id === projectId) {
        adminThemeError = cause instanceof Error ? cause.message : 'Le catalogue CSS n’a pas pu être chargé.'
      }
    } finally {
      if (view.activeProject?.id === projectId) {
        adminThemeLoading = false
        void handle.update()
      }
    }
  }
  const saveAdminThemeSettings = async (settings: LearningThemeSettings): Promise<void> => {
    const projectId = view.activeProject?.id
    if (projectId === undefined || adminThemeSaving) return
    adminThemeSaving = true
    adminThemeSettings = settings
    adminThemeError = null
    void handle.update()
    try {
      adminThemeSettings = await projectApi.setThemeSettings(projectId, settings)
    } catch (cause: unknown) {
      const error = cause instanceof Error ? cause.message : 'Le décor du document n’a pas pu être enregistré.'
      await loadAdminThemes(projectId)
      adminThemeError = error
    } finally {
      adminThemeSaving = false
      void handle.update()
    }
  }
  const createAdminTheme = async (): Promise<void> => {
    const name = adminThemeName.trim()
    if (name.length === 0 || adminThemeSaving) return
    adminThemeSaving = true
    adminThemeError = null
    void handle.update()
    try {
      await projectApi.createTheme(name)
      adminThemeName = ''
      await loadAdminThemes(view.activeProject?.id ?? null)
    } catch (cause: unknown) {
      adminThemeError = cause instanceof Error ? cause.message : 'Le fichier CSS n’a pas pu être créé.'
    } finally {
      adminThemeSaving = false
      void handle.update()
    }
  }
  const deleteAdminTheme = async (themeId: string): Promise<void> => {
    if (adminThemeSaving) return
    adminThemeSaving = true
    adminThemeError = null
    void handle.update()
    try {
      await projectApi.deleteTheme(themeId)
      await loadAdminThemes(view.activeProject?.id ?? null)
    } catch (cause: unknown) {
      adminThemeError = cause instanceof Error ? cause.message : 'Le fichier CSS n’a pas pu être supprimé.'
    } finally {
      adminThemeSaving = false
      void handle.update()
    }
  }
  void loadAdminThemes(view.activeProject?.id ?? null)
  watchProjectThemeStylesheet(view.activeProject?.id ?? null)
  const setSidePanelTab = (tab: SidePanelTab): void => {
    if (tab === 'variables') actions.selectCatalogTab(CATALOG_TAB.PROFILE)
    if (sidePanelTab === tab) return
    sidePanelTab = tab
    void handle.update()
  }
  const setClipboardTab = (tab: ClipboardTab): void => {
    if (learningWorkspaceState.clipboardTab === tab) return
    learningWorkspaceState.clipboardTab = tab
    dropTarget = null
    void handle.update()
  }
  const openAppearanceTarget = (target: AppearanceTarget, triggerId: string): void => {
    appearanceTarget = target
    sidePanelTab = 'style'
    setResponsivePanel('properties', triggerId)
  }
  const setDropTarget = (targetId: string | null): void => {
    if (dropTarget === targetId) return
    dropTarget = targetId
    void handle.update()
  }
  const setSummarySettingsOpen = (open: boolean): void => {
    learningWorkspaceState.summarySettingsOpen = open
    learningWorkspaceState.profileDraft = null
    authoringError = null
    void handle.update()
  }
  /** Keeps profile-property edits in the Summary panel until its Save action. */
  const setProfileDraft = (profile: ProfileDefinition | null): void => {
    learningWorkspaceState.profileDraft = profile
    void handle.update()
  }
  /** Keeps profile-variable insertion available only for the active text target. */
  const setProfileTokenTarget = (targetId: string | null): void => {
    const targetIsCurrent = learningWorkspaceState.profileTokenTargetId === targetId
    if (targetId !== null) {
      sidePanelTab = 'variables'
      if (view.editor.catalogTab !== CATALOG_TAB.PROFILE) actions.selectCatalogTab(CATALOG_TAB.PROFILE)
      if (targetIsCurrent) {
        void handle.update()
        return
      }
    }
    if (targetIsCurrent) return
    learningWorkspaceState.profileTokenTargetId = targetId
    if (targetId === null && view.editor.catalogTab === CATALOG_TAB.PROFILE) {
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
    authoringError = error
    void handle.update()
  }
  const setDraggedEntry = (entry: DraggedScenarioEntry): void => {
    learningWorkspaceState.draggedEntry = entry
  }
  const openPreview = (): void => {
    previewError = null
    popupPreviewHost ??= new PopupPreviewHost(() => {
      const context = controller.getSnapshot().context
      if (context.activeProject === null) return null
      return {
        projectId: context.activeProject.id,
        document: context.document,
        selectedPageId: context.selection.selectedPageId ?? context.document.pages[0]?.id ?? null,
        stylesheet: adminStylesheet,
      }
    }, learningPreviewDocumentCodec, (listener) => {
      const subscription = controller.subscribe(() => listener())
      return () => subscription.unsubscribe()
    }, PopupPreviewHost.unitChangesOf(controller))
    if (!popupPreviewHost.open()) previewError = 'Le navigateur a bloqué la fenêtre de lecture.'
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
    if (exportBusy || context.activeProject === null || context.projectStatus !== 'active' || context.editAccess !== 'active') return
    const documentSnapshot = context.document
    const mediaSources = context.mediaSources
    exportBusy = true
    exportKind = 'sighty'
    exportError = null
    exportNotice = null
    void handle.update()
    void (async () => {
      try {
        const packageBlob = await requestLearningSightyPackage(documentSnapshot, mediaSources)
        const filename = downloadLearningSightyPackage(packageBlob, documentSnapshot.data.name)
        exportNotice = `Téléchargement de « ${filename} » démarré.`
      } catch (error) {
        exportError = error instanceof Error ? error.message : 'L’export du scénario Elcé a échoué.'
      } finally {
        exportBusy = false
        exportKind = null
        void handle.update()
      }
    })()
  }
  /** Builds the existing Sighty archive, then lets the dedicated SCORM CLI package it. */
  const exportScorm = (version: ScormVersion, monoSco: boolean): void => {
    closeExportDialog()
    const context = controller.getSnapshot().context
    if (exportBusy || context.activeProject === null || context.projectStatus !== 'active' || context.editAccess !== 'active') return
    const documentSnapshot = context.document
    const mediaSources = context.mediaSources
    exportBusy = true
    exportKind = 'scorm'
    exportError = null
    exportNotice = null
    void handle.update()
    void (async () => {
      try {
        const sightyPackage = await requestLearningSightyPackage(documentSnapshot, mediaSources)
        const scormPackage = await requestLearningScormPackage(sightyPackage, documentSnapshot.data.name, version, monoSco)
        const filename = downloadLearningScormPackage(scormPackage.archive, scormPackage.filename)
        exportNotice = monoSco
          ? `Téléchargement de « ${filename} » démarré. Extrayez cette archive pour importer séparément les packages SCORM qu’elle contient.`
          : `Téléchargement de « ${filename} » démarré.`
      } catch (error) {
        exportError = error instanceof Error ? error.message : 'L’export SCORM du scénario Elcé a échoué.'
      } finally {
        exportBusy = false
        exportKind = null
        void handle.update()
      }
    })()
  }
  /** Routes either button or shortcut through the same controller gesture. */
  const runHistoryAction = (kind: 'undo' | 'redo'): void => {
    if (view.activeProject === null || view.projectStatus !== 'active' || view.editAccess !== 'active') return
    if (kind === 'undo') commitFocusedInlineTitle()
    if (kind === 'undo') actions.core.undo()
    else actions.core.redo()
  }
  handle.queueTask(() => {
    const subscription = controller.subscribe((snapshot) => {
      const nextView = selectProjectView(snapshot, actions.authoring)
      if (projectApplicationViewEqual(view, nextView)) return
      const nextProjectId = nextView.activeProject?.id ?? null
      if (appearanceProjectId !== nextProjectId) {
        appearanceProjectId = nextProjectId
        void loadAdminThemes(nextProjectId)
        watchProjectThemeStylesheet(nextProjectId)
        appearanceTarget = { kind: 'document' }
        learningWorkspaceState.profileDraft = null
      }
      view = nextView
      void handle.update()
    })
    const removeProjectMenuDismissal = installOutsideMenuDismissal({
      getRoot: () => document.getElementById('elce-project-menu'),
    })
    const removeScenarioMenuDismissal = installOutsideMenuDismissal({
      getRoot: () => document.getElementById('elce-scenario-add'),
    })
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && panelController.responsivePanel !== null) setResponsivePanel(null)
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return
      if (view.activeProject === null || view.projectStatus !== 'active' || view.editAccess !== 'active') return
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
      stopWatchingThemeStylesheet?.()
      document.removeEventListener('keydown', handleKeyDown, true)
      document.removeEventListener('input', handleInput)
      document.removeEventListener('focusin', handleProfileTokenFocusIn, true)
      document.removeEventListener('pointerdown', handleProfileTokenPointerDown, true)
      document.removeEventListener(INLINE_TEXT_LABEL_SELECTION_EVENT, handleInlineTextLabelSelection)
      document.removeEventListener('drop', preventUnclaimedFileNavigation)
      removeProjectMenuDismissal()
      removeScenarioMenuDismissal()
      window.removeEventListener('resize', handleResize)
      popupPreviewHost?.destroy()
    }
    handle.signal.addEventListener('abort', dispose, { once: true })
  })

  const unitRegion = { controller, currentView: () => actions.authoring.selectEditorViewModel(controller.getSnapshot()) }

  return () => renderApplication(view, actions, {
    unitRegion,
    responsivePanel: panelController.responsivePanel,
    panelVisibility: panelController.visibility,
    sidePanelTab,
    appearanceTarget,
    adminEnabled,
    adminThemePanel: {
      projectId: view.activeProject?.id ?? '',
      themes: adminThemes,
      settings: adminThemeSettings,
      name: adminThemeName,
      loading: adminThemeLoading,
      saving: adminThemeSaving,
      error: adminThemeError,
      onNameChange: (name) => { adminThemeName = name; void handle.update() },
      onCreate: () => { void createAdminTheme() },
      onDelete: (themeId) => { void deleteAdminTheme(themeId) },
      onAssign: (themeId, assigned) => {
        const assignedThemeIds = assigned
          ? [...new Set([...adminThemeSettings.assignedThemeIds, themeId])]
          : adminThemeSettings.assignedThemeIds.filter((id) => id !== themeId)
        const activeThemeIds = adminThemeSettings.activeThemeIds.filter((id) => assignedThemeIds.includes(id))
        void saveAdminThemeSettings({ assignedThemeIds, activeThemeIds })
      },
      onActivate: (themeId, active) => {
        const activeThemeIds = active
          ? [...new Set([...adminThemeSettings.activeThemeIds, themeId])]
          : adminThemeSettings.activeThemeIds.filter((id) => id !== themeId)
        void saveAdminThemeSettings({ ...adminThemeSettings, activeThemeIds })
      },
    },
    summarySettingsOpen: learningWorkspaceState.summarySettingsOpen,
    clipboardTab: learningWorkspaceState.clipboardTab,
    profileDraft: learningWorkspaceState.profileDraft,
    getProfileDraft: () => learningWorkspaceState.profileDraft,
    profileTokenTargetId: learningWorkspaceState.profileTokenTargetId,
    selectedInlineLabel: learningWorkspaceState.selectedInlineLabel,
    authoringError,
    dropTarget,
    visible: view.activeProject !== null && view.projectStatus === 'active' && view.editAccess === 'active',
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
    previewError,
    onExport: openExportDialog,
    onCloseExportDialog: closeExportDialog,
    onExportSighty: exportScenario,
    onExportScorm: exportScorm,
    exportBusy,
    exportKind,
    exportError,
    exportNotice,
    movePage: (pageId, placement) => actions.movePage(pageId, placement),
    moveChapter: (chapterId, index, parentChapterId) => actions.moveChapter(chapterId, index, parentChapterId ?? null),
  }, runHistoryAction)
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

/** Selects only project-management data from the XState-owned application snapshot. */
function selectProjectView(snapshot: SnapshotFrom<typeof controllerMachine>, authoring: LearningAuthoringService): ProjectApplicationView {
  return {
    projects: snapshot.context.projects,
    activeProject: snapshot.context.activeProject,
    projectStatus: snapshot.context.projectStatus,
    projectError: snapshot.context.projectError,
    accessRecoveryAvailable: snapshot.context.accessRecoveryAvailable,
    recoverableLocalCopy: snapshot.context.recoverableLocalCopy,
    editAccess: snapshot.context.editAccess,
    document: snapshot.context.document,
    history: snapshot.context.history,
    importPending: snapshot.matches('processingDocumentChange') && isImportChange(snapshot.context.documentChanges[0]),
    syncStatus: snapshot.context.syncStatus,
    editor: authoring.selectEditorViewModel(snapshot),
  }
}

/** Skips parent renders when an actor snapshot leaves every projected value unchanged. */
function projectApplicationViewEqual(left: ProjectApplicationView, right: ProjectApplicationView): boolean {
  return sameProjectSummaries(left.projects, right.projects)
    && sameProjectSummary(left.activeProject, right.activeProject)
    && left.projectStatus === right.projectStatus
    && left.projectError === right.projectError
    && left.accessRecoveryAvailable === right.accessRecoveryAvailable
    && left.recoverableLocalCopy === right.recoverableLocalCopy
    && left.editAccess === right.editAccess
    && left.document === right.document
    && left.history === right.history
    && left.importPending === right.importPending
    && left.syncStatus === right.syncStatus
    && editorViewModelEqual(left.editor, right.editor)
}

/** Compares the visible project catalogue by its stable row fields. */
function sameProjectSummaries(
  left: ProjectApplicationView['projects'],
  right: ProjectApplicationView['projects'],
): boolean {
  return left.length === right.length
    && left.every((project, index) => sameProjectSummary(project, right[index] ?? null))
}

/** Compares a displayed project row by its identifier, name, and revision. */
function sameProjectSummary(
  left: ProjectApplicationView['activeProject'],
  right: ProjectApplicationView['activeProject'],
): boolean {
  if (left === null || right === null) return left === right
  return left.id === right.id && left.name === right.name && left.revision === right.revision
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
      projectName: view.activeProject === null ? null : view.document.data.name,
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
      view: view.editor,
      actions,
      pageEditorHost: view.activeProject !== null && view.projectStatus !== 'loading' && view.projectStatus !== 'busy'
        && view.editor.selectedChapter === undefined
        ? <LearningPageEditor canMoveBdcToPage={actions.authoring.canMoveBdcToPage.bind(actions.authoring)} onOpenAppearanceTarget={workspace.openAppearanceTarget} />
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

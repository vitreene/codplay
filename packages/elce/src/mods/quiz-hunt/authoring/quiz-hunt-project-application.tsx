import type { Handle } from 'remix/component'
import type { ScormVersion } from '@codplay/sighty-scorm'
import { renderCoreProjectApplication } from '../../../core/authoring/layout/project-application'
import { createEditorPanelFacade } from '../../../core/authoring/layout/editor-panel-facade'
import { followAuthoringMenus } from '../../../core/authoring/menus/authoring-menu-facade'
import { createPageEditorInteraction } from '../../../core/authoring/page/page-editor-interaction-facade'
import { QuizHuntEditorContextProvider } from '../composition/quiz-hunt-editor-context'
import { renderQuizHuntWorkspace } from './quiz-hunt-workspace'
import type { QuizHuntResultPage, QuizHuntWorkspaceInteraction } from './quiz-hunt-workspace'
import { createQuizHuntPreview } from './quiz-hunt-preview-facade'
import { createQuizHuntExportFacade } from './quiz-hunt-export-facade'
import { createQuizHuntProjectView } from './quiz-hunt-project-view-facade'
import { createQuizHuntWorkspaceState } from './quiz-hunt-workspace-state-facade'

/** Renders shared project management around Quiz Hunt's own authoring workspace. */
export function QuizHuntProjectApplication(handle: Handle) {
  const { controller, actions } = handle.context.get(QuizHuntEditorContextProvider)
  if (controller === null || actions === null) return () => <div id="elce-remix-project-app" />

  /** Requests a render while the project view is mounted. */
  const redraw = (): void => {
    if (!handle.signal.aborted) void handle.update()
  }
  const project = createQuizHuntProjectView(controller, actions.workspaceOrganization)
  const popupPreview = createQuizHuntPreview(controller)
  const exportFacade = createQuizHuntExportFacade(controller, redraw)
  const interaction = createPageEditorInteraction(redraw)
  const panelController = createEditorPanelFacade({
    initialWidth: window.innerWidth,
    getWidth: () => window.innerWidth,
    update: () => handle.update(),
  })
  /** Returns whether the actor selection points to the Summary page. */
  const isSummarySelected = (): boolean => project.view.workspace.pages.some((page) =>
    page.id === project.view.workspace.selection.pageId && page.type === 'summary')
  const workspaceState = createQuizHuntWorkspaceState(isSummarySelected())

  /** Opens or closes the fixed Sommaire workspace in the central area. */
  const setSummarySettingsOpen = (open: boolean): void => {
    workspaceState.setState({ summarySettingsOpen: open, introductionFolderOpen: false, resultPage: null })
  }

  /** Opens the empty Introduction chapter landing page. */
  const setIntroductionFolderOpen = (open: boolean): void => {
    workspaceState.setState({ summarySettingsOpen: false, introductionFolderOpen: open, resultPage: null })
  }

  /** Selects the optional Introduction page through the document controller. */
  const selectIntroductionPage = (pageId: string): void => {
    const state = workspaceState.getState()
    if (project.view.workspace.selection.pageId === pageId && !state.summarySettingsOpen && state.resultPage === null) return
    workspaceState.setState({ summarySettingsOpen: false, introductionFolderOpen: false, resultPage: null })
    actions.selectPage(pageId)
  }

  /** Selects one of the existing result Cards in its virtual authoring page. */
  const selectResultPage = (page: QuizHuntResultPage): void => {
    workspaceState.setState({ summarySettingsOpen: false, introductionFolderOpen: false, resultPage: page })
  }

  /** Opens a synchronized reader from the active Quiz Hunt project. */
  const openPreview = (): void => {
    workspaceState.setState({ previewError: null })
    if (project.view.project.activeProject === null) return
    if (!popupPreview.open('quiz-hunt')) workspaceState.setState({ previewError: 'Le navigateur a bloqué la fenêtre de lecture.' })
  }

  /** Opens the export choices for the active project. */
  const openExportDialog = (): void => {
    const dialog = document.getElementById('elce-export-dialog') as HTMLDialogElement | null
    if (dialog !== null && !dialog.open) dialog.showModal()
  }

  /** Closes the shared export choices dialog. */
  const closeExportDialog = (): void => {
    const dialog = document.getElementById('elce-export-dialog') as HTMLDialogElement | null
    if (dialog?.open === true) dialog.close()
  }

  /** Starts a Sighty export from the dialog. */
  const exportSighty = (): void => {
    closeExportDialog()
    exportFacade.exportSighty()
  }

  /** Starts an SCORM export from the dialog. */
  const exportScorm = (version: ScormVersion): void => {
    closeExportDialog()
    exportFacade.exportScorm(version)
  }

  /** Runs one shared document-history action only while the project is editable. */
  const runHistoryAction = (kind: 'undo' | 'redo'): void => {
    if (!project.view.workspace.editable) return
    if (kind === 'undo') actions.core.undo()
    else actions.core.redo()
  }

  handle.queueTask(() => {
    const subscription = controller.subscribe((snapshot) => {
      const previous = project.view
      if (!project.update(snapshot)) return
      const next = project.view
      if (previous.project.activeProject?.id !== next.project.activeProject?.id
        || previous.workspace.selection.pageId !== next.workspace.selection.pageId) {
        workspaceState.setState({ summarySettingsOpen: isSummarySelected(), introductionFolderOpen: false, resultPage: null })
      }
      void handle.update().then(() => {
        const restore = project.view.workspace.historySelection
        if (restore === null || restore === previous.workspace.historySelection || restore.sectionSelection === null) return
        project.sections.restoreSelection(restore.sectionSelection)
      })
    })
    const stopWorkspaceState = workspaceState.subscribe(redraw)
    const stopMenus = followAuthoringMenus({ getRoot: () => document.getElementById('elce-project-menu') }, {
      getRoot: () => {
        const pageId = project.view.workspace.selection.pageId
        return pageId === null ? null : document.getElementById(`elce-page-bdc-add-${pageId}`)
      },
      isOpen: () => interaction.view.addMenuOpen,
      onDismiss: () => interaction.setAddMenuOpen(false),
    })
    /** Routes keyboard history and mobile panel shortcuts. */
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && window.innerWidth <= 800 && panelController.responsivePanel !== null) {
        panelController.setResponsivePanel(null)
      }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return
      if (!project.view.workspace.editable) return
      event.preventDefault()
      event.stopPropagation()
      runHistoryAction(event.shiftKey ? 'redo' : 'undo')
    }
    /** Updates panel visibility when the browser viewport changes width. */
    const handleResize = (): void => {
      panelController.resize(window.innerWidth)
      redraw()
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleResize)
    handle.signal.addEventListener('abort', () => {
      subscription.unsubscribe()
      stopWorkspaceState()
      stopMenus()
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleResize)
      popupPreview.destroy()
      interaction.destroy()
      project.sections.destroy()
    }, { once: true })
  })

  return () => {
    const view = project.view
    const state = workspaceState.getState()
    const { exportBusy, exportKind, exportError, exportNotice } = exportFacade.view
    const projectVisible = view.project.activeProject !== null
      && view.project.projectStatus !== 'loading'
      && view.project.projectStatus !== 'busy'
    const workspace = projectVisible ? renderQuizHuntWorkspace({
      ...view.workspace,
      editable: view.project.projectStatus === 'active' && view.project.editAccess === 'active',
      exportBusy,
      exportKind,
      exportError,
      exportNotice,
      previewError: state.previewError,
      onPreview: openPreview,
    }, actions, project.sections, handle, {
      panelVisibility: panelController.visibility,
      summarySettingsOpen: state.summarySettingsOpen,
      introductionFolderOpen: state.introductionFolderOpen,
      resultPage: state.resultPage,
      getDraggedBdcId: () => interaction.view.draggedBdcId,
      onSetDraggedBdcId: interaction.setDraggedBdcId,
      dropTarget: interaction.view.dropTargetId,
      onSetDropTarget: interaction.setDropTarget,
      isAddContentMenuOpen: interaction.view.addMenuOpen,
      onSetAddContentMenuOpen: interaction.setAddMenuOpen,
      trashAnimationToken: interaction.view.trashAnimationToken,
      onTrashDropSuccess: interaction.animateTrashDrop,
      onSetSummarySettingsOpen: setSummarySettingsOpen,
      onSetIntroductionFolderOpen: setIntroductionFolderOpen,
      onSelectIntroductionPage: selectIntroductionPage,
      onSelectResultPage: selectResultPage,
      onSetPanelVisibility: panelController.setPanelVisibility,
    } satisfies QuizHuntWorkspaceInteraction) : null
    return renderCoreProjectApplication({
      mod: 'quiz-hunt',
      view: view.project,
      actions: actions.core,
      editorWorkspace: workspace,
      export: {
        onExport: openExportDialog,
        onCloseExportDialog: closeExportDialog,
        onExportSighty: exportSighty,
        onExportScorm: exportScorm,
        exportBusy,
        showMonoScoOption: false,
        scormDescription: 'La partie complète est exportée dans un seul SCO.',
      },
      runHistoryAction,
    })
  }
}

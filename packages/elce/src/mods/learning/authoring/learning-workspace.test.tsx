// @vitest-environment jsdom
import { createActor } from 'xstate'
import { describe, expect, it, vi } from 'vitest'

import { render } from 'remix/component/test'
import { CHAPTER_TYPE } from '../organization/learning-organization-config'
import { learningControllerMachine as controllerMachine } from './learning-controller-machine'
import { LearningEditorFacade } from './learning-editor-facade'
import { renderEditorWorkspace } from './learning-workspace'
import { createLearningWorkspaceState } from './learning-workspace-state-facade'
import { LearningEditorContextProvider } from '../composition/learning-editor-context'
import { LearningPageEditor } from './learning-page-editor'
import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'
import type { DraggedScenarioEntry, ResponsivePanel, SidePanelTab } from './learning-workspace-types'

describe('Remix editor workspace', () => {
  it('updates Summary/Profile state through the selected Store subscription only', async () => {
    const workspace = createWorkspace()
    workspace.workspaceState.summarySettingsOpen = true
    const rendered = workspace.mount()
    const scenarioRegion = rendered.$('#elce-outline-scroll-content')
    expect(rendered.$('#elce-summary-profile-settings')).not.toBeNull()

    await rendered.act(() => { workspace.workspaceState.authoringError = 'Profil invalide.' })

    expect(rendered.$('#elce-summary-profile-error')?.textContent).toBe('Profil invalide.')
    expect(rendered.$('#elce-outline-scroll-content')).toBe(scenarioRegion)
    rendered.cleanup()
    workspace.cleanup()
  })

  it('updates one Section and its exact-key Style view without redrawing the Scenario or sibling BDC', async () => {
    const workspace = createWorkspace(undefined, null, false, null, null, true)
    const page = workspace.controller.getSnapshot().context.units.view().pages[0]
    if (page === undefined) throw new Error('Workspace fixture page is missing.')
    const sectionId = page.bdcIds[0]
    if (sectionId === undefined) throw new Error('Workspace fixture Section is missing.')
    workspace.actions.createQuestion(page.id, page.bdcIds.length)
    const questionId = workspace.controller.getSnapshot().context.units.view().pages[0]?.bdcIds[1]
    if (questionId === undefined) throw new Error('Workspace fixture Question was not created.')
    workspace.actions.selectPage(page.id)
    workspace.setAppearanceTarget({ kind: 'bdc', bdcId: sectionId })
    workspace.setSidePanelTab('style')

    const rendered = workspace.mount()
    const scenarioListId = page.chapterId === null
      ? 'elce-scenario-entry-list'
      : `elce-scenario-entry-list-${page.chapterId}`
    const scenarioRow = rendered.$(`#${scenarioListId}-row-${page.id}`)
    const sectionRow = rendered.$(`#elce-page-bdc-${sectionId}`)
    const questionRow = rendered.$(`#elce-page-bdc-${questionId}`)
    if (scenarioRow === null || sectionRow === null || questionRow === null) {
      throw new Error(`The composed workspace rows are missing: Scenario=${scenarioRow !== null}, Section=${sectionRow !== null}, Question=${questionRow !== null}.`)
    }
    const scenarioProjection = vi.spyOn(workspace.actions.authoring, 'selectScenarioViewModel')
    const pageProjection = vi.spyOn(workspace.actions.authoring, 'selectPageEditorViewModel')
    const scenarioProjectionCalls = scenarioProjection.mock.calls.length
    const pageProjectionCalls = pageProjection.mock.calls.length
    const section = workspace.controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === sectionId)
    if (section?.section == null) throw new Error('Workspace fixture Section content is missing.')

    await rendered.act(() => workspace.actions.submitSectionChange(sectionId, {
      kind: 'content',
      title: 'Section modifiée',
      markup: '<p id="workspace-section-updated">Texte de la Section</p>',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texte de la Section' }] }] },
    }))
    await flushActorEvents()

    expect(scenarioProjection).toHaveBeenCalledTimes(scenarioProjectionCalls)
    expect(pageProjection.mock.calls.length).toBeGreaterThan(pageProjectionCalls)
    expect(rendered.$(`#${scenarioListId}-row-${page.id}`)).toBe(scenarioRow)
    expect(rendered.$(`#elce-page-bdc-${sectionId}`)).toBe(sectionRow)
    expect(rendered.$(`#elce-page-bdc-${questionId}`)).toBe(questionRow)
    expect(rendered.$('#elce-appearance-target-context')?.textContent).toBe('Section · Section modifiée')

    rendered.cleanup()
    workspace.cleanup()
    workspace.controller.stop()
  })

  it('keeps the summary first in the scenario without changing document pages or insertion positions', async () => {
    const { controller, mount, cleanup } = createWorkspace()
    const initial = controller.getSnapshot().context.units.view()
    let rendered = mount()
    expect(rendered.$('#elce-scenario-entry-list')?.firstElementChild?.id).toBe('elce-scenario-summary-entry')
    rendered.cleanup()

    controller.send({ type: 'document.apply', command: {
      type: 'summary.settings.update', summary: { ...initial.data.summary, showAtRoot: true },
    } })
    rendered = mount()
    expect(rendered.$('#elce-scenario-entry-list')?.firstElementChild?.id).toBe('elce-scenario-summary-entry')
    expect(rendered.$('#elce-scenario-entry-list')?.children[1]?.id).toBe('elce-scenario-entry-list-drop-0')
    expect(rendered.$('#elce-scenario-summary-entry')?.querySelector('[draggable], .elce-delete-button')).toBeNull()
    await rendered.act(() => (rendered.$('#elce-scenario-summary-page') as HTMLButtonElement).click())
    rendered.cleanup()
    rendered = mount()
    expect(rendered.$('#elce-summary-show-at-root-label')?.textContent).toBe('Afficher comme page')
    const checkbox = rendered.$('#elce-summary-show-at-root') as HTMLInputElement
    expect(checkbox.checked).toBe(true)
    await rendered.act(() => checkbox.click())
    rendered.cleanup()
    rendered = mount()
    expect(rendered.$('#elce-scenario-entry-list')?.firstElementChild?.id).toBe('elce-scenario-summary-entry')
    expect(controller.getSnapshot().context.units.view().pages).toEqual(initial.pages)
    expect(controller.getSnapshot().context.units.view().data.scenarioEntries).toEqual(initial.data.scenarioEntries)

    rendered.cleanup()
    cleanup()
    controller.stop()
  })

  it('keeps preview beside panel access commands and leaves export in the title bar', async () => {
    const onPreview = vi.fn()
    const previewError = 'Le navigateur a bloqué la fenêtre de lecture.'
    const { controller, mount, cleanup } = createWorkspace(onPreview, previewError)
    let rendered = mount()

    expect(rendered.$('#elce-responsive-panel-access #elce-preview-open')).not.toBeNull()
    expect(rendered.$('#elce-responsive-panel-access #elce-export-open')).toBeNull()
    expect(rendered.$('#elce-work-area-preview-row')).toBeNull()
    expect(rendered.$('#elce-workspace-access-area #elce-preview-open-error')?.textContent).toBe(previewError)
    await rendered.act(() => rendered.$('#elce-preview-open')?.dispatchEvent(new Event('click', { bubbles: true })))
    expect(onPreview).toHaveBeenCalledOnce()

    const evaluationChapter = controller.getSnapshot().context.units.view().chapters.find((chapter) => chapter.type === CHAPTER_TYPE.EVALUATION)
    if (evaluationChapter === undefined) throw new Error('Evaluation fixture chapter is missing.')
    rendered.cleanup()
    rendered = mount()
    await rendered.act(() => rendered.$(`#elce-chapter-select-${evaluationChapter.id}`)?.dispatchEvent(new Event('click', { bubbles: true })))
    rendered.cleanup()
    rendered = mount()

    expect(rendered.$(`#elce-remix-evaluation-chapter-settings-${evaluationChapter.id}`)).not.toBeNull()
    expect(rendered.$('#elce-responsive-panel-access #elce-preview-open')).not.toBeNull()
    expect(rendered.$('#elce-responsive-panel-access #elce-export-open')).toBeNull()
    expect(rendered.$('#elce-responsive-panel-access')?.querySelectorAll('#elce-preview-open')).toHaveLength(1)

    rendered.cleanup()
    cleanup()
    controller.stop()
  })

  it('disables an active package export and announces its result accessibly', () => {
    const { controller, mount, cleanup } = createWorkspace(
      () => undefined,
      null,
      true,
      null,
      null,
    )
    const rendered = mount()

    expect(rendered.$('#elce-sighty-export-status')?.textContent).toBe('Préparation de l’export du scénario…')
    expect(rendered.$('#elce-sighty-export-status')?.getAttribute('role')).toBe('status')

    rendered.cleanup()
    cleanup()
    controller.stop()
  })

  it('opens chapter settings and moves a page to the catalogue through the Scenario drop target', async () => {
    const { controller, mount, cleanup } = createWorkspace()
    let rendered = mount()
    const evaluationChapter = controller.getSnapshot().context.units.view().chapters.find((chapter) => chapter.type === CHAPTER_TYPE.EVALUATION)

    if (evaluationChapter === undefined) throw new Error('Evaluation fixture chapter is missing.')
    await rendered.act(() => rendered.$(`#elce-chapter-select-${evaluationChapter.id}`)?.dispatchEvent(new Event('click', { bubbles: true })))
    rendered.cleanup()
    rendered = mount()
    expect(rendered.$(`#elce-remix-evaluation-chapter-settings-${evaluationChapter.id}`)).not.toBeNull()
    expect(rendered.$(`#elce-remix-evaluation-attempt-limit-${evaluationChapter.id}`)).not.toBeNull()
    expect(rendered.$('#elce-remix-page-editor-host-container')).toBeNull()

    rendered.cleanup()
    rendered = mount()
    const pageId = controller.getSnapshot().context.units.view().pages[0]?.id
    const pageChapterId = controller.getSnapshot().context.units.view().pages[0]?.chapterId
    if (pageId === undefined || pageChapterId === null || pageChapterId === undefined) throw new Error('Workspace fixture page is missing.')
    const pageRow = rendered.$(`#elce-scenario-entry-list-${pageChapterId}-row-${pageId}`)
    expect(pageRow?.querySelector('.elce-delete-button')).toBeNull()
    const dataTransfer = {
      effectAllowed: 'none',
      dropEffect: 'none',
      setData: () => undefined,
    }
    const dragStart = new Event('dragstart', { bubbles: true, cancelable: true })
    Object.defineProperty(dragStart, 'dataTransfer', { value: dataTransfer })
    await rendered.act(() => pageRow?.dispatchEvent(dragStart))
    const catalogDrop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(catalogDrop, 'dataTransfer', { value: dataTransfer })
    await rendered.act(() => rendered.$('#elce-scenario-catalog')?.dispatchEvent(catalogDrop))
    const movedDocument = controller.getSnapshot().context.units.view()
    expect(movedDocument.pages.some((page) => page.id === pageId)).toBe(true)
    expect(movedDocument.catalogPageIds).toContain(pageId)
    expect(movedDocument.scenarioPageIds).not.toContain(pageId)

    rendered.cleanup()
    cleanup()
    controller.stop()
  })

  it('opens the Sommaire and profile editor and commits a stable profile property through XState', async () => {
    const { controller, mount, cleanup, workspaceState, setProfileTokenTargetId } = createWorkspace()
    let rendered = mount()

    expect(rendered.$('#elce-scenario-summary-page')).not.toBeNull()
    expect(rendered.$('#elce-scenario-summary-page-icon')?.classList.contains('lucide-list')).toBe(true)
    await rendered.act(() => rendered.$('#elce-scenario-summary-page')?.dispatchEvent(new Event('click', { bubbles: true })))
    rendered.cleanup()
    rendered = mount()
    expect(rendered.$('#elce-summary-profile-settings-title')?.textContent).toBe('Sommaire')
    expect((rendered.$('#elce-summary-title') as HTMLInputElement | null)?.value).toBe('Sommaire')

    await rendered.act(() => rendered.$('#elce-profile-property-add')?.dispatchEvent(new Event('click', { bubbles: true })))
    expect(workspaceState.profileDraft?.properties).toHaveLength(1)
    expect(controller.getSnapshot().context.units.view().data.profile.properties).toHaveLength(0)
    const propertyId = workspaceState.profileDraft?.properties[0]?.id
    if (propertyId === undefined) throw new Error('The profile property draft was not created.')
    await rendered.act(() => rendered.$('#elce-profile-constraints-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(controller.getSnapshot().context.units.view().data.profile.properties).toHaveLength(1)
    expect(controller.getSnapshot().context.units.view().data.profile.fieldPropertyIds).toEqual([
      controller.getSnapshot().context.units.view().data.profile.properties[0]?.id,
    ])
    expect(controller.getSnapshot().context.units.view().data.profile.properties[0]?.id).toBe(propertyId)
    expect(workspaceState.profileDraft).toBeNull()
    rendered.cleanup()
    rendered = mount()
    await rendered.act(() => rendered.$('#elce-scenario-summary-page')?.dispatchEvent(new Event('click', { bubbles: true })))
    rendered.cleanup()
    rendered = mount()
    expect(rendered.$('#elce-profile-property-list')?.children).toHaveLength(1)

    await rendered.act(() => rendered.$('#elce-scenario-summary-page')?.dispatchEvent(new Event('click', { bubbles: true })))
    rendered.cleanup()
    rendered = mount()
    expect(rendered.$('#elce-variables-title')).toBeNull()
    expect(rendered.$('#elce-workspace-profile-token-insertion')).toBeNull()
    expect(rendered.$('#elce-profile-token-insertion')).toBeNull()
    setProfileTokenTargetId('elce-test-profile-target')
    rendered.cleanup()
    rendered = mount()
    expect(rendered.$('#elce-side-panel-tab-variables')?.getAttribute('aria-selected')).toBe('true')
    expect(rendered.$(`#elce-profile-token-insertion-profile-${propertyId}`)).not.toBeNull()

    const target = rendered.$('#elce-test-profile-target') as HTMLTextAreaElement
    target.focus()
    target.setSelectionRange(8, 13)
    await rendered.act(() => {
      const insert = rendered.$(`#elce-profile-token-insertion-profile-${propertyId}`)
      insert?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      insert?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(target.value).toBe(`Bonjour {{profile:${propertyId}}}`)

    setProfileTokenTargetId(null)
    rendered.cleanup()
    rendered = mount()
    expect(rendered.$('#elce-profile-token-insertion')).toBeNull()
    expect(rendered.$('#elce-variables-empty')?.textContent).toContain('Sélectionner un champ')

    rendered.cleanup()
    cleanup()
    controller.stop()
  })
})

/** Creates a local XState fixture and renders a fresh native workspace view. */
function createWorkspace(
  onPreview: () => void = () => undefined,
  previewError: string | null = null,
  exportBusy = false,
  exportError: string | null = null,
  exportNotice: string | null = null,
  withPageEditor = false,
) {
  const controller = createActor(controllerMachine, { input: {} })
  controller.start()
  controller.send({ type: 'editor.access.activate' })
  const actions = new LearningEditorFacade(controller)
  const workspaceState = createLearningWorkspaceState()
  actions.createEvaluationChapter()
  let responsivePanel: ResponsivePanel = null
  let sidePanelTab: SidePanelTab = 'clipboard'
  let appearanceTarget: AppearanceTarget = { kind: 'document' }
  let profileTokenTargetId: string | null = null
  let dropTarget: string | null = null
  let draggedEntry: DraggedScenarioEntry = null

  const mount = () => render(<div
    id="elce-remix-workspace-test-host"
  >
    {renderEditorWorkspace({
      view: actions.authoring.selectWorkspaceViewModel(controller.getSnapshot()),
      workspaceState,
      actions,
      unitRegion: {
        controller,
        currentView: () => actions.authoring.selectScenarioViewModel(controller.getSnapshot()),
        currentCatalogView: () => actions.authoring.selectCatalogViewModel(controller.getSnapshot()),
        currentAppearanceView: (target) => actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), target),
        currentChapterView: () => actions.authoring.selectChapterSettingsViewModel(controller.getSnapshot()),
        currentSummaryProfileView: () => actions.authoring.selectSummaryProfileViewModel(controller.getSnapshot()),
      },
      pageEditorHost: withPageEditor
        ? <LearningEditorContextProvider controller={controller} actions={actions}>
          <LearningPageEditor onOpenAppearanceTarget={(target) => {
            appearanceTarget = target
            sidePanelTab = 'style'
          }} />
        </LearningEditorContextProvider>
        : <div id="elce-test-page-editor">
          <textarea id="elce-test-profile-target" data-elce-profile-token-target="true" defaultValue="Bonjour monde" />
        </div>,
      responsivePanel,
      sidePanelTab,
      appearanceTarget,
      summarySettingsOpen: workspaceState.summarySettingsOpen,
      profileDraft: workspaceState.profileDraft,
      getProfileDraft: () => workspaceState.profileDraft,
      onSetProfileDraft: (profile) => { workspaceState.profileDraft = profile },
      profileTokenTargetId,
      selectedInlineLabel: null,
      authoringError: workspaceState.authoringError,
      dropTarget,
      visible: true,
      onSetResponsivePanel: (panel) => { responsivePanel = panel },
      onSetSidePanelTab: (tab) => { sidePanelTab = tab },
      onOpenAppearanceTarget: () => undefined,
      onSetSummarySettingsOpen: (open) => {
        workspaceState.summarySettingsOpen = open
        if (open) return
        workspaceState.profileDraft = null
        workspaceState.authoringError = null
      },
      onSetAuthoringError: (error) => { workspaceState.authoringError = error },
      onSetDropTarget: (target) => { dropTarget = target },
      onSetDraggedEntry: (entry) => { draggedEntry = entry },
      getDraggedEntry: () => draggedEntry,
      onPreview,
      previewError,
      exportBusy,
      exportKind: null,
      exportError,
      exportNotice,
      onMovePage: (pageId, placement) => actions.movePage(pageId, placement),
      onMoveChapter: (chapterId, index) => actions.moveChapter(chapterId, index),
    })}
  </div>)
  const cleanup = (): void => {
    responsivePanel = null
    workspaceState.summarySettingsOpen = false
    profileTokenTargetId = null
    workspaceState.authoringError = null
    dropTarget = null
    draggedEntry = null
  }

  return {
    controller,
    actions,
    workspaceState,
    mount,
    cleanup,
    setProfileTokenTargetId: (targetId: string | null) => {
      profileTokenTargetId = targetId
      if (targetId !== null) sidePanelTab = 'variables'
    },
    setAppearanceTarget: (target: AppearanceTarget) => { appearanceTarget = target },
    setSidePanelTab: (tab: SidePanelTab) => { sidePanelTab = tab },
  }
}

/** Allows queued actor document changes and their component updates to settle. */
async function flushActorEvents(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

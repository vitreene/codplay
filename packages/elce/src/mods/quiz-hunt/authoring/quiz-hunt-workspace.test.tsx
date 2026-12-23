// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { render } from 'remix/component/test'
import { SectionEditorSession } from '../../../resources/bdcs/section/authoring/section-editor-session'
import type { RemixRenderHandle } from '../../../app/remix/remix-render-handle'
import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import { applyQuizHuntCommand } from '../commands/quiz-hunt-command-test-utils'
import type { QuizHuntEditorFacade } from './quiz-hunt-editor-facade'
import { renderQuizHuntWorkspace } from './quiz-hunt-workspace'
import type { QuizHuntWorkspaceInteraction, QuizHuntWorkspaceView } from './quiz-hunt-workspace'

describe('Quiz Hunt authoring workspace', () => {
  it('uses the shared editor panels for a selected bank', () => {
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument()
    const bank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const withSecond = applyQuizHuntCommand(initial, { type: 'page.create', chapterId: bank.id, name: 'Question 2' })
    const withThird = applyQuizHuntCommand(withSecond, { type: 'page.create', chapterId: bank.id, name: 'Question 3' })
    const actions = {} as QuizHuntEditorFacade
    const view = createWorkspaceView(withThird, bank.id)
    const rendered = render(renderQuizHuntWorkspace(
      view,
      actions,
      new SectionEditorSession(),
      {} as RemixRenderHandle,
      createWorkspaceInteraction(),
    ))

    expect(rendered.$('#elce-main')).not.toBeNull()
    expect(rendered.$('#elce-outline')).not.toBeNull()
    expect(rendered.$('#elce-properties')).not.toBeNull()
    expect(rendered.$('#elce-preview-open')).not.toBeNull()
    rendered.cleanup()
  })

  it('lets the Sommaire choose the question that triggers the extra', async () => {
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument()
    const questionBank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const group = initial.settings.groups[0]!
    const questionPage = initial.pages.find((page) => page.chapterId === questionBank.id)!
    const withQuestionColor = applyQuizHuntCommand(initial, { type: 'page.color.set', pageId: questionPage.id, colorId: group.id })
    const withFinal = applyQuizHuntCommand(withQuestionColor, { type: 'page.create', chapterId: finalBank.id, name: 'Finale rouge' })
    const withFinalColor = applyQuizHuntCommand(withFinal, {
      type: 'page.color.set', pageId: withFinal.pages.at(-1)!.id, colorId: group.id,
    })
    const changedSettings: unknown[] = []
    const actions = {
      updateSettings: (settings: unknown) => changedSettings.push(settings),
    } as unknown as QuizHuntEditorFacade
    const rendered = render(renderQuizHuntWorkspace(
      createWorkspaceView(withFinalColor, questionBank.id),
      actions,
      new SectionEditorSession(),
      {} as RemixRenderHandle,
      createWorkspaceInteraction(true),
    ))
    const triggerSelect = rendered.$('#quiz-hunt-extra-trigger') as HTMLSelectElement

    expect(Array.from(triggerSelect.options).map((option) => option.textContent)).toEqual(['Selon le seed', questionPage.name])
    await rendered.act(() => {
      triggerSelect.value = questionPage.id
      triggerSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(changedSettings).toEqual([{ extraTriggerPageId: questionPage.id }])
    rendered.cleanup()
  })
})

/** Creates a Quiz Hunt workspace view with test-owned document and selection. */
function createWorkspaceView(document: QuizHuntDocument, chapterId: string): QuizHuntWorkspaceView {
  return {
    unitIdentity: document,
    unitRevision: 0,
    documentName: document.name,
    settings: document.settings,
    scenarioEntries: document.scenarioEntries,
    chapters: document.chapters,
    pages: document.pages,
    bdcsById: new Map(document.bdcs.map((bdc) => [bdc.id, bdc])),
    mediaById: {},
    selection: { pageId: null, chapterId, sectionSelection: null },
    historySelection: null,
    mediaSources: {},
    importPending: false,
    editable: true,
    exportBusy: false,
    exportKind: null,
    exportError: null,
    exportNotice: null,
    previewError: null,
    onPreview: () => undefined,
  }
}

/** Creates the shared panel state needed to render Quiz Hunt's author interface. */
function createWorkspaceInteraction(summarySettingsOpen = false): QuizHuntWorkspaceInteraction {
  return {
    panelVisibility: { outline: true, properties: true },
    summarySettingsOpen,
    introductionFolderOpen: false,
    resultPage: null,
    getDraggedBdcId: () => null,
    onSetDraggedBdcId: () => undefined,
    dropTarget: null,
    onSetDropTarget: () => undefined,
    isAddContentMenuOpen: false,
    onSetAddContentMenuOpen: () => undefined,
    trashAnimationToken: 0,
    onTrashDropSuccess: () => undefined,
    onSetSummarySettingsOpen: () => undefined,
    onSetIntroductionFolderOpen: () => undefined,
    onSelectIntroductionPage: () => undefined,
    onSelectResultPage: () => undefined,
    onSetPanelVisibility: () => undefined,
  }
}


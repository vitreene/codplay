// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { render } from 'remix/component/test'
import { BDC_TYPE, DEFAULT_PRESET_ID } from '../learning-definition'
import { CHAPTER_TYPE } from '../organization/learning-organization-config'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import type { AppearanceTarget } from '../commands/learning-document-command-types'
import { controllerMachine } from '../../../app/controller/controller-machine'
import { LearningEditorFacade } from './learning-editor-facade'
import { appearanceThemeCssAssetPathsForDocument } from '../../../player/appearance-scene-style-sheet'
import { renderAppearancePanel } from './learning-appearance-panel'
import { resolveAppearance } from '../../../domain/appearance/appearance-resolver'
import { createDocumentAppearanceStyleSheet } from '../../../player/appearance-scene-style-sheet'

describe('appearance panel targets', () => {
  it.each([
    { kind: 'document', property: 'background' },
    { kind: 'page', property: 'background' },
    { kind: 'bdc', property: 'background' },
    { kind: 'document', property: 'textColor' },
    { kind: 'page', property: 'textColor' },
    { kind: 'bdc', property: 'textColor' },
  ] as const)('applies picker input and resets the $kind $property without duplicating change', async ({ kind, property }) => {
    const controller = createActor(controllerMachine, { input: {} })
    controller.start()
    controller.send({ type: 'editor.access.activate' })
    const actions = new LearningEditorFacade(controller)
    const page = controller.getSnapshot().context.units.view().pages[0]!
    const target: AppearanceTarget = kind === 'document' ? { kind }
      : kind === 'page' ? { kind, pageId: page.id } : { kind, bdcId: page.bdcIds[0]! }
    if (kind !== 'document') {
      actions.setAppearanceProperty({ kind: 'document' }, property, { kind: 'custom', value: '#a1c4df' })
    }
    const before = controller.getSnapshot().context.units.view()
    const inheritedColor = resolveAppearance(before.data, target)[property].value.color
    const historyLength = controller.getSnapshot().context.history.past.length
    const id = property === 'background' ? 'elce-appearance-background' : 'elce-appearance-text-color'
    const panel = render(<div id="appearance-input-test">
      {renderAppearancePanel({ view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), target), actions, target })}
    </div>)
    const picker = panel.$(`#${id}-picker`) as HTMLInputElement
    await panel.act(() => {
      picker.value = '#275f94'
      picker.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const changed = controller.getSnapshot().context.units.view()
    expect(resolveAppearance(changed.data, target)[property].value.color).toBe('#275f94')
    expect(createDocumentAppearanceStyleSheet(changed)).toContain('#275f94')
    await panel.act(() => {
      picker.value = '#275f94'
      picker.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(controller.getSnapshot().context.history.past).toHaveLength(historyLength + 1)
    panel.cleanup()

    const resetPanel = render(<div id="appearance-reset-test">
      {renderAppearancePanel({ view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), target), actions, target })}
    </div>)
    await resetPanel.act(() => resetPanel.$(`#${id}-reset`)?.click())
    const reset = controller.getSnapshot().context.units.view()
    expect(resolveAppearance(reset.data, target)[property].value.color).toBe(inheritedColor)
    expect(createDocumentAppearanceStyleSheet(reset)).not.toContain('#275f94')
    await resetPanel.act(() => actions.core.undo())
    expect(resolveAppearance(controller.getSnapshot().context.units.view().data, target)[property].value.color).toBe('#275f94')
    await resetPanel.act(() => actions.core.redo())
    expect(resolveAppearance(controller.getSnapshot().context.units.view().data, target)[property].value.color).toBe(inheritedColor)
    resetPanel.cleanup()
    controller.stop()
  })

  it('offers the shared appearance controls for the project, page, and every BDC type', async () => {
    const controller = createActor(controllerMachine, { input: {} })
    controller.start()
    controller.send({ type: 'editor.access.activate' })
    const actions = new LearningEditorFacade(controller)
    const initialDocument = controller.getSnapshot().context.units.view()
    const page = initialDocument.pages[0]
    if (page === undefined) throw new Error('The appearance panel fixture has no page.')

    actions.createEvaluationChapter()
    let documentModel = controller.getSnapshot().context.units.view()
    const evaluationChapter = documentModel.chapters.find((chapter) => chapter.type === CHAPTER_TYPE.EVALUATION)
    if (evaluationChapter === undefined) throw new Error('The appearance panel fixture has no Evaluation chapter.')
    actions.movePage(page.id, { kind: PAGE_LOCATION.CHAPTER, chapterId: evaluationChapter.id })
    documentModel = controller.getSnapshot().context.units.view()
    let currentPage = documentModel.pages.find((candidate) => candidate.id === page.id)
    if (currentPage === undefined) throw new Error('The appearance panel fixture lost its page.')
    actions.createQuestion(page.id, currentPage.bdcIds.length)
    documentModel = controller.getSnapshot().context.units.view()
    currentPage = documentModel.pages.find((candidate) => candidate.id === page.id)
    if (currentPage === undefined) throw new Error('The appearance panel fixture lost its page after Question creation.')
    actions.createEvaluationResult(page.id, currentPage.bdcIds.length)
    documentModel = controller.getSnapshot().context.units.view()
    currentPage = documentModel.pages.find((candidate) => candidate.id === page.id)
    if (currentPage === undefined) throw new Error('The appearance panel fixture lost its page after Result creation.')
    actions.createCarousel(page.id, currentPage.bdcIds.length)
    documentModel = controller.getSnapshot().context.units.view()
    currentPage = documentModel.pages.find((candidate) => candidate.id === page.id)
    if (currentPage === undefined) throw new Error('The appearance panel fixture lost its page after Carousel creation.')
    actions.createStatisticalGraph(page.id, currentPage.bdcIds.length)
    documentModel = controller.getSnapshot().context.units.view()

    const targets: AppearanceTarget[] = [
      { kind: 'document' },
      { kind: 'page', pageId: page.id },
      ...documentModel.bdcs.map((bdc) => ({ kind: 'bdc' as const, bdcId: bdc.id })),
    ]
    const expectedBdcTypes = new Set([
      BDC_TYPE.SECTION,
      BDC_TYPE.QUESTION,
      BDC_TYPE.EVALUATION_RESULT,
      BDC_TYPE.CAROUSEL,
      BDC_TYPE.CARD,
      BDC_TYPE.STATISTICAL_GRAPH,
    ])
    expect(new Set(documentModel.bdcs.map((bdc) => bdc.type))).toEqual(expectedBdcTypes)

    for (const target of targets) {
      const rendered = render(<div id="appearance-panel-test-root">
        {renderAppearancePanel({ view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), target), actions, target })}
      </div>)

      expect(rendered.$('#elce-appearance-palette-select')).not.toBeNull()
      expect(rendered.$('#elce-appearance-color-group-label')?.textContent).toBe('Couleurs')
      expect(rendered.$('#elce-appearance-background-picker')).not.toBeNull()
      expect(rendered.$('#elce-appearance-typography-pair-select')).not.toBeNull()
      expect(rendered.$('#elce-appearance-heading-font-select')).toBeNull()
      expect(rendered.$('#elce-appearance-body-font-select')).toBeNull()
      expect(rendered.$('#elce-appearance-density-select')).not.toBeNull()
      expect(rendered.$('#elce-appearance-auto-contrast')).not.toBeNull()
      expect(rendered.$('#elce-appearance-frame')).not.toBeNull()
      expect((rendered.$('#elce-appearance-palette-select') as HTMLSelectElement | null)?.value).toBe('classic')
      expect((rendered.$('#elce-appearance-typography-pair-select') as HTMLSelectElement | null)?.value)
        .toBe('crimson-dm-sans')
      expect((rendered.$('#elce-appearance-density-select') as HTMLSelectElement | null)?.value).toBe('normal')
      expect(rendered.$('#elce-appearance-preset-select') !== null).toBe(target.kind === 'document')
      expect(rendered.$(`#elce-page-early-exit-${page.id}`) !== null).toBe(target.kind === 'page')
      if (target.kind === 'document') {
        expect((rendered.$('#elce-appearance-preset-select') as HTMLSelectElement).value).toBe('classic')
      }
      if (target.kind === 'page') {
        expect(rendered.$(`#elce-page-early-exit-text-${page.id}`)?.textContent)
          .toBe('Ignorer la contrainte de lecture')
      }
      expect(rendered.$('#elce-appearance-target-context')?.textContent).not.toMatch(/hérit|hérite/i)

      rendered.cleanup()
    }

    const projectPanel = render(<div id="appearance-frame-test-root">
      {renderAppearancePanel({
        view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), { kind: 'document' }),
        actions,
        target: { kind: 'document' },
      })}
    </div>)
    const frameToggle = projectPanel.$('#elce-appearance-frame') as HTMLInputElement | null
    if (frameToggle === null) throw new Error('The project panel has no Cadre checkbox.')
    await projectPanel.act(() => {
      frameToggle.checked = true
      frameToggle.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(controller.getSnapshot().context.units.view().data.appearance?.frame).toBe(true)
    projectPanel.cleanup()
    const projectResetPanel = render(<div id="appearance-frame-reset-test-root">
      {renderAppearancePanel({
        view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), { kind: 'document' }),
        actions,
        target: { kind: 'document' },
      })}
    </div>)
    const frameReset = projectResetPanel.$('#elce-appearance-frame-reset') as HTMLButtonElement | null
    if (frameReset === null) throw new Error('The project panel has no Cadre reset button.')
    await projectResetPanel.act(() => frameReset.click())
    expect(controller.getSnapshot().context.units.view().data.appearance?.frame).toBeUndefined()
    projectResetPanel.cleanup()

    const pageReadingPanel = render(<div id="appearance-page-reading-test-root">
      {renderAppearancePanel({
        view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), { kind: 'page', pageId: page.id }),
        actions,
        target: { kind: 'page', pageId: page.id },
      })}
    </div>)
    const pageReadingToggle = pageReadingPanel.$(`#elce-page-early-exit-${page.id}`) as HTMLInputElement | null
    if (pageReadingToggle === null) throw new Error('The page Style panel has no reading-constraint checkbox.')
    expect(pageReadingToggle.checked).toBe(false)
    await pageReadingPanel.act(() => {
      pageReadingToggle.checked = true
      pageReadingToggle.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(controller.getSnapshot().context.units.view().pages.find((candidate) => candidate.id === page.id)?.allowEarlyExit)
      .toBe(true)
    pageReadingPanel.cleanup()

    // A Result branch must keep its Texte court Card: the layout change targets a Carousel Card.
    const textCard = documentModel.bdcs.find((bdc) => bdc.type === BDC_TYPE.CARD
      && documentModel.bdcs.find((owner) => owner.id === bdc.parentBdcId)?.type === BDC_TYPE.CAROUSEL)
    const textCardParent = textCard?.parentBdcId === null || textCard?.parentBdcId === undefined
      ? undefined
      : documentModel.bdcs.find((bdc) => bdc.id === textCard.parentBdcId)
    const textCardPageId = textCard?.pageId ?? textCardParent?.pageId
    if (textCard === undefined || textCardPageId == null) throw new Error('The appearance panel fixture has no text Card on a page.')
    const cardTarget = { kind: 'bdc', bdcId: textCard.id } as const
    actions.createCardEditorActions()
      .setCardLayout(textCard.id, DEFAULT_PRESET_ID.IMAGE_TITLE)
    const imageTitlePanel = render(<div id="appearance-image-title-test-root">
      {renderAppearancePanel({
        view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), cardTarget),
        actions,
        target: cardTarget,
      })}
    </div>)
    expect(imageTitlePanel.$('#elce-appearance-background-gradient-background-surface')).not.toBeNull()
    expect(imageTitlePanel.$('#elce-appearance-background-gradient-background-accent')).not.toBeNull()
    expect(imageTitlePanel.$('#elce-appearance-background-gradient-background-accent-secondary')).not.toBeNull()
    expect(imageTitlePanel.$('#elce-appearance-text-color-picker')).toBeNull()
    expect(imageTitlePanel.$('#elce-appearance-auto-contrast')).toBeNull()
    const gradientChoice = imageTitlePanel.$('#elce-appearance-background-gradient-background-surface') as HTMLButtonElement | null
    if (gradientChoice === null) throw new Error('The image-title Card panel has no gradient choices.')
    await imageTitlePanel.act(() => gradientChoice.click())
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === textCard.id)?.appearance?.background)
      .toEqual({ kind: 'gradient', id: 'background-surface' })
    imageTitlePanel.cleanup()
    actions.resetAppearanceProperty(cardTarget, 'background')
    actions.createCardEditorActions()
      .setCardLayout(textCard.id, DEFAULT_PRESET_ID.TEXT_SHORT)

    const densityPanel = render(<div id="appearance-density-test-root">
      {renderAppearancePanel({
        view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), cardTarget),
        actions,
        target: cardTarget,
      })}
    </div>)
    const densitySelect = densityPanel.$('#elce-appearance-density-select') as HTMLSelectElement | null
    if (densitySelect === null) throw new Error('The text Card panel has no density select.')
    await densityPanel.act(() => {
      densitySelect.value = 'large'
      densitySelect.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const pairSelect = densityPanel.$('#elce-appearance-typography-pair-select') as HTMLSelectElement | null
    if (pairSelect === null) throw new Error('The text Card panel has no font-pair suggestion select.')
    await densityPanel.act(() => {
      pairSelect.value = 'inter-krub'
      pairSelect.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const updatedDocument = controller.getSnapshot().context.units.view()
    const updatedCard = updatedDocument.bdcs.find((bdc) => bdc.id === textCard.id)
    if (updatedCard === undefined) throw new Error('The changed text Card is absent from its document.')
    expect(updatedCard.appearance?.density).toBe('large')
    expect(updatedCard.appearance).toMatchObject({ headingFontId: 'inter', bodyFontId: 'krub' })
    expect(appearanceThemeCssAssetPathsForDocument(updatedDocument)).toContain('densities/large.css')
    densityPanel.cleanup()

    const transparentPanel = render(<div id="appearance-transparent-test-root">
      {renderAppearancePanel({
        view: actions.authoring.selectAppearanceViewModel(controller.getSnapshot(), cardTarget),
        actions,
        target: cardTarget,
      })}
    </div>)
    const transparentToggle = transparentPanel.$('#elce-appearance-background-transparent') as HTMLInputElement | null
    if (transparentToggle === null) throw new Error('The text Card panel has no Transparent checkbox.')
    await transparentPanel.act(() => {
      transparentToggle.checked = true
      transparentToggle.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === textCard.id)?.appearance?.density).toBe('none')
    const backgroundPicker = transparentPanel.$('#elce-appearance-background-picker') as HTMLInputElement | null
    if (backgroundPicker === null) throw new Error('The text Card panel has no background color picker.')
    await transparentPanel.act(() => {
      backgroundPicker.value = '#324b5a'
      backgroundPicker.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const reactivatedCard = controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === textCard.id)
    expect(reactivatedCard?.appearance?.density).toBe('normal')
    expect(reactivatedCard?.appearance?.background).toEqual({ kind: 'custom', value: '#324b5a' })
    transparentPanel.cleanup()

    controller.stop()
  })
})

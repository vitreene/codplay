import { unitReaderOf } from '../integration/fixtures/learning-unit-test-utils'
/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../learning-definition'
import { CAROUSEL_PLAYBACK_MODE } from '../../../resources/bdcs/carousel/carousel-config'
import { CHAPTER_TYPE } from '../organization/learning-organization-config'
import { EVALUATION_RESULT_ACTION } from '../evaluation/learning-evaluation-config'
import { ELCE_EVENTS } from './learning-reading-events'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { QUESTION_TYPE } from '../../../resources/bdcs/question/question-config'
import { BDC_LOCATION } from '../../../core/document/content-location'
import { applyDocumentCommand, createCardBdcCommand, createCarouselBdcCommand, createChapterCommand, createDefaultPageCommand, createEvaluationResultBdcCommand, createPageCommand, createQuestionBdcCommand, createSectionBdcCommand, createStandaloneCardBdcCommand, createStatisticalGraphBdcCommand, createStatisticalGraphCarouselBdcCommand, createSummaryBdcCommand } from '../integration/fixtures/learning-command-fixture'
import { learningDocumentService } from '../document/learning-document-service'
import { ElceQuestionService } from '../../../resources/bdcs/question/domain/question-service'
import { INITIAL_PROJECT_TEST_STATE } from './learning-test-state-types'
import type { ProfileDefinition } from '../profile/domain/learning-profile-types'
import type { ProjectTestState } from './learning-test-state-types'
import { LearningPlayer } from './learning-player'
import { LearningPageSceneCatalog } from './learning-page-scene-catalog'
import { LEARNING_PLAYER_STYLE_SHEET } from './learning-player-style'
import { learningPreviewService } from '../preview/learning-preview-service'
import type { PageSceneCache } from '../../../core/reading/page-scene-cache'
import type { SightyRuntimeApi } from '@codplay/sighty'
import { plainTextFromValue } from '../inline-text/learning-inline-text-value'

type IntersectionEntry = Pick<IntersectionObserverEntry, 'target' | 'intersectionRatio' | 'isIntersecting'>
type PointerMovement = Readonly<{ movementX?: number; movementY?: number }>

/** Delivers deterministic native-shaped intersection callbacks to the real adapter. */
class ControlledIntersectionObserver {
  static readonly instances: ControlledIntersectionObserver[] = []
  readonly targets = new Set<Element>()
  private readonly callback: IntersectionObserverCallback

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback
    ControlledIntersectionObserver.instances.push(this)
  }

  observe(target: Element): void {
    this.targets.add(target)
  }

  disconnect(): void {
    this.targets.clear()
  }

  deliver(entry: IntersectionEntry): void {
    this.deliverBatch([entry])
  }

  deliverBatch(entries: readonly IntersectionEntry[]): void {
    this.callback(entries.map((entry) => entry as IntersectionObserverEntry), this as unknown as IntersectionObserver)
  }
}

/** Runs pending CodPlay frames once so a queued public event reaches Sighty. */
function flushPendingFrames(pendingFrames: FrameRequestCallback[], timestamp = 0): void {
  const callbacks = pendingFrames.splice(0)
  for (const callback of callbacks) callback(timestamp)
}

/** Dispatches one pointer sample through the real browser capture source. */
function dispatchPointerEvent(target: EventTarget, type: string, movement: PointerMovement = {}): void {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    clientX: { value: 0 },
    clientY: { value: 0 },
    movementX: { value: movement.movementX ?? 0 },
    movementY: { value: movement.movementY ?? 0 },
  })
  target.dispatchEvent(event)
}

/** Waits for the player event queue to apply a native interaction. */
async function waitForPlayerActions(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 35))
}

/** Waits past the enlargement `move` (320 ms by default): inputs given before then are ignored. */
async function waitForViewportTransition(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 600))
}

describe('Elcé player composition', () => {
  let composition: LearningPlayer | undefined

  afterEach(() => {
    ControlledIntersectionObserver.instances.length = 0
    composition?.destroy()
    composition = undefined
    document.body.replaceChildren()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 })
  })

  it('contains vertical scroll chaining at the Flux scrollport boundary', () => {
    expect(LEARNING_PLAYER_STYLE_SHEET)
      .toMatch(/\.elce-flux-scrollport\s*\{[^}]*overscroll-behavior-y:\s*contain;/s)
  })

  it.each(['flux', 'diapo'] as const)('restores current Question answers while reusing the %s page resource', async (pageType) => {
    const initial = learningDocumentService.createInitialDocument()
    const pageCommand = pageType === 'diapo'
      ? createDefaultPageCommand(unitReaderOf(initial), { kind: PAGE_LOCATION.SCENARIO }, 'Question', PAGE_TYPE.DIAPO)
      : undefined
    const pageId = pageCommand?.pageId ?? 'page-a'
    const questionId = `question-cache-${pageType}`
    let model = pageCommand === undefined ? initial : applyDocumentCommand(initial, pageCommand)
    if (pageCommand !== undefined) {
      model = applyDocumentCommand(model, { type: 'bdc.carousel.delete', bdcId: pageCommand.bdcId })
    }
    model = applyDocumentCommand(model, createQuestionBdcCommand(questionId, pageId, pageType === 'flux' ? 1 : 0))
    const question = model.bdcs.find((bdc) => bdc.id === questionId)?.question
    if (question === null || question === undefined) throw new Error('Question fixture missing')
    const correct = question.answers.find((answer) => answer.correct)
    const incorrect = question.answers.find((answer) => !answer.correct)
    if (correct === undefined || incorrect === undefined) throw new Error('Question answers missing')
    const emptyState = { ...INITIAL_PROJECT_TEST_STATE, profileEnabled: false }
    const cache: PageSceneCache = new Map()
    const stage = document.createElement('div')
    document.body.append(stage)
    const emitted: string[] = []

    /** Rebuilds the real preview using a shared resource cache and a new reader state. */
    async function showAnswer(selectedId?: string) {
      composition?.destroy()
      const testState: ProjectTestState = selectedId === undefined ? emptyState : {
        ...emptyState,
        questionAnswers: { [pageId]: {
          answerIds: question!.answers.map((answer) => answer.id),
          selectedAnswerIds: [selectedId],
          expectedAnswerIds: [correct!.id],
          isCorrect: selectedId === correct!.id,
        } },
      }
      composition = learningPreviewService.createPlayer(stage, {
        documentModel: model, selectedPageId: pageId, mediaSources: {}, testState, sceneCache: cache,
      }) ?? undefined
      if (composition === undefined) throw new Error('Preview fixture missing')
      const runtime = (composition as unknown as { runtime: { api: {
        events: { onEvent(listener: (event: { name: string }) => void): () => void }
      } } }).runtime.api
      runtime.events.onEvent((event) => emitted.push(event.name))
      await composition.initialize()
      await waitForPlayerActions()
      return Array.from(stage.querySelectorAll<HTMLInputElement>('.elce-card--question input'))
    }

    const empty = await showAnswer()
    expect(empty.map((input) => input.checked)).toEqual([false, false])
    const source = cache.get(pageId)?.source
    const correctInputs = await showAnswer(correct.id)
    expect(cache.get(pageId)?.source).toBe(source)
    expect(correctInputs.map((input) => input.checked)).toEqual(question.answers.map((answer) => answer.id === correct.id))
    expect(correctInputs.every((input) => input.disabled)).toBe(true)
    const runtime = (composition as unknown as { runtime: { api: SightyRuntimeApi } }).runtime.api
    const instance = runtime.getInstance(`scene-${pageId}`)
    if (instance === undefined) throw new Error('Question instance missing')
    await instance.telco.pause()
    await instance.telco.seek(0)
    await instance.telco.play()
    await waitForPlayerActions()
    expect(correctInputs.map((input) => input.checked)).toEqual(question.answers.map((answer) => answer.id === correct.id))
    const incorrectInputs = await showAnswer(incorrect.id)
    expect(cache.get(pageId)?.source).toBe(source)
    expect(incorrectInputs.map((input) => input.checked)).toEqual(question.answers.map((answer) => answer.id === incorrect.id))
    const resetInputs = await showAnswer()
    expect(cache.get(pageId)?.source).toBe(source)
    expect(resetInputs.map((input) => input.checked)).toEqual([false, false])
    expect(resetInputs.every((input) => !input.disabled)).toBe(true)
    expect(emitted).not.toContain(ELCE_EVENTS.QUESTION_ANSWERED)
  })

  it('reuses unchanged page scenes across organization changes and rebuilds only an edited page scene', () => {
    const initial = learningDocumentService.createInitialDocument()
    const pageCommand = createDefaultPageCommand(unitReaderOf(initial), { kind: PAGE_LOCATION.SCENARIO })
    const withPages = applyDocumentCommand(initial, pageCommand)
    const cache: PageSceneCache = new Map()
    const first = new LearningPageSceneCatalog().build(withPages, {}, cache)
    const moved = applyDocumentCommand(withPages, {
      type: 'page.move',
      pageId: pageCommand.pageId,
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: withPages.chapters[0]!.id },
    })
    const reordered = new LearningPageSceneCatalog().build(moved, {}, cache)

    expect(reordered.scenes['scene-page-a']).toBe(first.scenes['scene-page-a'])
    expect(reordered.scenes[`scene-${pageCommand.pageId}`]).toBe(first.scenes[`scene-${pageCommand.pageId}`])

    const sectionBdc = moved.bdcs.find((bdc) => bdc.id === moved.pages[0]?.bdcIds[0])!
    const edited = applyDocumentCommand(moved, {
      type: 'bdc.section.update',
      bdcId: sectionBdc.id,
      title: 'Titre corrigé',
      markup: '<p>Contenu corrigé</p>',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Contenu corrigé' }] }] },
    })
    const synchronized = new LearningPageSceneCatalog().build(edited, {}, cache)

    expect(synchronized.scenes['scene-page-a']).not.toBe(reordered.scenes['scene-page-a'])
    expect(synchronized.scenes[`scene-${pageCommand.pageId}`]).toBe(reordered.scenes[`scene-${pageCommand.pageId}`])
  })

  it('rebuilds a Summary BDC scene when its host page changes chapter scope', () => {
    let documentModel = learningDocumentService.createInitialDocument()
    documentModel = applyDocumentCommand(documentModel, createSummaryBdcCommand('bdc-summary', 'page-a', 1))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'chapter.create',
      chapterId: 'chapter-destination',
      name: 'Chapitre destination',
    })
    const cache: PageSceneCache = new Map()
    const first = new LearningPageSceneCatalog().build(documentModel, {}, cache)
    const firstSource = first.scenes['scene-page-a']
    documentModel = applyDocumentCommand(documentModel, {
      type: 'page.move',
      pageId: 'page-a',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-destination' },
    })
    const reparented = new LearningPageSceneCatalog().build(documentModel, {}, cache)

    expect(reparented.scenes['scene-page-a']).not.toBe(firstSource)
  })

  it('mounts the layout, slot and Flux page through Sighty and CodPlay', async () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: learningDocumentService.createInitialDocument() })

    await composition.initialize()

    expect(stage.querySelector('.elce-player-layout')).not.toBeNull()
    expect(stage.querySelector('.elce-player-layout__content-slot')?.tagName).toBe('SECTION')
    expect(stage.querySelector('.elce-player-layout__content-slot')?.id).toBe('elce-document-content-region')
    expect(stage.querySelector('.elce-player-layout__menu')).not.toBeNull()
    expect(stage.querySelector('.elce-player-layout__title')).not.toBeNull()
    expect(stage.querySelector('.elce-player-layout__navigation')).not.toBeNull()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A')
    expect(stage.querySelector('.elce-player-navigation__button--next')).not.toBeNull()
    expect(stage.querySelector('.elce-player-menu__page-button')?.getAttribute('data-active')).toBe('true')
    expect(stage.querySelector('.elce-flux-scrollport')).not.toBeNull()
    expect(stage.querySelector('.elce-flux-article')).not.toBeNull()
  })

  it('validates the profile form and routes a valid submission to the root summary', async () => {
    const initial = learningDocumentService.createInitialDocument()
    const profile: ProfileDefinition = {
      properties: [{
        id: 'profile-display-name',
        name: 'display_name',
        label: 'Nom',
        type: 'text',
        required: true,
        choices: [],
      }, {
        id: 'profile-age',
        name: 'age',
        label: 'Âge',
        type: 'number',
        required: false,
        choices: [],
      }, {
        id: 'profile-role',
        name: 'role',
        label: 'Rôle',
        type: 'choice-one',
        required: true,
        choices: [
          { id: 'role-author', label: 'Auteur' },
          { id: 'role-reader', label: 'Lecteur' },
        ],
      }, {
        id: 'profile-topics',
        name: 'topics',
        label: 'Sujets',
        type: 'choice-many',
        required: false,
        choices: [
          { id: 'topic-code', label: 'Code' },
          { id: 'topic-art', label: 'Art' },
        ],
      }],
      fieldPropertyIds: ['profile-display-name', 'profile-age', 'profile-role', 'profile-topics'],
      constraints: [],
      readingConstraints: [],
    }
    let documentModel = applyDocumentCommand(initial, { type: 'profile.definition.update', profile })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'summary.settings.update',
      summary: { ...documentModel.data.summary, showAtRoot: true },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const testStates: ProjectTestState[] = []
    const profileComposition = learningPreviewService.createPlayer(stage, {
      documentModel,
      selectedPageId: null,
      mediaSources: {},
      testState: INITIAL_PROJECT_TEST_STATE,
      onTestStateChange: (state) => { testStates.push(state) },
    })
    if (profileComposition === null) throw new Error('La composition de prévisualisation du profil est absente.')
    composition = profileComposition

    await profileComposition.initialize()

    expect(stage.querySelector('.elce-profile-form')).not.toBeNull()
    const submit = stage.querySelector<HTMLButtonElement>('.elce-profile-form__submit')
    submit?.click()
    await waitForPlayerActions()
    expect(stage.querySelector('.elce-profile-form__field')?.textContent).toContain('Nom')
    expect(stage.querySelector('[role="status"]')?.textContent).toContain('Nom est obligatoire.')
    expect(stage.querySelector('.elce-summary--root')).toBeNull()

    const input = stage.querySelector<HTMLInputElement>('.elce-profile-form input[type="text"]')
    expect(input).not.toBeNull()
    if (input === null || submit === null) throw new Error('Le formulaire Profil ne s’est pas monté.')
    input.value = 'Ada'
    input.dispatchEvent(new Event('change', { bubbles: true }))
    const ageInput = stage.querySelector<HTMLInputElement>('.elce-profile-form input[type="number"]')
    const roleInput = stage.querySelector<HTMLInputElement>('.elce-profile-form input[type="radio"][value="role-author"]')
    const topicInputs = stage.querySelectorAll<HTMLInputElement>('.elce-profile-form input[type="checkbox"]')
    expect(ageInput).not.toBeNull()
    expect(roleInput).not.toBeNull()
    expect(topicInputs).toHaveLength(2)
    if (ageInput === null || roleInput === null) throw new Error('Les champs Profil typés ne se sont pas montés.')
    ageInput.value = '35'
    ageInput.dispatchEvent(new Event('change', { bubbles: true }))
    roleInput.checked = true
    roleInput.dispatchEvent(new Event('change', { bubbles: true }))
    const topicCode = stage.querySelector<HTMLInputElement>('.elce-profile-form input[type="checkbox"][value="topic-code"]')
    const topicArt = stage.querySelector<HTMLInputElement>('.elce-profile-form input[type="checkbox"][value="topic-art"]')
    expect(topicCode).not.toBeNull()
    expect(topicArt).not.toBeNull()
    if (topicCode === null || topicArt === null) throw new Error('Les choix multiples du profil sont absents.')
    topicCode.checked = true
    topicCode.dispatchEvent(new Event('change', { bubbles: true }))
    topicArt.checked = true
    topicArt.dispatchEvent(new Event('change', { bubbles: true }))
    await waitForPlayerActions()
    expect(testStates.at(-1)).toMatchObject({
      profileValues: {
        'profile-display-name': 'Ada',
        'profile-age': 35,
        'profile-role': 'role-author',
        'profile-topics': ['topic-code', 'topic-art'],
      },
    })
    submit.click()
    await waitForPlayerActions()

    expect(stage.querySelector('.elce-player-profile-complete')).not.toBeNull()
    const submittedState = testStates.at(-1)
    expect(submittedState).toMatchObject({
      profileSubmitted: true,
      profileValues: {
        'profile-display-name': 'Ada',
        'profile-age': 35,
        'profile-role': 'role-author',
        'profile-topics': ['topic-code', 'topic-art'],
      },
    })
    if (submittedState === undefined) throw new Error('La validation du profil n’a pas publié son état test.')

    profileComposition.destroy()
    const submittedComposition = learningPreviewService.createPlayer(stage, {
      documentModel,
      selectedPageId: null,
      mediaSources: {},
      testState: submittedState,
    })
    if (submittedComposition === null) throw new Error('La composition de prévisualisation après profil est absente.')
    composition = submittedComposition
    await submittedComposition.initialize()
    expect(stage.querySelector('.elce-summary--root')).not.toBeNull()
  })

  it.each([true, false])('keeps root summary and page navigation working with menu visibility %s', async (showInMenu) => {
    const initial = learningDocumentService.createInitialDocument()
    const withPages = applyDocumentCommand(initial, createPageCommand({
      pageId: 'page-b',
      bdcId: 'section-b',
      name: 'Second page',
      placement: { kind: PAGE_LOCATION.SCENARIO },
    }))
    const documentModel = applyDocumentCommand(withPages, {
      type: 'summary.settings.update',
      summary: { ...withPages.data.summary, showInMenu, showAtRoot: true, pageContinuationMode: 'free' },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = learningPreviewService.createPlayer(stage, { documentModel, selectedPageId: null, mediaSources: {} }) ?? undefined
    if (composition === undefined) throw new Error('La composition de prévisualisation est absente.')
    await composition.initialize()

    const layout = stage.querySelector<HTMLElement>('.elce-player-layout')!
    expect(layout.dataset.menuVisible).toBe(String(showInMenu))
    expect(stage.querySelectorAll('.elce-player-menu__page-button')).toHaveLength(2)
    expect(stage.querySelector('.elce-summary--root')).not.toBeNull()
    expect(stage.querySelector('.elce-player-navigation__status')?.textContent).toBe('Page 1 sur 3')
    expect(stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button:not(.elce-player-navigation__button--next)')?.disabled).toBe(true)
    expect(stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button:not(.elce-player-navigation__button--next)')?.hidden).toBe(true)
    expect(stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')!.disabled).toBe(false)
    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')!.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A'))
    expect(stage.querySelector('.elce-player-navigation__status')?.textContent).toBe('Page 2 sur 3')
    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button:not(.elce-player-navigation__button--next)')!.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-summary--root')).not.toBeNull())
    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')!.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A'))
    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')!.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Second page'))
    expect(stage.querySelector('.elce-player-navigation__status')?.textContent).toBe('Page 3 sur 3')
    expect(layout.dataset.menuVisible).toBe(String(showInMenu))
  })

  it.each([true, false])('keeps the summary return independent of endpage completion when enabled %s', async (showAtRoot) => {
    const initial = learningDocumentService.createInitialDocument()
    const documentModel = applyDocumentCommand(initial, {
      type: 'summary.settings.update', summary: { ...initial.data.summary, showAtRoot },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = learningPreviewService.createPlayer(stage, { documentModel, selectedPageId: 'page-a', mediaSources: {} }) ?? undefined
    if (composition === undefined) throw new Error('La composition de prévisualisation est absente.')
    await composition.initialize()

    expect(stage.querySelector('.elce-summary--root')).toBeNull()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A')
    expect(stage.querySelector('.elce-player-navigation__status')?.textContent).toBe(showAtRoot ? 'Page 2 sur 2' : 'Page 1 sur 1')
    const previous = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button:not(.elce-player-navigation__button--next)')!
    expect(previous.disabled).toBe(!showAtRoot)
    expect(previous.hidden).toBe(!showAtRoot)
    if (showAtRoot) {
      expect(previous.disabled).toBe(false)
      previous.click()
      await vi.waitFor(() => expect(stage.querySelector('.elce-summary--root')).not.toBeNull())
      stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')!.click()
      await vi.waitFor(() => expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A'))
    }
  })

  it.each(['flux', 'diapo'] as const)('plays a root-scoped Summary BDC on a %s page and opens the main summary action', async (pageType) => {
    const initial = learningDocumentService.createInitialDocument()
    let documentModel = initial
    let pageId = 'page-a'
    if (pageType === 'flux') {
      documentModel = applyDocumentCommand(documentModel, {
        type: 'page.move',
        pageId,
        placement: { kind: PAGE_LOCATION.SCENARIO },
      })
    }
    if (pageType === 'diapo') {
      const pageCommand = createDefaultPageCommand(unitReaderOf(documentModel), { kind: PAGE_LOCATION.SCENARIO }, 'Diapo Sommaire', PAGE_TYPE.DIAPO)
      pageId = pageCommand.pageId
      documentModel = applyDocumentCommand(documentModel, pageCommand)
      documentModel = applyDocumentCommand(documentModel, { type: 'bdc.carousel.delete', bdcId: pageCommand.bdcId })
    }
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-b',
      bdcId: 'bdc-section-b',
      name: 'Page B',
      placement: { kind: PAGE_LOCATION.SCENARIO },
    }))
    documentModel = applyDocumentCommand(documentModel, createSummaryBdcCommand('bdc-summary', pageId, pageType === 'flux' ? 1 : 0))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'summary.settings.update',
      summary: {
        ...documentModel.data.summary,
        displayMode: 'pages',
        showAtRoot: true,
        permanentAccess: true,
        pageContinuationMode: 'free',
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const preview = learningPreviewService.createPlayer(stage, {
      documentModel,
      selectedPageId: pageId,
      mediaSources: {},
    })
    if (preview === null) throw new Error('The Summary BDC preview is missing.')
    composition = preview

    await preview.initialize()

    const embeddedSummary = stage.querySelector<HTMLElement>('.elce-summary--embedded')
    expect(embeddedSummary).not.toBeNull()
    expect(embeddedSummary?.querySelectorAll('.elce-summary__entry-link--page')).toHaveLength(pageType === 'flux' ? 2 : 3)
    const pageBEntry = embeddedSummary?.querySelector<HTMLAnchorElement>('.elce-summary__entry-link--page[data-page-id="page-b"]')
    expect(pageBEntry?.textContent).toBe('Page B')
    pageBEntry?.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page B'))

    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button:not(.elce-player-navigation__button--next)')?.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-player-title')?.textContent).toBe(pageType === 'flux' ? 'Page A' : 'Diapo Sommaire'))
    stage.querySelector<HTMLButtonElement>('.elce-summary__return-to-main')?.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-summary--root')).not.toBeNull())
  })

  it('routes the active page to the root summary from its menu link', async () => {
    const initial = learningDocumentService.createInitialDocument()
    const documentModel = applyDocumentCommand(initial, {
      type: 'summary.settings.update',
      summary: { ...initial.data.summary, showAtRoot: true, showInMenu: true, permanentAccess: true },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const playerComposition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: documentModel.pages[0]?.id,
    })
    composition = playerComposition

    await playerComposition.initialize()

    expect(stage.querySelector('.elce-summary--root')).toBeNull()
    const summaryLink = stage.querySelector<HTMLButtonElement>('.elce-player-menu__chapter-button')
    expect(summaryLink).not.toBeNull()
    expect(summaryLink?.textContent).toContain('Sommaire')
    summaryLink?.click()
    await waitForPlayerActions()

    expect(stage.querySelector('.elce-summary--root')).not.toBeNull()
  })

  it('uses the existing menu binder for plugin focus, ARIA, summary close, and breakpoint changes', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 390 })
    const initial = learningDocumentService.createInitialDocument()
    const documentModel = applyDocumentCommand(initial, {
      type: 'summary.settings.update',
      summary: { ...initial.data.summary, showAtRoot: true, showInMenu: true, permanentAccess: true },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel })
    await composition.initialize()

    const drawer = stage.querySelector<HTMLElement>('.elce-player-menu-drawer')
    const toggle = stage.querySelector<HTMLButtonElement>('.elce-player-menu-toggle')
    const close = stage.querySelector<HTMLButtonElement>('.elce-player-menu-close')
    expect(drawer?.getAttribute('role')).toBe('dialog')
    expect(drawer?.getAttribute('aria-hidden')).toBe('true')
    expect(drawer?.hasAttribute('inert')).toBe(true)
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')

    toggle?.click()
    await vi.waitFor(() => expect(drawer?.dataset.open).toBe('true'))
    await vi.waitFor(() => expect(drawer?.getAttribute('aria-hidden')).toBe('false'))
    await vi.waitFor(() => expect(document.activeElement).toBe(close))
    const focusable = Array.from(drawer?.querySelectorAll<HTMLButtonElement>(
      '.elce-player-menu-close, .elce-player-menu__chapter-button, .elce-player-menu__page-button',
    ) ?? []).filter((button) => !button.disabled)
    const last = focusable.at(-1)
    if (last === undefined) throw new Error('Le menu doit fournir une dernière cible de focus.')
    last.focus()
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    last.dispatchEvent(tab)
    expect(tab.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(close)

    close?.click()
    await vi.waitFor(() => expect(drawer?.getAttribute('aria-hidden')).toBe('true'))
    await vi.waitFor(() => expect(document.activeElement).toBe(toggle))
    expect(drawer?.hasAttribute('inert')).toBe(true)

    toggle?.click()
    await vi.waitFor(() => expect(drawer?.dataset.open).toBe('true'))
    drawer?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await vi.waitFor(() => expect(drawer?.getAttribute('aria-hidden')).toBe('true'))
    await vi.waitFor(() => expect(document.activeElement).toBe(toggle))

    toggle?.click()
    await vi.waitFor(() => expect(drawer?.dataset.open).toBe('true'))
    stage.querySelector<HTMLButtonElement>('[data-menu-summary="true"]')?.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-summary--root')).not.toBeNull())
    await vi.waitFor(() => expect(drawer?.getAttribute('aria-hidden')).toBe('true'))

    toggle?.click()
    await vi.waitFor(() => expect(drawer?.dataset.open).toBe('true'))
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 })
    window.dispatchEvent(new Event('resize'))
    await vi.waitFor(() => expect(drawer?.dataset.open).toBe('false'))
    expect(drawer?.hasAttribute('role')).toBe(false)
    expect(drawer?.getAttribute('aria-hidden')).toBe('false')
    expect(drawer?.hasAttribute('inert')).toBe(false)
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
  })

  it('opens a sequentially locked destination from a Section page link', async () => {
    const initial = learningDocumentService.createInitialDocument()
    const withTarget = applyDocumentCommand(initial, createPageCommand({
      pageId: 'page-b',
      bdcId: 'bdc-section-b',
      name: 'Page B',
      placement: { kind: PAGE_LOCATION.SCENARIO },
    }))
    const documentModel = applyDocumentCommand(withTarget, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: '',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Avant ' },
        { type: 'pageLinkLabel', attrs: {
          pageId: 'page-b',
          fallbackLabel: 'Page B',
          presentation: 'button',
        } },
        { type: 'text', text: ' après' },
      ] }] },
      markup: '<p id="section-text-1">Avant <span data-elce-page-id="page-b" data-elce-page-presentation="button" class="elce-inline-label elce-inline-label--page elce-inline-label--button">Page B</span> après</p>',
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: 'page-a' })
    await composition.initialize()

    const link = stage.querySelector<HTMLButtonElement>('.elce-inline-link--button[data-page-id="page-b"]')
    expect(stage.querySelector('.elce-inline-label--button')).toBeNull()
    expect(link?.textContent).toBe('Page B')
    link?.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page B'))
    expect(stage.querySelector('.elce-player-navigation__status')?.textContent).toBe('Page 2 sur 2')

    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button:not(.elce-player-navigation__button--next)')?.click()
    await vi.waitFor(() => expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A'))
  })

  it('keeps a profile-locked page in the summary and blocks its menu entry', async () => {
    const initial = learningDocumentService.createInitialDocument()
    const withPage = applyDocumentCommand(initial, createPageCommand({
      pageId: 'page-b',
      bdcId: 'bdc-section-b',
      name: 'Page B',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' },
    }))
    const documentModel = applyDocumentCommand(withPage, {
      type: 'profile.definition.update',
      profile: {
        ...withPage.data.profile,
        properties: [{
          id: 'profile-region', name: 'region', label: 'Région', type: 'text', required: false, choices: [],
        }],
        constraints: [{
          id: 'locked-page',
          target: { kind: 'page', id: 'page-b' },
          conditions: [{
            propertyId: 'profile-region',
            condition: { kind: 'text', operator: 'equals', value: 'teacher' },
            joinWithNext: null,
          }],
          unmetBehavior: 'lock',
        }],
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const testState: ProjectTestState = {
      ...INITIAL_PROJECT_TEST_STATE,
      profileEnabled: true,
      profileSubmitted: true,
      profileValues: { 'profile-region': 'student' },
    }
    const preview = learningPreviewService.createPlayer(stage, {
      documentModel,
      selectedPageId: 'page-b',
      mediaSources: {},
      testState,
    })
    if (preview === null) throw new Error('La composition de prévisualisation est absente.')
    composition = preview

    await preview.initialize()

    const pageEntry = stage.querySelector<HTMLButtonElement>('.elce-player-menu__page-button[data-page-id="page-b"]')
    expect(pageEntry).not.toBeNull()
    expect(pageEntry?.getAttribute('data-locked')).toBe('true')
    expect(pageEntry?.getAttribute('aria-label')).toBe('Page B, verrouillé')
    expect(pageEntry?.disabled).toBe(true)
    pageEntry?.click()
    await waitForPlayerActions()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A')
  })

  it('shows a locked chapter entry when its chapter visibility condition fails', async () => {
    const initial = learningDocumentService.createInitialDocument()
    const withChapter = applyDocumentCommand(initial, {
      type: 'chapter.create', chapterId: 'chapter-2', name: 'Chapitre 2',
    })
    const withPage = applyDocumentCommand(withChapter, createPageCommand({
      pageId: 'page-b',
      bdcId: 'bdc-section-b',
      name: 'Page B',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-2' },
    }))
    const withSummary = applyDocumentCommand(withPage, {
      type: 'summary.settings.update',
      summary: { ...withPage.data.summary, displayMode: 'chapters', showAtRoot: true },
    })
    const documentModel = applyDocumentCommand(withSummary, {
      type: 'profile.definition.update',
      profile: {
        ...withSummary.data.profile,
        properties: [{
          id: 'profile-region', name: 'region', label: 'Région', type: 'text', required: false, choices: [],
        }],
        constraints: [{
          id: 'locked-chapter',
          target: { kind: 'chapter', id: 'chapter-2' },
          conditions: [{
            propertyId: 'profile-region',
            condition: { kind: 'text', operator: 'equals', value: 'teacher' },
            joinWithNext: null,
          }],
          unmetBehavior: 'lock',
        }],
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const preview = learningPreviewService.createPlayer(stage, {
      documentModel,
      selectedPageId: 'page-b',
      mediaSources: {},
      testState: {
        ...INITIAL_PROJECT_TEST_STATE,
        profileEnabled: true,
        profileSubmitted: true,
        profileValues: { 'profile-region': 'student' },
      },
    })
    if (preview === null) throw new Error('La composition de prévisualisation est absente.')
    composition = preview

    await preview.initialize()

    expect(stage.querySelector('.elce-summary--root')).not.toBeNull()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Sommaire')
    expect(stage.querySelector('.elce-summary__title')).toBeNull()
    const chapterEntry = stage.querySelector<HTMLAnchorElement>('.elce-summary__entry-link--chapter[data-page-id="page-b"]')
    expect(chapterEntry?.textContent).toBe('Chapitre 2')
    expect(chapterEntry?.getAttribute('data-locked')).toBe('true')
    expect(chapterEntry?.getAttribute('aria-label')).toBe('Chapitre 2, verrouillé')
    expect(chapterEntry?.getAttribute('aria-disabled')).toBe('true')
    expect(chapterEntry?.getAttribute('data-reading-status')).toBe('locked')
    expect(chapterEntry?.getAttribute('aria-label')).toBe('Chapitre 2, verrouillé')
    expect(stage.querySelectorAll('.elce-summary__entry-link--chapter').length).toBeGreaterThan(0)
    expect(stage.querySelectorAll('.elce-summary__entry-link--page')).toHaveLength(0)
    expect(stage.querySelectorAll('.elce-player-menu__chapter-button').length).toBeGreaterThan(0)
    expect(stage.querySelectorAll('.elce-player-menu__page-button')).toHaveLength(0)
  })

  it('reveals chapter contents independently in the root Summary and the menu', async () => {
    let documentModel = learningDocumentService.createInitialDocument()
    documentModel = applyDocumentCommand(documentModel, {
      type: 'chapter.create', chapterId: 'chapter-foldable', name: 'Chapitre dépliant',
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'page.move', pageId: 'page-a', placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-foldable' },
    })
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-b', bdcId: 'bdc-section-b', name: 'Page B',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-foldable' },
    }))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'chapter.create', chapterId: 'chapter-nested', name: 'Chapitre imbriqué', parentChapterId: 'chapter-foldable',
    })
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-c', bdcId: 'bdc-section-c', name: 'Page C',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-nested' },
    }))
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-d', bdcId: 'bdc-section-d', name: 'Page D',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-nested' },
    }))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'summary.settings.update',
      summary: { ...documentModel.data.summary, displayMode: 'chapters', showAtRoot: true, showInMenu: true },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const preview = learningPreviewService.createPlayer(stage, {
      documentModel,
      selectedPageId: null,
      mediaSources: {},
      previewAccessMode: 'author',
    })
    if (preview === null) throw new Error('La composition de prévisualisation est absente.')
    composition = preview

    await preview.initialize()

    const runtime = (preview as unknown as { readonly runtime: { readonly api: SightyRuntimeApi } }).runtime.api
    const emittedEvents: string[] = []
    const removeEventListener = runtime.events.onEvent((event) => emittedEvents.push(event.name))

    const rootDisclosure = stage.querySelector<HTMLDetailsElement>('.elce-summary--root .elce-summary__chapter-disclosure')!
    const menuDisclosures = Array.from(stage.querySelectorAll<HTMLDetailsElement>('.elce-player-menu__chapter-disclosure'))
    const menuDisclosure = menuDisclosures[0]!
    const nestedMenuDisclosure = menuDisclosures[1]!
    expect(rootDisclosure.open).toBe(false)
    expect(menuDisclosure.open).toBe(false)
    rootDisclosure.querySelector('summary')?.click()
    expect(rootDisclosure.open).toBe(true)
    expect(stage.querySelector('.elce-summary--root .elce-summary__entry-link--page[data-page-id="page-b"]')).not.toBeNull()
    const nestedRootDisclosure = stage.querySelector<HTMLDetailsElement>('.elce-summary--root .elce-summary__chapter-disclosure[id$="chapter-disclosure-chapter-nested"]')
    expect(nestedRootDisclosure?.open).toBe(false)
    nestedRootDisclosure?.querySelector('summary')?.click()
    expect(nestedRootDisclosure?.open).toBe(true)
    expect(stage.querySelector('.elce-summary--root .elce-summary__entry-link--page[data-page-id="page-d"]')).not.toBeNull()
    expect(nestedMenuDisclosure.open).toBe(false)

    stage.querySelector<HTMLAnchorElement>('.elce-summary--root .elce-summary__entry-link--chapter[data-page-id="page-c"]')?.click()
    await waitForPlayerActions()
    expect(emittedEvents).toContain(`${ELCE_EVENTS.MENU_PREFIX}page-c`)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page C')
    expect(menuDisclosure.open).toBe(true)
    expect(nestedMenuDisclosure.open).toBe(true)
    const pageButton = stage.querySelector<HTMLButtonElement>('.elce-player-menu__page-button[data-page-id="page-b"]')
    expect(pageButton).not.toBeNull()
    pageButton?.click()
    await waitForPlayerActions()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page B')
    removeEventListener()
  })

  it.each([
    { finishedPageIds: [], status: 'unread', label: 'Non lu' },
    { finishedPageIds: ['page-a'], status: 'partial', label: 'Lu partiellement' },
    { finishedPageIds: ['page-a', 'page-b'], status: 'read', label: 'Lu' },
  ])('shows the $status icon for chapter progress', async ({ finishedPageIds, status, label }) => {
    let documentModel = learningDocumentService.createInitialDocument()
    documentModel = applyDocumentCommand(documentModel, {
      type: 'chapter.create', chapterId: 'chapter-progress', name: 'Chapitre progression',
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'page.move', pageId: 'page-a', placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-progress' },
    })
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-b', bdcId: 'section-b', name: 'Page B',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-progress' },
    }))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'summary.settings.update',
      summary: { ...documentModel.data.summary, displayMode: 'pages', showAtRoot: true },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const preview = learningPreviewService.createPlayer(stage, {
      documentModel,
      selectedPageId: null,
      mediaSources: {},
      testState: { ...INITIAL_PROJECT_TEST_STATE, finishedPageIds },
    })
    if (preview === null) throw new Error('La composition de prévisualisation est absente.')
    composition = preview

    await preview.initialize()

    const icon = stage.querySelector<HTMLElement>('.elce-summary__chapter-status')
    expect(icon?.dataset.readingStatus).toBe(status)
    expect(icon?.getAttribute('aria-label')).toBe(label)
    const title = stage.querySelector('.elce-summary__chapter-title--with-status')
    expect(title?.textContent).toBe('Chapitre progression')
    expect(title?.contains(icon ?? null)).toBe(true)
  })

  it('plays the default Question BDC of a page created in an Evaluation chapter', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    const withEvaluation = applyDocumentCommand(initialDocument, createChapterCommand(unitReaderOf(initialDocument),
      undefined,
      CHAPTER_TYPE.EVALUATION,
    ))
    const evaluationChapter = withEvaluation.chapters.at(-1)!
    const pageCommand = createDefaultPageCommand(unitReaderOf(withEvaluation), {
      kind: PAGE_LOCATION.CHAPTER,
      chapterId: evaluationChapter.id,
    })
    const documentModel = applyDocumentCommand(withEvaluation, pageCommand)
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: pageCommand.pageId })

    await composition.initialize()

    expect(stage.querySelector('.elce-card--question')).not.toBeNull()
    expect(stage.querySelector('.elce-card--section')).toBeNull()
    expect(stage.querySelectorAll('input[type="radio"]')).toHaveLength(2)
  })

  it('plays a Carousel BDC and switches its view through the CodPlay dot event', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    let withCarousel = applyDocumentCommand(initialDocument, createCarouselBdcCommand('bdc-carousel-1', 'page-a', 1))
    withCarousel = applyDocumentCommand(withCarousel, createCardBdcCommand('bdc-carousel-card-2', 'bdc-carousel-1', 1, DEFAULT_PRESET_ID.TEXT_SHORT))
    const carousel = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-1')!.carousel!
    const documentModel = applyDocumentCommand(withCarousel, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-carousel-1',
      carousel,
    })
    expect(carousel.playbackMode).toBe(CAROUSEL_PLAYBACK_MODE.MANUAL)
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
    })

    await composition.initialize()

    const viewElements = stage.querySelectorAll<HTMLElement>('.elce-carousel-view')
    const navigationDots = stage.querySelectorAll<HTMLButtonElement>('.elce-carousel-dot')
    expect(stage.querySelector('.elce-card--carousel')).not.toBeNull()
    expect(viewElements).toHaveLength(2)
    expect(viewElements[0]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(viewElements[1]?.classList.contains('elce-carousel-view--hidden')).toBe(true)
    expect(viewElements[0]?.querySelector(':scope > h2.elce-card__title')).toBeNull()
    expect(viewElements[0]?.querySelector('h2 h2, p p, footer footer')).toBeNull()

    navigationDots[1]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 40))

    expect(viewElements[0]?.classList.contains('elce-carousel-view--hidden')).toBe(true)
    expect(viewElements[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(navigationDots[1]?.getAttribute('aria-current')).toBe('true')
    expect(navigationDots[1]?.getAttribute('aria-label')).toBe('Aller à la vue 2')
  })

  it('plays a bold image-title Card with its derived gradient through Carousel navigation', async () => {
    const withMedia = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'image-title-media', name: 'cover.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    let documentModel = applyDocumentCommand(withMedia, createCarouselBdcCommand('image-title-carousel', 'page-a', 1))
    const carousel = documentModel.bdcs.find((bdc) => bdc.id === 'image-title-carousel')
    const firstCardId = carousel?.carousel?.cards[0]?.bdcId
    if (firstCardId === undefined) throw new Error('The image-title Carousel has no first Card.')
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'image-title-next-card',
      'image-title-carousel',
      1,
      DEFAULT_PRESET_ID.TEXT_SHORT,
    ))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.layout.set',
      bdcId: firstCardId,
      layoutId: DEFAULT_PRESET_ID.IMAGE_TITLE,
    })
    const firstCard = documentModel.bdcs.find((bdc) => bdc.id === firstCardId)?.card
    if (firstCard === undefined || firstCard === null) throw new Error('The first Carousel Card has no content.')
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.update',
      bdcId: firstCardId,
      card: { ...firstCard, title: 'Titre centré et gras' },
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set',
      bdcId: firstCardId,
      mediaId: 'image-title-media',
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'appearance.background.set',
      target: { kind: 'bdc', bdcId: firstCardId },
      value: { kind: 'gradient', id: 'background-accent-secondary' },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const image = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22%3E%3C/svg%3E'
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: { 'image-title-media': image },
    })

    await composition.initialize()

    const imageTitleCard = stage.querySelector<HTMLElement>('.elce-card--image-title')
    const firstView = imageTitleCard?.closest<HTMLElement>('.elce-carousel-view')
    const title = imageTitleCard?.querySelector<HTMLElement>('.elce-card__title')
    const imageElement = imageTitleCard?.querySelector<HTMLImageElement>('.elce-card__image img')
    expect(title?.textContent).toBe('Titre centré et gras')
    expect(firstView?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(imageElement?.getAttribute('src')).toBe(image)
    expect(getComputedStyle(title!).fontWeight).toMatch(/^(700|bold)$/)

    const dots = stage.querySelectorAll<HTMLButtonElement>('.elce-carousel-dot')
    dots[1]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 40))
    expect(stage.querySelector('.elce-carousel-view--visible .elce-card--image-title')).toBeNull()
  })

  it('renders an image-title Card as a direct Diapo block', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    const diapoCommand = createDefaultPageCommand(unitReaderOf(initialDocument),
      { kind: PAGE_LOCATION.SCENARIO },
      'Diapo Titre sur image',
      PAGE_TYPE.DIAPO,
    )
    let documentModel = applyDocumentCommand(initialDocument, diapoCommand)
    documentModel = applyDocumentCommand(documentModel, { type: 'bdc.carousel.delete', bdcId: diapoCommand.bdcId })
    documentModel = applyDocumentCommand(documentModel, createStandaloneCardBdcCommand(
      'bdc-diapo-image-title',
      diapoCommand.pageId,
      DEFAULT_PRESET_ID.IMAGE_TITLE,
    ))
    const card = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-diapo-image-title')?.card
    if (card === undefined || card === null) throw new Error('The image-title Diapo Card has no content.')
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.update',
      bdcId: 'bdc-diapo-image-title',
      card: { ...card, title: 'Titre Diapo centré' },
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'appearance.background.set',
      target: { kind: 'bdc', bdcId: 'bdc-diapo-image-title' },
      value: { kind: 'gradient', id: 'background-surface' },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: diapoCommand.pageId })

    await composition.initialize()

    const imageTitleCard = stage.querySelector<HTMLElement>('.elce-card--image-title')
    const title = imageTitleCard?.querySelector<HTMLElement>('.elce-card__title')
    expect(imageTitleCard).not.toBeNull()
    expect(title?.textContent).toBe('Titre Diapo centré')
    expect(getComputedStyle(title!).fontWeight).toMatch(/^(700|bold)$/)
    expect(stage.querySelector('.elce-diapo-host')).not.toBeNull()
  })

  it('emits a standalone Diapo Card completion and unlocks the next page from the selected preview start', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const initialDocument = learningDocumentService.createInitialDocument()
    const diapoCommand = createDefaultPageCommand(unitReaderOf(initialDocument),
      { kind: PAGE_LOCATION.SCENARIO },
      'Diapo Carte',
      PAGE_TYPE.DIAPO,
    )
    let documentModel = applyDocumentCommand(initialDocument, diapoCommand)
    documentModel = applyDocumentCommand(documentModel, { type: 'bdc.carousel.delete', bdcId: diapoCommand.bdcId })
    documentModel = applyDocumentCommand(documentModel, createStandaloneCardBdcCommand(
      'bdc-diapo-standalone-card',
      diapoCommand.pageId,
      DEFAULT_PRESET_ID.TEXT_SHORT,
    ))
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-after-diapo-card',
      bdcId: 'bdc-after-diapo-card',
      name: 'Après Diapo Carte',
      placement: { kind: PAGE_LOCATION.SCENARIO },
    }))
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: diapoCommand.pageId })
    const publicEvents: { name: string; sourceSceneKey?: string; data?: unknown }[] = []
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const runtime = (composition as unknown as {
      readonly runtime: { readonly api: {
        readonly events: { onEvent(listener: (event: { name: string; sourceSceneKey?: string; data?: unknown }) => void): () => void }
        getInstance(sceneKey: string): {
          readonly events: { onEvent(listener: (event: { name: string }) => void): () => void }
          readonly diagnostic: { onTrace(listener: (event: { name: string }) => void): () => void }
          readonly telco: { getState(): { status: string; sequenceEnded: boolean; timelineMs: number } }
        } | undefined
        initialize(): Promise<void>
      } }
    }).runtime.api
    const instanceEvents: string[] = []
    const traceEvents: string[] = []
    runtime.events.onEvent((event) => publicEvents.push(event))
    await runtime.initialize()
    const pageInstance = runtime.getInstance(`scene-${diapoCommand.pageId}`)!
    pageInstance.events.onEvent((event) => instanceEvents.push(event.name))
    pageInstance.diagnostic.onTrace((event) => traceEvents.push(event.name))

    await composition.initialize()
    const marker = stage.querySelector(`#${diapoCommand.pageId}-diapo-bottom-marker`)
    const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))
    expect(marker).not.toBeNull()
    expect(observer).toBeDefined()
    observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)

    const pageState = runtime.getInstance(`scene-${diapoCommand.pageId}`)?.telco.getState()
    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    expect(pageState?.status).toBe('playing')
    expect(pageState?.sequenceEnded).toBe(false)
    expect(traceEvents).toContain(ELCE_EVENTS.PAGE_FINISHED)
    expect(instanceEvents).toContain(ELCE_EVENTS.PAGE_FINISHED)
    expect(stage.querySelector('.elce-card--text-short')).not.toBeNull()
    expect((stage.querySelector('.elce-diapo-host') as HTMLElement | null)?.getAttribute('style')).toBeNull()
    expect(stage.querySelector('.elce-flux-scrollport')).toBeNull()
    expect(publicEvents).toContainEqual(expect.objectContaining({
      name: ELCE_EVENTS.PAGE_FINISHED,
      sourceSceneKey: `scene-${diapoCommand.pageId}`,
      data: { pageId: diapoCommand.pageId },
    }))
    expect(nextButton?.disabled).toBe(false)
    expect(stage.querySelector('.elce-player-menu__page-button[data-page-id="page-after-diapo-card"]')?.getAttribute('data-locked'))
      .toBe('false')
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Après Diapo Carte')
  })

  it('emits the shared Page-bottom event and unlocks the next page from the selected preview start', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const initialDocument = learningDocumentService.createInitialDocument()
    const diapoCommand = createDefaultPageCommand(unitReaderOf(initialDocument),
      { kind: PAGE_LOCATION.SCENARIO },
      'Diapo Carousel',
      PAGE_TYPE.DIAPO,
    )
    let documentModel = applyDocumentCommand(initialDocument, diapoCommand)
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-diapo-carousel-card-2',
      diapoCommand.bdcId,
      1,
      DEFAULT_PRESET_ID.TEXT_SHORT,
    ))
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-after-diapo-carousel',
      bdcId: 'bdc-after-diapo-carousel',
      name: 'Après Diapo Carousel',
      placement: { kind: PAGE_LOCATION.SCENARIO },
    }))
    const carousel = documentModel.bdcs.find((bdc) => bdc.id === diapoCommand.bdcId)!.carousel!
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.carousel.update',
      bdcId: diapoCommand.bdcId,
      carousel: {
        ...carousel,
        playbackMode: CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
        defaultViewDurationMs: 5_000,
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: diapoCommand.pageId })
    const publicEvents: { name: string; sourceSceneKey?: string; data?: unknown }[] = []
    const runtime = (composition as unknown as {
      readonly runtime: { readonly api: {
        readonly events: { onEvent(listener: (event: { name: string; sourceSceneKey?: string; data?: unknown }) => void): void }
      } }
    }).runtime.api
    runtime.events.onEvent((event) => publicEvents.push(event))

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    const finalView = stage.querySelectorAll<HTMLElement>('.elce-carousel-view')[1]
    const finalDot = stage.querySelectorAll<HTMLButtonElement>('.elce-carousel-dot')[1]
    const marker = finalView?.querySelector('.elce-carousel-completion-marker')
    const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))
    expect(nextButton?.disabled).toBe(true)
    expect(finalView?.classList.contains('elce-carousel-view--hidden')).toBe(true)
    expect(marker).not.toBeNull()
    expect(observer).toBeDefined()

    finalDot?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 40))
    expect(finalView?.classList.contains('elce-carousel-view--visible')).toBe(true)
    observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)

    expect(publicEvents).toContainEqual(expect.objectContaining({
      name: ELCE_EVENTS.PAGE_FINISHED,
      sourceSceneKey: `scene-${diapoCommand.pageId}`,
      data: { pageId: diapoCommand.pageId },
    }))
    expect(publicEvents.some((event) => event.name === ELCE_EVENTS.SCENE_END)).toBe(false)
    expect(nextButton?.disabled).toBe(false)
    expect(stage.querySelector('.elce-player-menu__page-button[data-page-id="page-after-diapo-carousel"]')?.getAttribute('data-locked'))
      .toBe('false')
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Après Diapo Carousel')
  })

  it('publishes Diapo Quiz completion after validation and unlocks the next page from the selected preview start', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const initialDocument = learningDocumentService.createInitialDocument()
    const diapoCommand = createDefaultPageCommand(unitReaderOf(initialDocument),
      { kind: PAGE_LOCATION.SCENARIO },
      'Diapo Quiz',
      PAGE_TYPE.DIAPO,
    )
    let documentModel = applyDocumentCommand(initialDocument, diapoCommand)
    documentModel = applyDocumentCommand(documentModel, { type: 'bdc.carousel.delete', bdcId: diapoCommand.bdcId })
    documentModel = applyDocumentCommand(documentModel, createQuestionBdcCommand(
      'bdc-diapo-question',
      diapoCommand.pageId,
      0,
    ))
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-after-diapo-question',
      bdcId: 'bdc-after-diapo-question',
      name: 'Après Diapo Quiz',
      placement: { kind: PAGE_LOCATION.SCENARIO },
    }))
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: diapoCommand.pageId })
    const publicEvents: { name: string; sourceSceneKey?: string; data?: unknown }[] = []
    const runtime = (composition as unknown as {
      readonly runtime: { readonly api: {
        readonly events: { onEvent(listener: (event: { name: string; sourceSceneKey?: string; data?: unknown }) => void): () => void }
      } }
    }).runtime.api
    runtime.events.onEvent((event) => publicEvents.push(event))

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const answers = Array.from(stage.querySelectorAll<HTMLInputElement>('.elce-card--question input'))
    const validateButton = stage.querySelector<HTMLButtonElement>('.elce-question-validate')
    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    expect(answers).toHaveLength(2)
    expect(nextButton?.disabled).toBe(true)

    answers[0]?.click()
    await flushCompositionFrames(pendingFrames)
    expect(validateButton?.disabled).toBe(false)
    expect(nextButton?.disabled).toBe(true)

    validateButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-question-feedback')?.textContent).toMatch(/Bonne réponse|Réponse incorrecte/)
    expect(nextButton?.disabled).toBe(false)
    expect(stage.querySelector('.elce-player-menu__page-button[data-page-id="page-after-diapo-question"]')?.getAttribute('data-locked'))
      .toBe('false')
    expect(stage.querySelector('.elce-card--question')).not.toBeNull()
    expect(publicEvents).toContainEqual(expect.objectContaining({
      name: ELCE_EVENTS.PAGE_FINISHED,
      sourceSceneKey: `scene-${diapoCommand.pageId}`,
      data: { pageId: diapoCommand.pageId },
    }))
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Après Diapo Quiz')
  })

  it('mounts Card BDC media through its selected layout in the real player composition', async () => {
    const withMedia = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-carousel-card',  name: 'card.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    const withCarousel = applyDocumentCommand(withMedia, createCarouselBdcCommand('bdc-carousel-card-media', 'page-a', 1))
    const cardBdcId = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-card-media')!.carousel!.cards[0]!.bdcId
    const withImageLayout = applyDocumentCommand(withCarousel, {
      type: 'bdc.card.layout.set',
      bdcId: cardBdcId,
      layoutId: DEFAULT_PRESET_ID.TEXT_IMAGE,
    })
    const documentModel = applyDocumentCommand(withImageLayout, {
      type: 'bdc.card.media.set',
      bdcId: cardBdcId,
      mediaId: 'media-carousel-card',
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const source = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22%3E%3C/svg%3E'
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: { 'media-carousel-card': source },
    })

    await composition.initialize()

    const image = stage.querySelector<HTMLImageElement>('.elce-carousel-view--visible .elce-carousel-media img')
    expect(image?.getAttribute('src')).toBe(source)
    expect(stage.querySelector('.elce-carousel-view--visible')?.contains(image)).toBe(true)
  })

  it('mounts Carousel Card images in the real Diapo player composition', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initialDocument, {
      type: 'media.add',
      media: { id: 'media-diapo-carousel-card', name: 'diapo-card.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    const diapoCommand = createDefaultPageCommand(unitReaderOf(withMedia),
      { kind: PAGE_LOCATION.SCENARIO },
      'Diapo Carousel image',
      PAGE_TYPE.DIAPO,
    )
    let documentModel = applyDocumentCommand(withMedia, diapoCommand)
    const carousel = documentModel.bdcs.find((bdc) => bdc.id === diapoCommand.bdcId)!
    const cardBdcId = carousel.carousel!.cards[0]!.bdcId
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.layout.set',
      bdcId: cardBdcId,
      layoutId: DEFAULT_PRESET_ID.PHOTO,
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set',
      bdcId: cardBdcId,
      mediaId: 'media-diapo-carousel-card',
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    const source = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22%3E%3C/svg%3E'
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: diapoCommand.pageId,
      mediaSources: { 'media-diapo-carousel-card': source },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const image = stage.querySelector<HTMLImageElement>('.elce-diapo-carousel-root .elce-carousel-view--visible img')
    expect(image?.getAttribute('src')).toBe(source)
    const photoView = image?.closest('.elce-carousel-view')
    const carouselRoot = stage.querySelector('.elce-diapo-carousel-root')
    const contentSlot = stage.querySelector('.elce-player-layout__content-slot')
    const pageRoot = stage.querySelector('.elce-diapo-content')
    const imagePath: Element[] = []
    for (let element: Element | null = image ?? null; element !== null; element = element.parentElement) {
      imagePath.push(element)
      if (element === contentSlot) break
    }

    expect(contentSlot?.tagName).toBe('SECTION')
    expect(contentSlot?.classList.contains('elce-player-layout__content')).toBe(true)
    expect(stage.querySelector('.elce-diapo-host')).toBeNull()
    expect(pageRoot?.parentElement).toBe(contentSlot)
    expect(photoView?.parentElement).toBe(carouselRoot)
    expect(carouselRoot?.parentElement).toBe(pageRoot)
    expect(imagePath.at(-1)).toBe(contentSlot)
    expect(imagePath.length).toBeLessThanOrEqual(7)

    const imageRoot = photoView?.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    expect(imageRoot).not.toBeNull()
    dispatchPointerEvent(imageRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    expect(imageRoot?.parentElement).toBe(viewportHost)

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(document.activeElement).toBe(imageRoot)
  })

  it('keeps a Diapo Carousel composition unchanged after navigating away and back', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    const initialDocument = learningDocumentService.createInitialDocument()
    const chapterId = initialDocument.chapters[0]!.id
    let documentModel = applyDocumentCommand(initialDocument, {
      type: 'media.add',
      media: { id: 'media-diapo-replay', name: 'diapo-replay.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    const diapoCommand = createDefaultPageCommand(unitReaderOf(documentModel),
      { kind: PAGE_LOCATION.CHAPTER, chapterId },
      'Diapo Carousel',
      PAGE_TYPE.DIAPO,
    )
    documentModel = applyDocumentCommand(documentModel, diapoCommand)
    const carousel = documentModel.bdcs.find((bdc) => bdc.id === diapoCommand.bdcId)!
    const photoCardId = carousel.carousel!.cards[0]!.bdcId
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.layout.set',
      bdcId: photoCardId,
      layoutId: DEFAULT_PRESET_ID.PHOTO,
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set',
      bdcId: photoCardId,
      mediaId: 'media-diapo-replay',
    })
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-diapo-replay-card-2',
      carousel.id,
      1,
      DEFAULT_PRESET_ID.TEXT_SHORT,
    ))
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-after-diapo-replay',
      bdcId: 'bdc-after-diapo-replay',
      name: 'Page C',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId },
    }))

    const stage = document.createElement('div')
    document.body.append(stage)
    const source = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22%3E%3C/svg%3E'
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: 'page-a',
      mediaSources: { 'media-diapo-replay': source },
    })

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    const pageBButton = Array.from(stage.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
      .find((button) => button.textContent === 'Diapo Carousel')
    const pageCButton = stage.querySelector<HTMLButtonElement>('.elce-player-menu__page-button[data-page-id="page-after-diapo-replay"]')
    const pageAMarker = stage.querySelector('#page-a-bottom-marker')
    const pageAObserver = ControlledIntersectionObserver.instances.find((observer) => observer.targets.has(pageAMarker as Element))
    expect(pageBButton?.getAttribute('data-locked')).toBe('true')
    expect(pageCButton?.getAttribute('data-locked')).toBe('true')
    pageAObserver?.deliver({ target: pageAMarker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)
    expect(nextButton?.disabled).toBe(false)
    expect(pageBButton?.getAttribute('data-locked')).toBe('false')

    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Diapo Carousel')
    expect(nextButton?.disabled).toBe(true)
    expect(pageCButton?.getAttribute('data-locked')).toBe('true')
    const carouselRoot = stage.querySelector('.elce-diapo-carousel-root')
    const finalView = stage.querySelectorAll<HTMLElement>('.elce-carousel-view')[1]
    const finalDot = stage.querySelectorAll<HTMLButtonElement>('.elce-carousel-dot')[1]
    const completionMarker = finalView?.querySelector('.elce-carousel-completion-marker')
    const completionObserver = ControlledIntersectionObserver.instances.find((observer) => observer.targets.has(completionMarker as Element))
    expect(carouselRoot).not.toBeNull()
    expect(completionObserver).toBeDefined()
    expect(nextButton?.disabled).toBe(true)
    expect(pageCButton?.getAttribute('data-locked')).toBe('true')

    finalDot?.click()
    await flushCompositionFrames(pendingFrames)
    completionObserver?.deliver({ target: completionMarker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)
    expect(pageCButton?.getAttribute('data-locked')).toBe('false')
    expect(nextButton?.disabled).toBe(false)
    const diapoStructureBeforeLeaving = Array.from(carouselRoot?.querySelectorAll('*') ?? [])
      .map((element) => [element.tagName, element.id, element.textContent])
    const mediaSourcesBeforeLeaving = Array.from(carouselRoot?.querySelectorAll('img') ?? [])
      .map((image) => image.getAttribute('src'))
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page C')

    const previousButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button:not(.elce-player-navigation__button--next)')
    expect(previousButton?.disabled).toBe(false)
    previousButton?.click()
    await flushCompositionFrames(pendingFrames)
    const returnedCarousel = stage.querySelector('.elce-diapo-carousel-root')
    const returnedImage = returnedCarousel?.querySelector('img')
    const contentSlot = stage.querySelector('.elce-player-layout__content-slot')
    let imagePathLength = 0
    for (let element: Element | null = returnedImage ?? null; element !== null; element = element.parentElement) {
      imagePathLength += 1
      if (element === contentSlot) break
    }

    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Diapo Carousel')
    expect(Array.from(returnedCarousel?.querySelectorAll('*') ?? [])
      .map((element) => [element.tagName, element.id, element.textContent]))
      .toEqual(diapoStructureBeforeLeaving)
    expect(Array.from(returnedCarousel?.querySelectorAll('img') ?? [])
      .map((image) => image.getAttribute('src')))
      .toEqual(mediaSourcesBeforeLeaving)
    expect(returnedCarousel?.querySelector('.elce-carousel-view--visible')?.id)
      .toBe(`${diapoCommand.pageId}-${carousel.id}-card-${photoCardId}`)
    expect(returnedImage?.getAttribute('src')).toBe(source)
    expect(imagePathLength).toBeLessThanOrEqual(6)
  })

  it('advances an automatic Carousel through its compiled Capsule Automation times', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    let withCarousel = applyDocumentCommand(initialDocument, createCarouselBdcCommand('bdc-carousel-auto', 'page-a', 1))
    withCarousel = applyDocumentCommand(withCarousel, createCardBdcCommand('bdc-carousel-auto-card-2', 'bdc-carousel-auto', 1, DEFAULT_PRESET_ID.TEXT_SHORT))
    const carousel = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-auto')!.carousel!
    const documentModel = applyDocumentCommand(withCarousel, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-carousel-auto',
      carousel: {
        ...carousel,
        playbackMode: CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
        defaultViewDurationMs: 300,
        repeatCount: 0,
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
    })

    await composition.initialize()
    await new Promise<void>((resolve) => setTimeout(resolve, 450))

    const views = stage.querySelectorAll<HTMLElement>('.elce-carousel-view')
    const dots = stage.querySelectorAll<HTMLButtonElement>('.elce-carousel-dot')
    expect(views[0]?.classList.contains('elce-carousel-view--hidden')).toBe(true)
    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(dots[0]?.getAttribute('aria-current')).toBe('false')
    expect(dots[1]?.getAttribute('aria-current')).toBe('true')
  })

  it('repeats an automatic Carousel by the configured number of additional passes', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    let withCarousel = applyDocumentCommand(initialDocument, createCarouselBdcCommand('bdc-carousel-repeat', 'page-a', 1))
    withCarousel = applyDocumentCommand(withCarousel, createCardBdcCommand('bdc-carousel-repeat-card-2', 'bdc-carousel-repeat', 1, DEFAULT_PRESET_ID.TEXT_SHORT))
    const carousel = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-repeat')!.carousel!
    const documentModel = applyDocumentCommand(withCarousel, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-carousel-repeat',
      carousel: {
        ...carousel,
        playbackMode: CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
        defaultViewDurationMs: 60,
        repeatCount: 1,
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel })

    await composition.initialize()
    const views = stage.querySelectorAll<HTMLElement>('.elce-carousel-view')
    const dots = stage.querySelectorAll<HTMLButtonElement>('.elce-carousel-dot')

    await new Promise<void>((resolve) => setTimeout(resolve, 85))
    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    await new Promise<void>((resolve) => setTimeout(resolve, 50))
    expect(views[0]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    await new Promise<void>((resolve) => setTimeout(resolve, 65))
    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    await new Promise<void>((resolve) => setTimeout(resolve, 50))
    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(dots[1]?.getAttribute('aria-current')).toBe('true')
  })

  it('switches an automatic Carousel to manual when a point is selected', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    let withCarousel = applyDocumentCommand(initialDocument, createCarouselBdcCommand('bdc-carousel-auto-points', 'page-a', 1))
    withCarousel = applyDocumentCommand(withCarousel, createCardBdcCommand('bdc-carousel-auto-points-card-2', 'bdc-carousel-auto-points', 1, DEFAULT_PRESET_ID.TEXT_SHORT))
    const carousel = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-auto-points')!.carousel!
    const documentModel = applyDocumentCommand(withCarousel, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-carousel-auto-points',
      carousel: {
        ...carousel,
        playbackMode: CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
        defaultViewDurationMs: 300,
        repeatCount: 1,
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel })

    await composition.initialize()

    const views = stage.querySelectorAll<HTMLElement>('.elce-carousel-view')
    const dots = stage.querySelectorAll<HTMLButtonElement>('.elce-carousel-dot')
    expect(dots[1]?.disabled).toBe(false)

    await new Promise<void>((resolve) => setTimeout(resolve, 350))
    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    dots[1]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 40))
    await new Promise<void>((resolve) => setTimeout(resolve, 300))

    expect(views[0]?.classList.contains('elce-carousel-view--hidden')).toBe(true)
    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(Array.from(views).filter((view) => view.classList.contains('elce-carousel-view--visible'))).toHaveLength(1)
    expect(dots[0]?.getAttribute('aria-current')).toBe('false')
    expect(dots[1]?.getAttribute('aria-current')).toBe('true')
    expect(dots[1]?.getAttribute('aria-label')).toBe('Aller à la vue 2')

    dots[0]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 40))
    await new Promise<void>((resolve) => setTimeout(resolve, 300))

    expect(views[0]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(views[1]?.classList.contains('elce-carousel-view--hidden')).toBe(true)
    expect(Array.from(views).filter((view) => view.classList.contains('elce-carousel-view--visible'))).toHaveLength(1)
    expect(dots[0]?.getAttribute('aria-current')).toBe('true')
    expect(dots[1]?.getAttribute('aria-current')).toBe('false')
    expect(documentModel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-auto-points')?.carousel?.playbackMode)
      .toBe(CAROUSEL_PLAYBACK_MODE.AUTOMATIC)
  })

  it('starts an automatic Carousel video and waits for its native ended event', async () => {
    const withVideo = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-auto-carousel-video', name: 'clip.mp4', mimeType: 'video/mp4', size: 10, caption: '' },
    })
    let documentModel = applyDocumentCommand(withVideo, createCarouselBdcCommand('bdc-auto-carousel-video', 'page-a', 1))
    const carousel = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-auto-carousel-video')!
    const videoCardId = carousel.carousel!.cards[0]!.bdcId
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.layout.set',
      bdcId: videoCardId,
      layoutId: DEFAULT_PRESET_ID.PHOTO,
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set',
      bdcId: videoCardId,
      mediaId: 'media-auto-carousel-video',
    })
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-auto-carousel-video-card-2',
      'bdc-auto-carousel-video',
      1,
      DEFAULT_PRESET_ID.PHOTO,
    ))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set',
      bdcId: 'bdc-auto-carousel-video-card-2',
      mediaId: 'media-auto-carousel-video',
    })
    const carouselContent = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-auto-carousel-video')!.carousel!
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-auto-carousel-video',
      carousel: {
        ...carouselContent,
        playbackMode: CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
        defaultViewDurationMs: 80,
        repeatCount: 0,
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: { 'media-auto-carousel-video': 'data:video/mp4;base64,AA==' },
    })
    const playMedia = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())

    await composition.initialize()

    const views = stage.querySelectorAll<HTMLElement>('.elce-carousel-view')
    const videos = stage.querySelectorAll<HTMLVideoElement>('.elce-carousel-media video')
    const video = videos[0]
    expect(videos).toHaveLength(2)
    expect(video).not.toBeNull()
    await new Promise<void>((resolve) => setTimeout(resolve, 120))
    expect(views[0]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(views[1]?.classList.contains('elce-carousel-view--hidden')).toBe(true)

    video?.dispatchEvent(new Event('error'))
    await new Promise<void>((resolve) => setTimeout(resolve, 50))
    expect(views[0]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(views[1]?.classList.contains('elce-carousel-view--hidden')).toBe(true)

    video?.dispatchEvent(new Event('ended'))
    await new Promise<void>((resolve) => setTimeout(resolve, 50))
    expect(views[0]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(views[1]?.classList.contains('elce-carousel-view--hidden')).toBe(true)

    await new Promise<void>((resolve) => setTimeout(resolve, 1000))
    expect(views[0]?.classList.contains('elce-carousel-view--hidden')).toBe(true)
    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    const playCountAtLastView = playMedia.mock.calls.length
    videos[1]?.dispatchEvent(new Event('ended'))
    await new Promise<void>((resolve) => setTimeout(resolve, 50))

    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(views[0]?.classList.contains('elce-carousel-view--hidden')).toBe(true)
    expect(playMedia).toHaveBeenCalledTimes(playCountAtLastView)
  })

  it('stops automatic progression after selecting a Diapo Carousel point', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    const diapoCommand = createDefaultPageCommand(unitReaderOf(initialDocument),
      { kind: PAGE_LOCATION.SCENARIO },
      'Diapo Carousel automatique',
      PAGE_TYPE.DIAPO,
    )
    let documentModel = applyDocumentCommand(initialDocument, diapoCommand)
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-diapo-carousel-auto-card-2',
      diapoCommand.bdcId,
      1,
      DEFAULT_PRESET_ID.TEXT_SHORT,
    ))
    const carousel = documentModel.bdcs.find((bdc) => bdc.id === diapoCommand.bdcId)!.carousel!
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.carousel.update',
      bdcId: diapoCommand.bdcId,
      carousel: {
        ...carousel,
        playbackMode: CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
        defaultViewDurationMs: 300,
        repeatCount: 1,
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: diapoCommand.pageId,
    })

    await composition.initialize()

    const views = stage.querySelectorAll<HTMLElement>('.elce-carousel-view')
    const dots = stage.querySelectorAll<HTMLButtonElement>('.elce-carousel-dot')
    await new Promise<void>((resolve) => setTimeout(resolve, 350))
    expect(views[1]?.classList.contains('elce-carousel-view--visible')).toBe(true)

    dots[1]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 40))
    await new Promise<void>((resolve) => setTimeout(resolve, 300))

    expect(Array.from(views).filter((view) => view.classList.contains('elce-carousel-view--visible')))
      .toEqual([views[1]])
    expect(dots[0]?.getAttribute('aria-current')).toBe('false')
    expect(dots[1]?.getAttribute('aria-current')).toBe('true')

    dots[0]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 40))

    expect(Array.from(views).filter((view) => view.classList.contains('elce-carousel-view--visible')))
      .toEqual([views[0]])
    expect(dots[0]?.getAttribute('aria-current')).toBe('true')
    expect(dots[1]?.getAttribute('aria-current')).toBe('false')
  })

  it('renders each chapter label once through its CodPlay perso', async () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: learningDocumentService.createInitialDocument() })

    await composition.initialize()

    expect(stage.querySelectorAll('.elce-player-menu__group-title')).toHaveLength(1)
    expect(stage.querySelector('.elce-player-menu__group-title')?.textContent?.trim()).toBe('Chapitre 1')
  })

  it('routes the initial visible bottom marker through CodPlay for a short Flux page', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const stage = document.createElement('div')
    document.body.append(stage)
    const documentModel = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createPageCommand({
        pageId: 'page-b',
        bdcId: 'bdc-section-2',
        placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' },
      }),
    )
    composition = new LearningPlayer({ stage, document: documentModel })

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const marker = stage.querySelector('#page-a-bottom-marker')
    const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))
    expect(observer).toBeDefined()
    observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)

    expect(stage.querySelector('.elce-player-navigation__button--next')?.hasAttribute('disabled')).toBe(false)
  })

  it('enables the next page when CodPlay observes the bottom marker after a long scroll', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const stage = document.createElement('div')
    document.body.append(stage)
    const documentModel = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createPageCommand({
        pageId: 'page-b',
        bdcId: 'bdc-section-2',
        placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' },
      }),
    )
    composition = new LearningPlayer({ stage, document: documentModel })

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const marker = stage.querySelector('#page-a-bottom-marker')
    const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))
    expect(marker).not.toBeNull()
    expect(observer).toBeDefined()
    observer?.deliver({ target: marker as Element, intersectionRatio: 0, isIntersecting: false })
    observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)

    expect(stage.querySelector('.elce-player-navigation__button--next')?.hasAttribute('disabled')).toBe(false)
  })

  it('starts the selected page in the Sighty content slot', async () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    const documentModel = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createPageCommand({
        pageId: 'page-b',
        bdcId: 'bdc-section-2',
        placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' },
      }),
    )
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: 'page-b' })

    await composition.initialize()

    expect(stage.querySelector('#page-b-scrollport')).not.toBeNull()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page B')
    expect(stage.querySelector('#page-a-scrollport')).toBeNull()
  })

  it('routes a page-button click in the table of contents through Sighty', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    const documentModel = applyDocumentCommand(initialDocument, createPageCommand({
      pageId: 'page-b',
      bdcId: 'bdc-section-2',
      name: 'Page B',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' },
    }))
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: 'page-b' })

    await composition.initialize()

    const pageAButton = stage.querySelector<HTMLButtonElement>('.elce-player-menu__page-button[data-page-id="page-a"]')
    expect(stage.querySelector('#page-b-scrollport')).not.toBeNull()
    expect(pageAButton).not.toBeNull()
    pageAButton?.click()
    await waitForPlayerActions()

    expect(stage.querySelector('#page-a-scrollport')).not.toBeNull()
    expect(stage.querySelector('#page-b-scrollport')).toBeNull()
  })

  it('continues from a directly previewed Evaluation question to the next question after its Sighty gates', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    const { documentModel, pageFId, precedingQuestionPageId } = createEvaluationQuestionPages('Page D')
    if (precedingQuestionPageId === undefined) throw new Error('The fixture has no preceding Evaluation question.')

    const stage = document.createElement('div')
    const testStates: ProjectTestState[] = []
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: precedingQuestionPageId,
      onTestStateChange: (state) => testStates.push(state),
    })

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    const pageFButton = Array.from(stage.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
      .find((button) => button.textContent === 'Page F')
    const pageGButton = Array.from(stage.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
      .find((button) => button.textContent === 'Page G')
    const answer = stage.querySelector<HTMLInputElement>('.elce-card--question input[type="radio"]')
    const validateButton = stage.querySelector<HTMLButtonElement>('.elce-question-validate')
    const pageDMarker = stage.querySelector(`#${precedingQuestionPageId}-bottom-marker`)
    const pageDObserver = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(pageDMarker as Element))

    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page D')
    expect(nextButton?.disabled).toBe(true)
    expect(pageFButton?.getAttribute('data-locked')).toBe('true')
    expect(pageGButton?.getAttribute('data-locked')).toBe('true')
    expect(answer).not.toBeNull()
    expect(validateButton).not.toBeNull()
    expect(pageDObserver).toBeDefined()

    answer?.click()
    await flushCompositionFrames(pendingFrames)
    validateButton?.click()
    await flushCompositionFrames(pendingFrames)
    const answeredPage = documentModel.pages.find((page) => page.id === precedingQuestionPageId)
    const answeredQuestion = documentModel.bdcs.find((bdc) => answeredPage?.bdcIds.includes(bdc.id) && bdc.question !== null)?.question
    const evaluationChapterId = answeredPage?.chapterId
    const answeredState = evaluationChapterId === null || evaluationChapterId === undefined
      ? undefined
      : testStates.at(-1)?.evaluationStates[evaluationChapterId]?.context.answers[precedingQuestionPageId]
    expect(answeredState).toMatchObject({
      description: [answeredQuestion?.title, answeredQuestion?.prompt]
        .map((text) => text === undefined ? '' : plainTextFromValue(text))
        .filter((text) => text.trim().length > 0)
        .join(' '),
    })
    expect(answeredState?.latencyMs).toEqual(expect.any(Number))
    expect(answeredState?.latencyMs).toBeGreaterThan(0)
    expect(answeredState?.timestampMs).toEqual(expect.any(Number))
    pageDObserver?.deliver({ target: pageDMarker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)

    expect(nextButton?.disabled).toBe(false)
    expect(pageFButton?.getAttribute('data-locked')).toBe('false')
    expect(pageGButton?.getAttribute('data-locked')).toBe('true')
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page F')
    expect(nextButton?.disabled).toBe(true)
    expect(pageGButton?.getAttribute('data-locked')).toBe('true')
    expect(stage.querySelector(`#${pageFId}-scrollport`)).not.toBeNull()
  })

  it('keeps Next disabled on a directly previewed Evaluation question while its next page is inaccessible', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const { documentModel, pageFId } = createEvaluationQuestionPages()
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: pageFId })

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    const pageGButton = Array.from(stage.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
      .find((button) => button.textContent === 'Page G')
    const answer = stage.querySelector<HTMLInputElement>('.elce-card--question input[type="radio"]')
    const validateButton = stage.querySelector<HTMLButtonElement>('.elce-question-validate')
    const marker = stage.querySelector(`#${pageFId}-bottom-marker`)
    const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))

    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page F')
    expect(pageGButton?.getAttribute('data-locked')).toBe('true')
    expect(nextButton?.disabled).toBe(true)
    expect(answer).not.toBeNull()
    expect(validateButton).not.toBeNull()
    expect(observer).toBeDefined()

    answer?.click()
    await flushCompositionFrames(pendingFrames)
    validateButton?.click()
    await flushCompositionFrames(pendingFrames)
    observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)

    expect(pageGButton?.getAttribute('data-locked')).toBe('true')
    expect(nextButton?.disabled).toBe(true)
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page F')
  })

  it('keeps the computed Result when resuming as a visitor from author preview', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const { documentModel, pageFId, pageGId } = createEvaluationQuestionPages()
    const stage = document.createElement('div')
    const testStates: ProjectTestState[] = []
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: pageFId,
      previewAccessMode: 'author',
      onTestStateChange: (state) => testStates.push(state),
    })
    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const answers = stage.querySelectorAll<HTMLInputElement>('.elce-card--question input[type="radio"]')
    answers[1]!.click()
    await flushCompositionFrames(pendingFrames)
    const validate = stage.querySelector<HTMLButtonElement>('.elce-question-validate')!
    expect(validate.disabled).toBe(false)
    validate.click()
    await flushCompositionFrames(pendingFrames)
    const marker = stage.querySelector(`#${pageFId}-bottom-marker`)
    const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))
    expect(observer).toBeDefined()
    observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)

    const next = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')!
    expect(next.disabled).toBe(false)
    next.click()
    await flushCompositionFrames(pendingFrames)
    expect(composition.getCurrentPageId()).toBe(pageGId)
    expect(stage.querySelector('.elce-evaluation-result--failure')?.textContent).toContain('Évaluation à reprendre.')
    const testState = testStates.at(-1)!
    expect(testState.finishedPageIds).toContain(pageFId)
    expect(testState.finishedPageIds).not.toContain('page-a')

    composition.destroy()
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: pageGId,
      previewAccessMode: 'visitor',
      visitorResumePageId: pageGId,
      testState,
    })
    await composition.initialize()
    await flushCompositionFrames(pendingFrames)
    expect(composition.getCurrentPageId()).toBe(pageGId)
    expect(stage.querySelector('.elce-evaluation-result--failure')?.textContent).toContain('Évaluation à reprendre.')
    expect(await composition.showPage('page-a')).toBe(true)
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')?.disabled).toBe(false)
    expect(await composition.showPage(pageGId)).toBe(true)

    composition.destroy()
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: pageGId, previewAccessMode: 'visitor', testState })
    await composition.initialize()
    await flushCompositionFrames(pendingFrames)
    expect(composition.getCurrentPageId()).toBe('page-a')
    expect(stage.querySelector(`[data-page-id="${pageGId}"]`)?.getAttribute('data-locked')).toBe('true')
    expect(await composition.showPage(pageGId)).toBe(false)
  })

  it('resumes on an unanswered Question with access to previous pages and keeps the Result locked', async () => {
    const { documentModel, pageFId, pageGId, precedingQuestionPageId } = createEvaluationQuestionPages('Page D')
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: pageFId,
      previewAccessMode: 'visitor',
      visitorResumePageId: pageFId,
    })
    await composition.initialize()
    await waitForPlayerActions()

    expect(composition.getCurrentPageId()).toBe(pageFId)
    expect(stage.querySelector(`[data-page-id="${precedingQuestionPageId}"]`)?.getAttribute('data-locked')).toBe('false')
    expect(stage.querySelector(`[data-page-id="${pageGId}"]`)?.getAttribute('data-locked')).toBe('true')
    expect(stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')?.disabled).toBe(true)
    expect(await composition.showPage(precedingQuestionPageId!)).toBe(true)
  })

  it('keeps an Evaluation Result inaccessible in free page continuation mode', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const fixture = createEvaluationQuestionPages()
    const documentModel = applyDocumentCommand(fixture.documentModel, {
      type: 'summary.settings.update',
      summary: { ...fixture.documentModel.data.summary, pageContinuationMode: 'free' },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: fixture.pageFId })

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    const pageGButton = Array.from(stage.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
      .find((button) => button.textContent === 'Page G')

    expect(nextButton?.disabled).toBe(true)
    expect(pageGButton?.getAttribute('data-locked')).toBe('true')
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    pageGButton?.click()
    await flushCompositionFrames(pendingFrames)

    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page F')
    expect(stage.querySelector('.elce-evaluation-result--success, .elce-evaluation-result--failure')).toBeNull()
    expect(pageGButton?.getAttribute('data-locked')).toBe('true')
  })

  it('navigates from a completed Evaluation question to its accessible next page', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const { documentModel, pageFId } = createEvaluationQuestionPages()
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel })

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    const pageFButton = Array.from(stage.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
      .find((button) => button.textContent === 'Page F')
    const pageAMarker = stage.querySelector('#page-a-bottom-marker')
    const pageAObserver = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(pageAMarker as Element))
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A')
    expect(pageFButton?.getAttribute('data-locked')).toBe('true')
    expect(nextButton?.disabled).toBe(true)

    pageAObserver?.deliver({ target: pageAMarker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)
    expect(pageFButton?.getAttribute('data-locked')).toBe('false')
    expect(nextButton?.disabled).toBe(false)
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page F')

    const answer = stage.querySelector<HTMLInputElement>('.elce-card--question input[type="radio"]')
    const validateButton = stage.querySelector<HTMLButtonElement>('.elce-question-validate')
    const pageFMarker = stage.querySelector(`#${pageFId}-bottom-marker`)
    const pageFObserver = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(pageFMarker as Element))
    const pageGButton = Array.from(stage.querySelectorAll<HTMLButtonElement>('.elce-player-menu__page-button'))
      .find((button) => button.textContent === 'Page G')
    expect(answer).not.toBeNull()
    expect(validateButton).not.toBeNull()
    expect(pageFObserver).toBeDefined()

    answer?.click()
    await flushCompositionFrames(pendingFrames)
    validateButton?.click()
    await flushCompositionFrames(pendingFrames)
    pageFObserver?.deliver({ target: pageFMarker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)

    expect(pageGButton?.getAttribute('data-locked')).toBe('false')
    expect(nextButton?.disabled).toBe(false)
    nextButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page G')
    const resultCard = stage.querySelector<HTMLElement>('.elce-evaluation-result--success')
    expect(stage.querySelector('.elce-evaluation-result--failure')).toBeNull()
    expect(resultCard).not.toBeNull()
    expect(resultCard?.classList.contains('elce-evaluation-result--success')).toBe(true)
    expect(resultCard?.classList.contains('elce-evaluation-result--failure')).toBe(false)
    expect(resultCard?.closest('.elce-flux-article')).not.toBeNull()
    expect(resultCard?.textContent).toContain('Évaluation réussie.')
  })

  it('shows the failure branch on the Result page from the Sighty Evaluation state', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const { documentModel, pageFId } = createEvaluationQuestionPages()
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel })

    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const pageAMarker = stage.querySelector('#page-a-bottom-marker')
    const pageAObserver = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(pageAMarker as Element))
    pageAObserver?.deliver({ target: pageAMarker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)
    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')?.click()
    await flushCompositionFrames(pendingFrames)

    const answers = stage.querySelectorAll<HTMLInputElement>('.elce-card--question input[type="radio"]')
    const validateButton = stage.querySelector<HTMLButtonElement>('.elce-question-validate')
    const pageFMarker = stage.querySelector(`#${pageFId}-bottom-marker`)
    const pageFObserver = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(pageFMarker as Element))
    answers[1]?.click()
    await flushCompositionFrames(pendingFrames)
    validateButton?.click()
    await flushCompositionFrames(pendingFrames)
    pageFObserver?.deliver({ target: pageFMarker as Element, intersectionRatio: 1, isIntersecting: true })
    await flushCompositionFrames(pendingFrames)
    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')?.click()
    await flushCompositionFrames(pendingFrames)

    const resultCard = stage.querySelector<HTMLElement>('.elce-evaluation-result--failure')
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page G')
    expect(stage.querySelector('.elce-evaluation-result--success')).toBeNull()
    expect(resultCard).not.toBeNull()
    expect(resultCard?.classList.contains('elce-evaluation-result--failure')).toBe(true)
    expect(resultCard?.classList.contains('elce-evaluation-result--success')).toBe(false)
    expect(resultCard?.closest('.elce-flux-article')).not.toBeNull()
    expect(resultCard?.textContent).toContain('Évaluation à reprendre.')
  })

  it('retries and replays an Evaluation through its configured Result actions', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const fixture = createEvaluationQuestionPages()
    const resultContent = fixture.documentModel.bdcs.find((bdc) => bdc.id === 'bdc-result-g')!.evaluationResult!
    const configuredResult = applyDocumentCommand(fixture.documentModel, {
      type: 'bdc.evaluation-result.update',
      bdcId: 'bdc-result-g',
      evaluationResult: {
        success: {
          ...resultContent.success,
          action: { type: EVALUATION_RESULT_ACTION.REPLAY, label: 'Relire les réponses' },
        },
        failure: {
          ...resultContent.failure,
          action: { type: EVALUATION_RESULT_ACTION.RETRY, label: 'Recommencer l’évaluation' },
        },
      },
    })
    const documentModel = [
      { cardBdcId: resultContent.success.cardBdcId, message: 'Évaluation réussie.' },
      { cardBdcId: resultContent.failure.cardBdcId, message: 'Évaluation à reprendre.' },
    ].reduce((document, { cardBdcId, message }) => {
      const card = document.bdcs.find((bdc) => bdc.id === cardBdcId)!.card!
      return applyDocumentCommand(document, { type: 'bdc.card.update', bdcId: cardBdcId, card: { ...card, message } })
    }, configuredResult)
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel })
    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const finishCurrentPage = async (pageId: string) => {
      const marker = stage.querySelector(`#${pageId}-bottom-marker`)
      const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))
      observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
      await flushCompositionFrames(pendingFrames)
    }
    const moveNext = async () => {
      stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')?.click()
      await flushCompositionFrames(pendingFrames)
    }

    await finishCurrentPage('page-a')
    await moveNext()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page F')
    const inputs = Array.from(stage.querySelectorAll<HTMLInputElement>('.elce-card--question input[type="radio"]'))
    const validateButton = stage.querySelector<HTMLButtonElement>('.elce-question-validate')
    expect(inputs).toHaveLength(2)
    inputs[1]?.click()
    await flushCompositionFrames(pendingFrames)
    validateButton?.click()
    await flushCompositionFrames(pendingFrames)
    expect(inputs.every((input) => input.disabled)).toBe(true)
    expectQuestionCorrectionHidden(stage)
    expect(stage.querySelector('.elce-question-feedback')?.hasAttribute('hidden')).toBe(true)

    await finishCurrentPage(fixture.pageFId)
    await moveNext()
    expect(stage.querySelector('.elce-evaluation-result--failure')).not.toBeNull()
    stage.querySelector<HTMLButtonElement>('.elce-evaluation-result--failure button')?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page F')
    expect(Array.from(stage.querySelectorAll<HTMLInputElement>('.elce-card--question input')).every((input) => !input.disabled)).toBe(true)
    expectQuestionCorrectionHidden(stage)

    const questionPage = documentModel.pages.find((page) => page.id === fixture.pageFId)
    const question = documentModel.bdcs.find((bdc) => bdc.type === BDC_TYPE.QUESTION && questionPage?.bdcIds.includes(bdc.id))?.question
    const correctAnswerId = question?.answers.find((answer) => answer.correct)?.id
    const correctInput = Array.from(stage.querySelectorAll<HTMLInputElement>('.elce-card--question input'))
      .find((input) => input.value === correctAnswerId)
    correctInput?.click()
    await flushCompositionFrames(pendingFrames)
    stage.querySelector<HTMLButtonElement>('.elce-question-validate')?.click()
    await flushCompositionFrames(pendingFrames)
    expectQuestionCorrectionHidden(stage)
    await finishCurrentPage(fixture.pageFId)
    await moveNext()
    expect(stage.querySelector('.elce-evaluation-result--success')).not.toBeNull()
    stage.querySelector<HTMLButtonElement>('.elce-evaluation-result--success button')?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page F')
    expect(stage.querySelector('.elce-question-feedback')?.textContent).toContain('Bonne réponse.')
    expect(stage.querySelector('.input__correction-icon.is-correct')).not.toBeNull()
  })

  it.each([[false, 'failure'], [true, 'success']] as const)('returns to the root Summary from a configured Result action after a %s Evaluation outcome', async (correct, branch) => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const fixture = createEvaluationQuestionPages()
    const resultContent = fixture.documentModel.bdcs.find((bdc) => bdc.id === 'bdc-result-g')!.evaluationResult!
    const withSummary = applyDocumentCommand(fixture.documentModel, {
      type: 'summary.settings.update',
      summary: { ...fixture.documentModel.data.summary, showAtRoot: true },
    })
    const documentModel = applyDocumentCommand(withSummary, {
      type: 'bdc.evaluation-result.update',
      bdcId: 'bdc-result-g',
      evaluationResult: {
        success: { ...resultContent.success, action: { type: EVALUATION_RESULT_ACTION.MENU, label: 'Retour au menu' } },
        failure: { ...resultContent.failure, action: { type: EVALUATION_RESULT_ACTION.MENU, label: 'Retour au menu' } },
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: 'page-a' })
    await composition.initialize()
    await flushCompositionFrames(pendingFrames)

    const finishCurrentPage = async (pageId: string) => {
      const marker = stage.querySelector(`#${pageId}-bottom-marker`)
      const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))
      observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
      await flushCompositionFrames(pendingFrames)
    }
    const moveNext = async () => {
      stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')?.click()
      await flushCompositionFrames(pendingFrames)
    }
    const answerAndReachResult = async (correct: boolean) => {
      await finishCurrentPage('page-a')
      await moveNext()
      const questionPage = documentModel.pages.find((page) => page.id === fixture.pageFId)
      const question = documentModel.bdcs.find((bdc) => bdc.type === BDC_TYPE.QUESTION && questionPage?.bdcIds.includes(bdc.id))?.question
      const answerId = question?.answers.find((answer) => answer.correct === correct)?.id
      Array.from(stage.querySelectorAll<HTMLInputElement>('.elce-card--question input'))
        .find((input) => input.value === answerId)?.click()
      await flushCompositionFrames(pendingFrames)
      stage.querySelector<HTMLButtonElement>('.elce-question-validate')?.click()
      await flushCompositionFrames(pendingFrames)
      await finishCurrentPage(fixture.pageFId)
      await moveNext()
    }

    await answerAndReachResult(correct)
    expect(stage.querySelector(`.elce-evaluation-result--${branch}`)).not.toBeNull()
    expect(stage.querySelector('.elce-summary--root')).toBeNull()
    stage.querySelector<HTMLButtonElement>(`.elce-evaluation-result--${branch} button`)?.click()
    await flushCompositionFrames(pendingFrames)
    expect(stage.querySelector('.elce-summary--root')).not.toBeNull()
    expect(stage.querySelector(`.elce-evaluation-result--${branch}`)).toBeNull()
  })

  it('validates a wrong Question answer in CodPlay, then requires scroll-end before Next', async () => {
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    const stage = document.createElement('div')
    document.body.append(stage)
    const questionService = new ElceQuestionService()
    const withSecondPage = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createPageCommand({
        pageId: 'page-b',
        bdcId: 'bdc-section-2',
        placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' },
      }),
    )
    const withThirdPage = applyDocumentCommand(withSecondPage, createPageCommand({
      pageId: 'page-c',
      bdcId: 'bdc-section-3',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' },
    }))
    const withQuestion = applyDocumentCommand(withThirdPage, {
      type: 'bdc.create',
      bdcId: 'bdc-question-1',
      bdcType: BDC_TYPE.QUESTION,
      presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a', index: 1 },
    })
    const defaultQuestion = withQuestion.bdcs.find((bdc) => bdc.id === 'bdc-question-1')!.question!
    const authoredQuestion = questionService.setPrompt(
      questionService.changeType(defaultQuestion, QUESTION_TYPE.TRUE_FALSE),
      'La Terre est-elle plate ?',
    )
    let documentModel = applyDocumentCommand(withQuestion, {
      type: 'bdc.question.update',
      bdcId: 'bdc-question-1',
      question: authoredQuestion,
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.create',
      bdcId: 'bdc-question-2',
      bdcType: BDC_TYPE.QUESTION,
      presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-b', index: 1 },
    })
    const choiceDefaults = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-question-2')!.question!
    const choiceQuestion = questionService.setPrompt(
      questionService.changeType(choiceDefaults, QUESTION_TYPE.CHOICE),
      'Choisissez la réponse exacte.',
    )
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.question.update',
      bdcId: 'bdc-question-2',
      question: choiceQuestion,
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.create',
      bdcId: 'bdc-question-3',
      bdcType: BDC_TYPE.QUESTION,
      presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-c', index: 1 },
    })
    const multipleDefaults = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-question-3')!.question!
    let multipleQuestion = questionService.changeType(multipleDefaults, QUESTION_TYPE.MULTIPLE_CHOICE)
    multipleQuestion = questionService.addAnswer(multipleQuestion)
    const secondMultipleAnswer = multipleQuestion.answers[1]
    if (secondMultipleAnswer === undefined) throw new Error('Le preset Choix multiple doit contenir deux réponses.')
    multipleQuestion = questionService.setAnswerCorrect(multipleQuestion, secondMultipleAnswer.id, true)
    multipleQuestion = questionService.setPrompt(multipleQuestion, 'Choisissez toutes les réponses exactes.')
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.question.update',
      bdcId: 'bdc-question-3',
      question: multipleQuestion,
    })
    composition = new LearningPlayer({ stage, document: documentModel })

    await composition.initialize()

    const answerInputs = Array.from(stage.querySelectorAll<HTMLInputElement>('#page-a-article .elce-card--question input'))
    const validateButton = stage.querySelector<HTMLButtonElement>('#page-a-article .elce-question-validate')
    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')
    const marker = stage.querySelector('#page-a-bottom-marker')
    const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker as Element))
    expect(stage.querySelector('.elce-card--question legend')?.textContent)
      .toBe('La Terre est-elle plate ?')
    expect(answerInputs).toHaveLength(2)
    expect(validateButton?.disabled).toBe(true)
    expect(nextButton?.disabled).toBe(true)
    expect(observer).toBeDefined()
    expectQuestionCorrectionHidden(stage.querySelector('#page-a-article')!)

    answerInputs[1]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    expect(validateButton?.disabled).toBe(false)
    expect(nextButton?.disabled).toBe(true)
    expectQuestionCorrectionHidden(stage.querySelector('#page-a-article')!)

    validateButton?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    expect(stage.querySelector('.elce-question-feedback')?.textContent).toBe('Réponse incorrecte.')
    expectQuestionCorrection(stage.querySelector('#page-a-article')!, { correct: 0, incorrect: 1, missedCorrect: 1 })
    expect(answerInputs.every((input) => input.disabled)).toBe(true)
    expect(nextButton?.disabled).toBe(true)

    observer?.deliver({ target: marker as Element, intersectionRatio: 1, isIntersecting: true })
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    expect(nextButton?.disabled).toBe(false)

    nextButton?.click()
    for (let pass = 0; pass < 4; pass += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 35))
      flushPendingFrames(pendingFrames)
    }
    expect(stage.querySelector('#page-b-scrollport')).not.toBeNull()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page B')

    const choiceInputs = Array.from(stage.querySelectorAll<HTMLInputElement>('#page-b-article .elce-card--question input'))
    const choiceValidate = stage.querySelector<HTMLButtonElement>('#page-b-article .elce-question-validate')
    expect(choiceInputs.map((input) => input.type)).toEqual(['radio', 'radio'])
    expectQuestionCorrectionHidden(stage.querySelector('#page-b-article')!)
    choiceInputs[1]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    expect(choiceInputs.map((input) => input.checked)).toEqual([false, true])
    expectQuestionCorrectionHidden(stage.querySelector('#page-b-article')!)
    choiceInputs[0]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    choiceValidate?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    expect(stage.querySelector('#page-b-article .elce-question-feedback')?.textContent).toBe('Bonne réponse.')
    expectQuestionCorrection(stage.querySelector('#page-b-article')!, { correct: 1, incorrect: 0, missedCorrect: 0 })

    const markerB = stage.querySelector('#page-b-bottom-marker')
    const observerB = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(markerB as Element))
    observerB?.deliver({ target: markerB as Element, intersectionRatio: 1, isIntersecting: true })
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    expect(nextButton?.disabled).toBe(false)
    nextButton?.click()
    for (let pass = 0; pass < 4; pass += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 35))
      flushPendingFrames(pendingFrames)
    }
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page C')

    const multipleInputs = Array.from(stage.querySelectorAll<HTMLInputElement>('#page-c-article .elce-card--question input'))
    const multipleValidate = stage.querySelector<HTMLButtonElement>('#page-c-article .elce-question-validate')
    expect(multipleInputs.map((input) => input.type)).toEqual(['checkbox', 'checkbox', 'checkbox'])
    expectQuestionCorrectionHidden(stage.querySelector('#page-c-article')!)
    multipleInputs[0]?.click()
    multipleInputs[1]?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    expectQuestionCorrectionHidden(stage.querySelector('#page-c-article')!)
    multipleValidate?.click()
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames)
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    expect(stage.querySelector('#page-c-article .elce-question-feedback')?.textContent).toBe('Bonne réponse.')
    expectQuestionCorrection(stage.querySelector('#page-c-article')!, { correct: 2, incorrect: 0, missedCorrect: 0 })

    const chapterMenuButton = stage.querySelector<HTMLButtonElement>('.elce-player-menu__page-button[data-page-id="page-a"]')
    expect(chapterMenuButton).not.toBeNull()
    chapterMenuButton?.click()
    for (let pass = 0; pass < 4; pass += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 35))
      flushPendingFrames(pendingFrames)
    }
    const replayedInputs = Array.from(stage.querySelectorAll<HTMLInputElement>('#page-a-article .elce-card--question input'))
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page A')
    expect(stage.querySelector('#page-a-article .elce-question-feedback')?.hasAttribute('hidden')).toBe(true)
    expect(stage.querySelector<HTMLButtonElement>('#page-a-article .elce-question-validate')?.disabled).toBe(true)
    expect(replayedInputs).toHaveLength(2)
    expect(replayedInputs.every((input) => !input.disabled && !input.checked)).toBe(true)
    expectQuestionCorrectionHidden(stage.querySelector('#page-a-article')!)
  })

  it('mounts a standalone page from its own root entry in the layout content slot', async () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    const documentModel = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createPageCommand({
        pageId: 'page-root',
        bdcId: 'bdc-section-root',
        placement: { kind: PAGE_LOCATION.SCENARIO },
      }),
    )
    composition = new LearningPlayer({ stage, document: documentModel, startPageId: 'page-root' })

    await composition.initialize()

    expect(stage.querySelector('#page-root-scrollport')).not.toBeNull()
    expect(stage.querySelector('#page-a-scrollport')).toBeNull()
    expect(stage.querySelector('.elce-player-title')?.textContent).toBe('Page B')
  })

  it('keeps a Section title before its text in the rendered page', async () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    const documentModel = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Introduction',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texte' }] }] },
      markup: '<p id="section-text-1">Texte</p>',
    })
    composition = new LearningPlayer({ stage, document: documentModel })

    await composition.initialize()

    const section = stage.querySelector('#page-a-bdc-section-1')
    expect(section?.querySelector(':scope > h2')?.textContent).toBe('Introduction')
    expect(section?.querySelector('#page-a-bdc-section-1-title-host')).toBeNull()
    expect(section?.textContent?.indexOf('Introduction')).toBeLessThan(section?.textContent?.indexOf('Texte') ?? -1)
  })

  it('mounts a simple image bdc through the real CodPlay img component', async () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    const initial = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initial, {
      type: 'media.add',
      media: { id: 'media-image-1',  name: 'image.png', mimeType: 'image/png', size: 10, caption: '' },
    })
    const documentModel = createCardWithMedia(withMedia, 'bdc-image-1', 'media-image-1')
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: { 'media-image-1': 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    expect(stage.querySelector('.elce-carousel-photo__media img')).not.toBeNull()
  })

  it('opens a direct image in the viewport and closes it with Escape through the real player', async () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    const withMedia = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-expanded-image', name: 'expanded.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    const documentModel = createCardWithMedia(withMedia, 'bdc-expanded-image', 'media-expanded-image')
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: {
        'media-expanded-image': 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3C/svg%3E',
      },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const imageRoot = stage.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    const scrollport = stage.querySelector<HTMLElement>('.elce-flux-scrollport')
    expect(imageRoot).not.toBeNull()
    const focusImage = vi.spyOn(imageRoot!, 'focus')
    expect(viewportHost).not.toBeNull()
    expect(viewportHost?.id).toMatch(/-frame$/)
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host')).toBe(true)
    expect(viewportHost?.style.opacity).toBe('1')
    expect(viewportHost?.style.position).toBe('')
    expect(scrollport).not.toBeNull()
    dispatchPointerEvent(imageRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()

    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    expect(viewportHost?.style.opacity).toBe('1')
    expect(scrollport?.classList.contains('elce-viewport-scroll-locked')).toBe(true)
    expect(viewportHost?.getAttribute('aria-hidden')).toBe('false')

    // Escape during the opening transition is ignored.
    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    await waitForViewportTransition()

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closing')).toBe(true)
    expect(scrollport?.classList.contains('elce-viewport-scroll-locked')).toBe(true)

    // A click during the closing transition is ignored.
    dispatchPointerEvent(viewportHost!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closing')).toBe(true)
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(false)
    await waitForViewportTransition()
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(scrollport?.classList.contains('elce-viewport-scroll-locked')).toBe(false)
    expect(focusImage).toHaveBeenCalledTimes(1)
    expect(document.activeElement).toBe(imageRoot)

    // Reopening after the closing transition restores the backdrop.
    dispatchPointerEvent(imageRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    expect(viewportHost?.style.opacity).toBe('1')
    expect(scrollport?.classList.contains('elce-viewport-scroll-locked')).toBe(true)
  })

  it('moves only a direct Graph visualization and leaves its title and commentary in place', async () => {
    let documentModel = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createStatisticalGraphBdcCommand('bdc-expanded-graph', 'page-a', 0),
    )
    const graph = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-expanded-graph')
    if (graph?.statisticalGraph == null) throw new Error('The fixture Graph has no content.')
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.statistical-graph.update',
      bdcId: graph.id,
      statisticalGraph: {
        ...graph.statisticalGraph,
        title: 'Ventes par région',
        editorialText: 'Les ventes progressent au nord.',
        categoryAxisLabel: 'Région',
        seriesAxisLabel: 'Ventes',
        transposeEnabled: false,
        categories: [{ id: 'north', label: 'Nord' }, { id: 'south', label: 'Sud' }],
        series: [{ id: 'sales', label: 'Ventes' }],
        pieSeriesId: 'sales',
        pieCategoryId: 'north',
        values: [{ categoryId: 'north', seriesId: 'sales', value: 7 }, { categoryId: 'south', seriesId: 'sales', value: 11 }],
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const graphRoot = stage.querySelector<HTMLElement>('[data-elce-viewport-content="graph"]')
    const figure = stage.querySelector<HTMLElement>('.elce-statistical-graph')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    const scrollport = stage.querySelector<HTMLElement>('.elce-flux-scrollport')
    expect(graphRoot).not.toBeNull()
    expect(graphRoot?.parentElement).toBe(figure?.querySelector('.elce-statistical-graph__visual'))
    expect(figure?.textContent).toContain('Ventes par région')
    expect(figure?.textContent).toContain('Les ventes progressent au nord.')
    expect(graphRoot?.querySelector('.elce-statistical-graph__inline-label-overlay')).toBeNull()
    expect(graphRoot?.querySelectorAll('svg .elce-statistical-graph__tick-label')).toHaveLength(2)
    expect(graphRoot?.querySelectorAll('svg .elce-statistical-graph__axis-label')).toHaveLength(2)

    dispatchPointerEvent(graphRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()

    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    expect(scrollport?.classList.contains('elce-viewport-scroll-locked')).toBe(true)
    expect(graphRoot?.parentElement?.closest('.elce-viewport-expansion-host')).toBe(viewportHost)
    expect(graphRoot?.querySelector('svg')).not.toBeNull()
    expect(graphRoot?.querySelector('.elce-statistical-graph__table--visually-hidden')).not.toBeNull()
    expect(graphRoot?.querySelector('.elce-statistical-graph__inline-label-overlay')).toBeNull()
    expect(graphRoot?.querySelectorAll('svg .elce-statistical-graph__tick-label')).toHaveLength(2)
    expect(graphRoot?.querySelectorAll('svg .elce-statistical-graph__axis-label')).toHaveLength(2)
    expect(figure?.textContent).toContain('Ventes par région')
    expect(figure?.textContent).toContain('Les ventes progressent au nord.')
    await waitForViewportTransition()

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()

    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(scrollport?.classList.contains('elce-viewport-scroll-locked')).toBe(false)
    expect(graphRoot?.parentElement).toBe(figure?.querySelector('.elce-statistical-graph__visual'))
    expect(document.activeElement).toBe(graphRoot)
  })

  it('expands a Graph view inside a Carousel and keeps its text with the selected view', async () => {
    let documentModel = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createCarouselBdcCommand('bdc-graph-carousel', 'page-a', 1),
    )
    documentModel = applyDocumentCommand(documentModel, createStatisticalGraphCarouselBdcCommand(
      'bdc-carousel-graph', 'bdc-graph-carousel', 0,
    ))
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-carousel-image', 'bdc-graph-carousel', 2, DEFAULT_PRESET_ID.PHOTO,
    ))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'media.add',
      media: { id: 'media-carousel-graph-image', name: 'graph-carousel.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set', bdcId: 'bdc-carousel-image', mediaId: 'media-carousel-graph-image',
    })
    const graph = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-graph')
    if (graph?.statisticalGraph == null) throw new Error('The fixture Carousel Graph has no content.')
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.statistical-graph.update',
      bdcId: graph.id,
      statisticalGraph: {
        ...graph.statisticalGraph,
        title: 'Ventes par région',
        editorialText: 'Les ventes progressent au nord.',
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: {
        'media-carousel-graph-image': 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3C/svg%3E',
      },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const graphRoot = stage.querySelector<HTMLElement>('.elce-carousel-view--visible [data-elce-viewport-content="graph"]')
    const graphView = graphRoot?.closest<HTMLElement>('.elce-carousel-view')
    const figure = graphRoot?.closest<HTMLElement>('.elce-statistical-graph')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    const previousButton = stage.querySelector<HTMLButtonElement>('.elce-viewport-expansion__arrow--previous')
    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-viewport-expansion__arrow--next')
    expect(graphRoot).not.toBeNull()
    expect(graphView?.id).toContain('bdc-carousel-graph')
    expect(previousButton).not.toBeNull()
    expect(nextButton).not.toBeNull()

    dispatchPointerEvent(graphRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()

    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    expect(graphRoot?.closest('.elce-viewport-expansion-host')).toBe(viewportHost)
    expect(graphRoot?.querySelector('svg')).not.toBeNull()
    expect(figure?.textContent).toContain('Ventes par région')
    expect(figure?.textContent).toContain('Les ventes progressent au nord.')
    await waitForViewportTransition()

    nextButton!.click()
    await waitForPlayerActions()
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    expect(stage.querySelector('.elce-carousel-view--visible')?.id).toContain('bdc-carousel-image')
    expect(viewportHost?.querySelector('[data-elce-viewport-content="image"]')).not.toBeNull()
    expect(graphView?.classList.contains('elce-carousel-view--hidden')).toBe(true)

    previousButton!.click()
    await waitForPlayerActions()
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    expect(stage.querySelector('.elce-carousel-view--visible')?.id).toContain('bdc-carousel-graph')
    expect(graphRoot?.closest('.elce-viewport-expansion-host')).toBe(viewportHost)
    expect(graphView?.classList.contains('elce-carousel-view--visible')).toBe(true)

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()

    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(graphView?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(graphRoot?.closest('.elce-carousel-view')).toBe(graphView)
    expect(document.activeElement).toBe(graphRoot)
  })

  it('expands only the visualization of a Graph anchored in a Flux Section', async () => {
    let documentModel = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createStatisticalGraphBdcCommand('bdc-anchor-graph', 'page-a', 1),
    )
    const graph = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-anchor-graph')
    if (graph?.statisticalGraph == null) throw new Error('The fixture anchored Graph has no content.')
    documentModel = applyDocumentCommand(documentModel, { type: 'bdc.move', bdcId: graph.id, placement: { kind: BDC_LOCATION.CATALOG } })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.statistical-graph.update',
      bdcId: graph.id,
      statisticalGraph: {
        ...graph.statisticalGraph,
        title: 'Ventes ancrées',
        editorialText: 'Commentaire ancré.',
      },
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.anchor.attach',
      sectionBdcId: 'bdc-section-1',
      pageId: 'page-a',
      bdcId: graph.id,
      markup: '<p id="section-anchor-graph-text">Avant <span id="page-a:bdc-anchor-graph:anchor" data-elce-anchor="true" data-bdc-id="bdc-anchor-graph" data-part="page-a:bdc-anchor-graph:anchor" style="display:inline-block;position:relative;padding-bottom:12rem;"></span> après</p>',
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [
          { type: 'text', text: 'Avant ' },
          { type: 'elceAnchor', attrs: { bdcId: graph.id, partId: 'page-a:bdc-anchor-graph:anchor' } },
          { type: 'text', text: ' après' },
        ] }],
      },
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({ stage, document: documentModel })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const flowSlot = stage.querySelector<HTMLElement>('.elce-flow-slot')
    const graphRoot = flowSlot?.querySelector<HTMLElement>('[data-elce-viewport-content="graph"]')
    const figure = graphRoot?.closest<HTMLElement>('.elce-statistical-graph')
    const sectionText = stage.querySelector<HTMLElement>('#section-anchor-graph-text')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    expect(graphRoot).not.toBeNull()
    expect(sectionText?.textContent).toContain('Avant')
    expect(sectionText?.textContent).toContain('après')

    dispatchPointerEvent(graphRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()

    expect(graphRoot?.closest('.elce-viewport-expansion-host')).toBe(viewportHost)
    expect(figure?.textContent).toContain('Ventes ancrées')
    expect(figure?.textContent).toContain('Commentaire ancré.')
    expect(sectionText?.textContent).toContain('Avant')
    expect(sectionText?.textContent).toContain('après')
    await waitForViewportTransition()

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()

    expect(graphRoot?.closest('.elce-flow-slot')).toBe(flowSlot)
    expect(document.activeElement).toBe(graphRoot)
  })

  it('expands only the focused Carousel media and navigates images by arrow and swipe', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    let documentModel = applyDocumentCommand(initialDocument, {
      type: 'media.add',
      media: { id: 'media-carousel-expansion', name: 'carousel.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    documentModel = applyDocumentCommand(documentModel, createCarouselBdcCommand('bdc-expansion-carousel', 'page-a', 1))
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-expansion-text', 'bdc-expansion-carousel', 1, DEFAULT_PRESET_ID.TEXT_SHORT,
    ))
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-expansion-last-image', 'bdc-expansion-carousel', 2, DEFAULT_PRESET_ID.PHOTO,
    ))
    const firstImageBdcId = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-expansion-carousel')!.carousel!.cards[0]!.bdcId
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.layout.set', bdcId: firstImageBdcId, layoutId: DEFAULT_PRESET_ID.PHOTO,
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set', bdcId: firstImageBdcId, mediaId: 'media-carousel-expansion',
    })
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set', bdcId: 'bdc-expansion-last-image', mediaId: 'media-carousel-expansion',
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: {
        'media-carousel-expansion': 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3C/svg%3E',
      },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    const firstImageRoot = stage.querySelector<HTMLElement>('.elce-carousel-view--visible [data-elce-viewport-content="image"]')
    const firstImage = firstImageRoot?.querySelector('img')
    const nextButton = stage.querySelector<HTMLButtonElement>('.elce-viewport-expansion__arrow--next')
    const scrollport = stage.querySelector<HTMLElement>('.elce-flux-scrollport')
    expect(firstImageRoot).not.toBeNull()
    expect(nextButton).not.toBeNull()
    expect(scrollport).not.toBeNull()
    const unfocusedSpace = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Space', key: ' ' })
    stage.dispatchEvent(unfocusedSpace)
    await waitForPlayerActions()
    expect(unfocusedSpace.defaultPrevented).toBe(false)
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(false)

    firstImageRoot!.focus()
    const focusedSpace = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Space', key: ' ' })
    firstImageRoot!.dispatchEvent(focusedSpace)
    expect(focusedSpace.defaultPrevented).toBe(true)
    await expect.poll(() => firstImageRoot?.parentElement).toBe(viewportHost)
    expect(stage.querySelector('.elce-carousel-view--visible')?.id).toContain(firstImageBdcId)
    expect(viewportHost?.querySelectorAll('[data-elce-viewport-content="image"]')).toHaveLength(1)
    expect(firstImage?.style.objectFit).toBe('contain')
    await waitForPlayerActions()
    expect(nextButton?.disabled).toBe(false)
    expect(scrollport?.classList.contains('elce-viewport-scroll-locked')).toBe(true)
    await waitForViewportTransition()

    nextButton!.focus()
    const arrowSpace = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Space', key: ' ' })
    nextButton!.dispatchEvent(arrowSpace)
    expect(arrowSpace.defaultPrevented).toBe(false)
    nextButton!.click()
    await waitForPlayerActions()
    await waitForViewportTransition()

    expect(stage.querySelector('.elce-carousel-view--visible')?.id).toContain('bdc-expansion-last-image')
    const lastImageRoot = viewportHost?.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    expect(lastImageRoot).not.toBeNull()
    expect(viewportHost?.querySelectorAll('[data-elce-viewport-content="image"]')).toHaveLength(1)
    expect(firstImage?.style.objectFit).toBe('')
    expect(lastImageRoot?.querySelector('img')?.style.objectFit).toBe('contain')
    expect(firstImageRoot?.getAttribute('aria-pressed')).toBe('false')
    expect(lastImageRoot?.getAttribute('aria-pressed')).toBe('true')
    expect(nextButton?.disabled).toBe(true)

    dispatchPointerEvent(viewportHost!, 'pointerdown')
    dispatchPointerEvent(window, 'pointermove', { movementX: 64 })
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    await waitForViewportTransition()

    expect(stage.querySelector('.elce-carousel-view--visible')?.id).toContain(firstImageBdcId)
    expect(firstImageRoot?.getAttribute('aria-pressed')).toBe('true')
    expect(lastImageRoot?.getAttribute('aria-pressed')).toBe('false')
    expect(nextButton?.disabled).toBe(false)
    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await waitForViewportTransition()
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(scrollport?.classList.contains('elce-viewport-scroll-locked')).toBe(false)
    expect(stage.querySelector('.elce-carousel-view--visible')?.id).toContain(firstImageBdcId)
    expect(document.activeElement).toBe(stage.querySelector('.elce-carousel-view--visible [data-elce-viewport-content="image"]'))
    expect(firstImage?.style.objectFit).toBe('')

    const runtime = (composition as unknown as { runtime: { api: SightyRuntimeApi } }).runtime.api
    const instance = runtime.getInstance('scene-page-a')
    if (instance === undefined) throw new Error('Carousel instance missing')
    await instance.telco.pause()
    const pausedEnter = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Enter', key: 'Enter' })
    firstImageRoot!.dispatchEvent(pausedEnter)
    expect(pausedEnter.defaultPrevented).toBe(false)
    await instance.telco.seek(0)
    await instance.telco.play()

    firstImageRoot!.focus()
    firstImageRoot!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Enter', key: 'Enter' }))
    await expect.poll(() => firstImageRoot?.parentElement).toBe(viewportHost)
    expect(viewportHost?.querySelectorAll('[data-elce-viewport-content="image"]')).toHaveLength(1)
  })

  it('pauses an automatic Carousel while expanded and resumes it on close without a manual selection', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    let documentModel = applyDocumentCommand(initialDocument, {
      type: 'media.add',
      media: { id: 'media-auto-expansion', name: 'auto-expansion.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    documentModel = applyDocumentCommand(documentModel, createCarouselBdcCommand('bdc-auto-expansion', 'page-a', 1))
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-auto-expansion-last', 'bdc-auto-expansion', 1, DEFAULT_PRESET_ID.PHOTO,
    ))
    const carousel = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-auto-expansion')!
    const firstImageBdcId = carousel.carousel!.cards[0]!.bdcId
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-auto-expansion',
      carousel: { ...carousel.carousel!, playbackMode: CAROUSEL_PLAYBACK_MODE.AUTOMATIC, defaultViewDurationMs: 180, repeatCount: 0 },
    })
    for (const bdcId of [firstImageBdcId, 'bdc-auto-expansion-last']) {
      documentModel = applyDocumentCommand(documentModel, { type: 'bdc.card.layout.set', bdcId, layoutId: DEFAULT_PRESET_ID.PHOTO })
      documentModel = applyDocumentCommand(documentModel, { type: 'bdc.card.media.set', bdcId, mediaId: 'media-auto-expansion' })
    }
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: {
        'media-auto-expansion': 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3C/svg%3E',
      },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    const views = Array.from(stage.querySelectorAll<HTMLElement>('.elce-carousel-view'))
    const firstView = views.find((view) => view.id.includes(firstImageBdcId))
    const firstImage = firstView?.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    const secondView = views.find((view) => view.id.includes('bdc-auto-expansion-last'))
    expect(firstImage).not.toBeNull()
    expect(firstView?.classList.contains('elce-carousel-view--visible')).toBe(true)
    dispatchPointerEvent(firstImage!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)

    await waitForViewportTransition()
    expect(firstView?.classList.contains('elce-carousel-view--visible')).toBe(true)
    expect(secondView?.classList.contains('elce-carousel-view--hidden')).toBe(true)

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    await new Promise<void>((resolve) => setTimeout(resolve, 260))

    expect(secondView?.classList.contains('elce-carousel-view--visible')).toBe(true)

    const secondImage = secondView?.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    expect(secondImage).not.toBeNull()
    dispatchPointerEvent(secondImage!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    await waitForViewportTransition()

    dispatchPointerEvent(viewportHost!, 'pointerdown')
    dispatchPointerEvent(window, 'pointermove', { movementX: 64 })
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(firstView?.classList.contains('elce-carousel-view--visible')).toBe(true)
    await waitForViewportTransition()

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    await new Promise<void>((resolve) => setTimeout(resolve, 260))

    expect(firstView?.classList.contains('elce-carousel-view--visible')).toBe(true)
  })

  it('mounts an image bdc inside its exported text anchor', async () => {
    const stage = document.createElement('div')
    document.body.append(stage)
    const initial = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initial, {
      type: 'media.add',
      media: { id: 'media-image-1',  name: 'image.png', mimeType: 'image/png', size: 10, caption: '' },
    })
    const documentModel = applyDocumentCommand(withMedia, {
      type: 'bdc.anchor.create',
      sectionBdcId: 'bdc-section-1',
      pageId: 'page-a',
      bdcId: 'bdc-image-1',
      presetId: DEFAULT_PRESET_ID.PHOTO,
      media: { id: 'media-image-1', name: 'image.png', mimeType: 'image/png', size: 10, caption: '' },
      partId: 'page-a:bdc-image-1:anchor',
      content: {
        type: 'doc',
        content: [{
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Avant ' },
            { type: 'elceAnchor', attrs: { bdcId: 'bdc-image-1', partId: 'page-a:bdc-image-1:anchor' } },
            { type: 'text', text: ' après' },
          ],
        }],
      },
      markup: '<p id="section-text-1">Avant <span id="page-a:bdc-image-1:anchor" data-elce-anchor="true" data-bdc-id="bdc-image-1" data-part="page-a:bdc-image-1:anchor" style="display:inline-block;position:relative;padding-bottom:12rem;"></span> après</p>',
    })
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      mediaSources: { 'media-image-1': 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==' },
    })

    await composition.initialize()

    const flowSlot = stage.querySelector('.elce-flow-slot')
    expect(flowSlot).not.toBeNull()
    expect(stage.querySelector('[data-elce-anchor="true"]')).toBeNull()
    expect(stage.querySelector('[data-bdc-id="bdc-image-1"]')).toBeNull()
    expect(flowSlot?.querySelector('.elce-carousel-photo__media img')).not.toBeNull()
    const anchoredCard = flowSlot?.querySelector<HTMLElement>('.elce-flux-card-root')
    const anchoredMedia = anchoredCard?.querySelector<HTMLElement>('.elce-carousel-media')
    expect(anchoredCard?.parentElement).toBe(flowSlot)
    expect(anchoredCard?.style.length).toBe(0)
    expect(anchoredMedia?.style.getPropertyValue('opacity')).toBe('')
    expect(Array.from(anchoredCard?.classList ?? []).some((className) => className.startsWith('elce-flux-anchor-illustration-'))).toBe(true)

    const imageRoot = flowSlot?.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    const flowReservation = flowSlot?.getAttribute('style')
    expect(imageRoot).not.toBeNull()
    dispatchPointerEvent(imageRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    expect(flowSlot?.getAttribute('style')).toBe(flowReservation)

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(imageRoot?.closest('.elce-flux-card-root')).not.toBeNull()
    expect(document.activeElement).toBe(imageRoot)
  })

  it('opens and closes a direct Diapo image through the shared viewport move', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initialDocument, {
      type: 'media.add',
      media: { id: 'media-diapo-direct-expansion', name: 'diapo-direct.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    const diapoCommand = createDefaultPageCommand(unitReaderOf(withMedia),
      { kind: PAGE_LOCATION.SCENARIO },
      'Diapo image directe',
      PAGE_TYPE.DIAPO,
    )
    let documentModel = applyDocumentCommand(withMedia, diapoCommand)
    documentModel = applyDocumentCommand(documentModel, { type: 'bdc.carousel.delete', bdcId: diapoCommand.bdcId })
    documentModel = applyDocumentCommand(documentModel, createStandaloneCardBdcCommand(
      'bdc-diapo-direct-expansion', diapoCommand.pageId, DEFAULT_PRESET_ID.PHOTO,
    ))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.card.media.set', bdcId: 'bdc-diapo-direct-expansion', mediaId: 'media-diapo-direct-expansion',
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: diapoCommand.pageId,
      mediaSources: {
        'media-diapo-direct-expansion': 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3C/svg%3E',
      },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const imageRoot = stage.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    expect(imageRoot).not.toBeNull()
    dispatchPointerEvent(imageRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    await waitForViewportTransition()

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(document.activeElement).toBe(imageRoot)
  })

  it('opens and closes a Diapo Question illustration in its owning story', async () => {
    const initialDocument = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initialDocument, {
      type: 'media.add',
      media: { id: 'media-diapo-question-expansion', name: 'question.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    const diapoCommand = createDefaultPageCommand(unitReaderOf(withMedia),
      { kind: PAGE_LOCATION.SCENARIO },
      'Diapo Question image',
      PAGE_TYPE.DIAPO,
    )
    let documentModel = applyDocumentCommand(withMedia, diapoCommand)
    documentModel = applyDocumentCommand(documentModel, { type: 'bdc.carousel.delete', bdcId: diapoCommand.bdcId })
    documentModel = applyDocumentCommand(documentModel, createQuestionBdcCommand(
      'bdc-diapo-question-expansion', diapoCommand.pageId, 0,
    ))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.question.media.set', bdcId: 'bdc-diapo-question-expansion', mediaId: 'media-diapo-question-expansion',
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: diapoCommand.pageId,
      mediaSources: {
        'media-diapo-question-expansion': 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3C/svg%3E',
      },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const imageRoot = stage.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    expect(imageRoot).not.toBeNull()
    dispatchPointerEvent(imageRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    await waitForViewportTransition()

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await new Promise<void>((resolve) => setTimeout(resolve, 360))
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(document.activeElement).toBe(imageRoot)
  })

  it('opens and closes a Flux Question illustration and ignores inputs during its transitions', async () => {
    const withMedia = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-flux-question-expansion', name: 'question.svg', mimeType: 'image/svg+xml', size: 100, caption: '' },
    })
    let documentModel = applyDocumentCommand(withMedia, createQuestionBdcCommand('bdc-flux-question-expansion', 'page-a', 1))
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.question.media.set', bdcId: 'bdc-flux-question-expansion', mediaId: 'media-flux-question-expansion',
    })
    const stage = document.createElement('div')
    document.body.append(stage)
    composition = new LearningPlayer({
      stage,
      document: documentModel,
      startPageId: 'page-a',
      mediaSources: {
        'media-flux-question-expansion': 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22%3E%3C/svg%3E',
      },
    })
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)

    await composition.initialize()

    const imageRoot = stage.querySelector<HTMLElement>('[data-elce-viewport-content="image"]')
    const viewportHost = stage.querySelector<HTMLElement>('.elce-viewport-expansion-host')
    expect(imageRoot).not.toBeNull()
    dispatchPointerEvent(imageRoot!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)

    // A click during the opening transition is ignored: the host stays open.
    dispatchPointerEvent(viewportHost!, 'pointerdown')
    dispatchPointerEvent(window, 'pointerup')
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--open')).toBe(true)
    await waitForViewportTransition()

    viewportHost?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'Escape', key: 'Escape' }))
    await waitForViewportTransition()
    viewportHost?.dispatchEvent(new Event('transitionend', { bubbles: true }))
    await waitForPlayerActions()
    expect(viewportHost?.classList.contains('elce-viewport-expansion-host--closed')).toBe(true)
    expect(document.activeElement).toBe(imageRoot)
  })

  it('mounts a simple video bdc through the real CodPlay media component', async () => {
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
    const stage = document.createElement('div')
    document.body.append(stage)
    const initial = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initial, {
      type: 'media.add',
      media: { id: 'media-video-1',  name: 'video.mp4', mimeType: 'video/mp4', size: 10, caption: '' },
    })
    const documentModel = createCardWithMedia(withMedia, 'bdc-video-1', 'media-video-1')
    composition = new LearningPlayer({ stage, document: documentModel, mediaSources: { 'media-video-1': 'blob:video-1' } })

    await composition.initialize()

    const video = stage.querySelector<HTMLVideoElement>('.elce-carousel-photo__media video')
    expect(video).not.toBeNull()
    expect(video?.parentElement?.classList.contains('elce-carousel-media')).toBe(true)
    expect(LEARNING_PLAYER_STYLE_SHEET).toMatch(/\.elce-carousel-media > img,\s*\.elce-carousel-media > video\s*\{[^}]*width: 100%;[^}]*height: 100%;[^}]*object-fit: cover;/)
  })

  it('stops an independent video on page exit and reuses it at zero on return', async () => {
    let frameTime = performance.now()
    const paused = new WeakMap<HTMLMediaElement, boolean>()
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      paused.set(this, false)
      return Promise.resolve()
    })
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(function (this: HTMLMediaElement) {
      paused.set(this, true)
    })
    vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (this: HTMLMediaElement) {
      return paused.get(this) ?? true
    })
    const pendingFrames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      pendingFrames.push(callback)
      return pendingFrames.length
    })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    vi.stubGlobal('IntersectionObserver', ControlledIntersectionObserver)
    // The player loads the appearance sheets by URL; this test owns an empty sheet so that only media errors are logged.
    vi.stubGlobal('fetch', async () => new Response(''))
    let documentModel = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'owned-video', name: 'owned.mp4', mimeType: 'video/mp4', size: 10, caption: '' },
    })
    documentModel = createCardWithMedia(documentModel, 'owned-card', 'owned-video')
    documentModel = applyDocumentCommand(documentModel, createPageCommand({
      pageId: 'page-b', bdcId: 'owned-section-b', name: 'Page B',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' },
    }))
    const stage = document.createElement('div')
    document.body.append(stage)
    const errors: string[] = []
    composition = new LearningPlayer({
      stage, document: documentModel, mediaSources: { 'owned-video': 'blob:owned-video' },
      onLog: (message, level) => { if (level === 'error') errors.push(message) },
    })
    await composition.initialize()
    const video = stage.querySelector('video')!
    const source = video.src
    await video.play()
    video.currentTime = 3.8
    const marker = stage.querySelector('#page-a-bottom-marker')!
    const observer = ControlledIntersectionObserver.instances.find((candidate) => candidate.targets.has(marker))!
    observer.deliver({ target: marker, intersectionRatio: 1, isIntersecting: true })
    await vi.waitFor(() => {
      frameTime += 50
      flushPendingFrames(pendingFrames, frameTime)
      expect(stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')?.disabled).toBe(false)
    })
    stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button--next')!.click()
    await new Promise((resolve) => setTimeout(resolve, 100))
    flushPendingFrames(pendingFrames, frameTime += 50)
    await vi.waitFor(() => {
      frameTime += 50
      flushPendingFrames(pendingFrames, frameTime)
      expect(stage.querySelector('#page-b-scrollport')).not.toBeNull()
      expect(video.paused).toBe(true)
      expect(video.currentTime).toBe(0)
    })
    await new Promise((resolve) => setTimeout(resolve, 100))
    flushPendingFrames(pendingFrames, frameTime += 50)
    const previous = stage.querySelector<HTMLButtonElement>('.elce-player-navigation__button:not(.elce-player-navigation__button--next)')!
    expect(previous.disabled).toBe(false)
    previous.click()
    await new Promise((resolve) => setTimeout(resolve, 100))
    await vi.waitFor(() => {
      frameTime += 50
      flushPendingFrames(pendingFrames, frameTime)
      expect(stage.querySelector('#page-a-scrollport')).not.toBeNull()
    })
    expect(stage.querySelector('video')).toBe(video)
    expect(video.src).toBe(source)
    expect(video.currentTime).toBe(0)
    expect(video.paused).toBe(true)
    expect(errors).toEqual([])
  })
})

/** Creates a directly placed Photo Card whose media reference belongs to Card data. */
function createCardWithMedia(document: ReturnType<typeof learningDocumentService.createInitialDocument>, bdcId: string, mediaId: string) {
  const created = applyDocumentCommand(document, {
    type: 'bdc.create',
    bdcId,
    bdcType: BDC_TYPE.CARD,
    presetId: 'photo-basic',
    placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
  })
  return applyDocumentCommand(created, { type: 'bdc.card.media.set', bdcId, mediaId })
}

/** Creates an Evaluation chapter with Page F and G, optionally preceded by another Question. */
function createEvaluationQuestionPages(precedingQuestionName?: string) {
  const initialDocument = learningDocumentService.createInitialDocument()
  let documentModel = applyDocumentCommand(initialDocument, createChapterCommand(unitReaderOf(initialDocument),
    'Évaluation',
    CHAPTER_TYPE.EVALUATION,
  ))
  const evaluationChapterId = documentModel.chapters.at(-1)!.id
  const placement = { kind: PAGE_LOCATION.CHAPTER, chapterId: evaluationChapterId } as const
  const precedingQuestion = precedingQuestionName === undefined
    ? undefined
    : createDefaultPageCommand(unitReaderOf(documentModel), placement, precedingQuestionName)
  if (precedingQuestion !== undefined) documentModel = applyDocumentCommand(documentModel, precedingQuestion)
  const pageF = createDefaultPageCommand(unitReaderOf(documentModel), placement, 'Page F')
  documentModel = applyDocumentCommand(documentModel, pageF)
  const pageG = createDefaultPageCommand(unitReaderOf(documentModel), placement, 'Page G')
  documentModel = applyDocumentCommand(documentModel, pageG)
  documentModel = applyDocumentCommand(documentModel, { type: 'bdc.question.delete', bdcId: pageG.bdcId })
  documentModel = applyDocumentCommand(documentModel, createSectionBdcCommand('bdc-result-text-g', pageG.pageId, 0))
  documentModel = applyDocumentCommand(documentModel, createEvaluationResultBdcCommand(
    'bdc-result-g',
    pageG.pageId,
    1,
  ))
  const resultContent = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-result-g')!.evaluationResult!
  documentModel = [
    { cardBdcId: resultContent.success.cardBdcId, message: 'Évaluation réussie.' },
    { cardBdcId: resultContent.failure.cardBdcId, message: 'Évaluation à reprendre.' },
  ].reduce((document, { cardBdcId, message }) => {
    const card = document.bdcs.find((bdc) => bdc.id === cardBdcId)!.card!
    return applyDocumentCommand(document, { type: 'bdc.card.update', bdcId: cardBdcId, card: { ...card, message } })
  }, documentModel)
  return {
    documentModel,
    pageFId: pageF.pageId,
    pageGId: pageG.pageId,
    precedingQuestionPageId: precedingQuestion?.pageId,
  }
}

/** Confirms CodPlay keeps every answer correction idle before validation or after reset. */
function expectQuestionCorrectionHidden(container: ParentNode): void {
  expect(container.querySelector('.input__correction-icon.is-correct')).toBeNull()
  expect(container.querySelector('.input__correction-icon.is-incorrect')).toBeNull()
  expect(container.querySelector('.input__correction-icon.is-missed-correct')).toBeNull()
}

/** Gives public CodPlay events and Sighty presentation updates several frames to settle. */
async function flushCompositionFrames(pendingFrames: FrameRequestCallback[]): Promise<void> {
  for (let pass = 0; pass < 3; pass += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 25))
    flushPendingFrames(pendingFrames, pass * 25)
  }
  await new Promise<void>((resolve) => setTimeout(resolve, 25))
}

/** Confirms CodPlay displays the expected answer corrections after validation. */
function expectQuestionCorrection(
  container: ParentNode,
  expected: Readonly<{ correct: number; incorrect: number; missedCorrect: number }>,
): void {
  expect(container.querySelectorAll('.input__correction-icon.is-correct')).toHaveLength(expected.correct)
  expect(container.querySelectorAll('.input__correction-icon.is-incorrect')).toHaveLength(expected.incorrect)
  expect(container.querySelectorAll('.input__correction-icon.is-missed-correct')).toHaveLength(expected.missedCorrect)
  expect(container.textContent?.includes('✓')).toBe(expected.correct + expected.missedCorrect > 0)
  expect(container.textContent?.includes('×')).toBe(expected.incorrect > 0)
}

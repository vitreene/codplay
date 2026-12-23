import { unitReaderOf } from './fixtures/learning-unit-test-utils'
import { describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../learning-definition'
import { CAROUSEL_PLAYBACK_MODE } from '../../../resources/bdcs/carousel/carousel-config'
import { CAROUSEL_TRANSITION } from '../../../resources/revelation/revelation-config'
import { CHAPTER_TYPE } from '../organization/learning-organization-config'
import { ELCE_EVENTS } from '../reading/learning-reading-events'
import {
  EVALUATION_RESULT_ACTION,
  EVALUATION_RESULT_BRANCH,
} from '../evaluation/learning-evaluation-config'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { QUESTION_TYPE } from '../../../resources/bdcs/question/question-config'
import { MEDIA_TYPE } from '../../../core/media/media-config'
import { BDC_LOCATION } from '../../../core/document/content-location'
import { applyDocumentCommand, createCardBdcCommand, createChapterCommand, createCarouselBdcCommand, createDefaultPageCommand, createEvaluationResultBdcCommand, createPageCommand } from '../../../domain/commands/document-commands'
import { learningDocumentService } from '../document/learning-document-service'
import { ElceQuestionService } from '../../../resources/bdcs/question/domain/question-service'
import { ElceCarouselService } from '../../../resources/bdcs/carousel/domain/carousel-service'
import { ELCE_CAROUSEL_AUTO_START_EVENT, ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS } from '../../../resources/bdcs/carousel/reading/carousel-runtime-types'
import { ELCE_CAROUSEL_RUNTIME_KEY } from '../../../builders/scene-functions/carousel'
import { ELCE_EDITOR_SETTINGS } from '../../../config/editor-settings'
import { ElceEditorSettingsResolver } from '../../../domain/editor-settings/editor-settings-resolver'
import type { RevelationTransitionDefaults } from '../../../resources/revelation/revelation-types'
import type { FluxSceneBuildOptions } from '../../../resources/pages/flux/flux-scene-builder-types'
import { buildFluxScene as projectFluxScene } from '../../../resources/pages/flux/flux-scene-builder'
import { createLearningSceneBuilders } from '../reading/learning-scene-builders'
import { createLearningAdditionalBdcBuilder } from '../evaluation/reading/learning-additional-bdc-builder'

const editorSettingsResolver = new ElceEditorSettingsResolver()

/** Adds test-owned editor settings before exercising the real scene projection. */
function buildFluxSceneForTest(
  page: Parameters<typeof projectFluxScene>[0],
  bdcs: Parameters<typeof projectFluxScene>[1],
  options: Omit<FluxSceneBuildOptions, 'editorSettings' | 'presetBuilder' | 'cardBdcSceneBuilder' | 'carouselSceneBuilder' | 'inlineTextSceneFeature'> & { readonly revelationDefaults?: RevelationTransitionDefaults } = {},
) {
  const { revelationDefaults, ...sceneOptions } = options
  const editorSettings = editorSettingsResolver.resolvePage(
    page,
    bdcs,
    revelationDefaults ?? ELCE_EDITOR_SETTINGS.revelation.projectDefaults,
  )
  return projectFluxScene(page, bdcs, { ...sceneOptions, ...createLearningSceneBuilders(), editorSettings })
}


describe('Elcé Flux scene builder', () => {
  it('creates one scrollport, one article and one story per Section', () => {
    const document = learningDocumentService.createInitialDocument()
    const page = document.pages[0]!
    const build = buildFluxSceneForTest(page, document.bdcs)

    expect(build.sceneDoc.stories['page-a-page']?.persos.map((perso) => perso.id)).toEqual([
      'page-a-scrollport',
      'page-a-article',
      'page-a-bottom-marker',
    ])
    expect(build.storyIds).toEqual(['page-a-page', 'page-a-bdc-section-1'])
    expect(build.sceneDoc.stories['page-a-page']?.persos[1]?.initial).toMatchObject({
      markup: expect.stringContaining('id="page-a-article"'),
    })
    expect(build.sceneDoc.stories['page-a-bdc-section-1']?.persos).toHaveLength(0)
    expect(build.sceneDoc.stories['page-a-page']?.persos[2]?.emit?.observe).toMatchObject({
      initial: 'enter',
      enter: [{ name: ELCE_EVENTS.PAGE_FINISHED }],
    })
  })

  it('places a comment anchor before the exported Section text markup', () => {
    const initial = learningDocumentService.createInitialDocument()
    const withTitle = applyDocumentCommand(initial, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Introduction',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texte' }] }] },
      markup: '<p id="section-text-1">Texte</p>',
    })
    const build = buildFluxSceneForTest(withTitle.pages[0]!, withTitle.bdcs)
    const articleInitial = build.sceneDoc.stories['page-a-page']?.persos[1]?.initial
    const articleMarkup = articleInitial !== undefined && 'markup' in articleInitial ? String(articleInitial.markup) : ''

    const titleHostPosition = articleMarkup.indexOf('<!-- data-part="page-a:bdc-section-1:section:title" -->')
    expect(titleHostPosition).toBeGreaterThanOrEqual(0)
    expect(titleHostPosition).toBeLessThan(articleMarkup.indexOf('<p id="section-text-1">Texte</p>'))
    expect(build.sceneDoc.stories['page-a-bdc-section-1']?.persos[0]?.initial).toMatchObject({
      content: 'Introduction',
      move: { target: 'page-a:bdc-section-1:section:title' },
    })
  })

  it('projects Section page labels into their actionable inline link slots', () => {
    const initial = learningDocumentService.createInitialDocument()
    const withTarget = applyDocumentCommand(initial, createPageCommand({
      pageId: 'page-b',
      bdcId: 'bdc-section-b',
      name: 'Page B',
      placement: { kind: PAGE_LOCATION.SCENARIO },
    }))
    const withLink = applyDocumentCommand(withTarget, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: '',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Avant ' },
        { type: 'pageLinkLabel', attrs: {
          pageId: 'page-b',
          fallbackLabel: 'Page B',
          presentation: 'button',
          resolvedLabel: 'Page B',
          targetAvailable: true,
        } },
        { type: 'text', text: ' après' },
      ] }] },
      markup: '<p id="section-text-1">Avant <span data-elce-page-id="page-b" data-elce-page-presentation="button" class="elce-inline-label elce-inline-label--page elce-inline-label--button">Page B</span> après</p>',
    })

    const build = buildFluxSceneForTest(withLink.pages[0]!, withLink.bdcs)
    const articleInitial = build.sceneDoc.stories['page-a-page']?.persos[1]?.initial
    const articleMarkup = articleInitial !== undefined && 'markup' in articleInitial ? String(articleInitial.markup) : ''
    const sectionLink = build.sceneDoc.stories['page-a-bdc-section-1']?.persos[0]

    expect(articleMarkup).toContain('Avant <!-- data-part="bdc-section-1:inline-link:0:link" --> après')
    expect(articleMarkup).not.toContain('elce-inline-label--button')
    expect(sectionLink).toMatchObject({
      id: 'bdc-section-1-inline-link-0',
      type: 'tag',
      initial: {
        tag: 'button',
        content: 'Page B',
        attr: { type: 'button', 'data-page-id': 'page-b' },
        move: { target: 'bdc-section-1:inline-link:0:link' },
      },
      emit: { click: { event: { name: `${ELCE_EVENTS.PAGE_LINK_PREFIX}page-b`, visibility: 'public' } } },
    })
  })

  it('compiles through the CodPlay scene boundary with the optional scroll capability', () => {
    const document = learningDocumentService.createInitialDocument()
    const build = buildFluxSceneForTest(document.pages[0]!, document.bdcs)
    const codplay = new CodPlay({
      pauseOnDocumentHidden: false,
      engine: {
        idle: false,
      },
    })

    const result = codplay.build({ scene: build.sceneDoc })

    expect(result.ok).toBe(true)
    codplay.destroy()
  })

  it('resolves the configured non-Flux page case explicitly', () => {
    const document = learningDocumentService.createInitialDocument()

    expect(() => buildFluxSceneForTest({ ...document.pages[0]!, type: PAGE_TYPE.DIAPO }, document.bdcs))
      .toThrow('page Diapo')
  })

  it('applies the reveal to the whole Card without media', () => {
    const initial = learningDocumentService.createInitialDocument()
    const createdCard = applyDocumentCommand(initial, {
      type: 'bdc.create',
      bdcId: 'bdc-text-card',
      bdcType: BDC_TYPE.CARD,
      presetId: DEFAULT_PRESET_ID.TEXT_SHORT,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    })
    const persos = buildFluxSceneForTest(createdCard.pages[0]!, createdCard.bdcs).sceneDoc.stories['page-a-page']?.persos ?? []

    expect(persos.find((perso) => perso.id === 'page-a-bdc-text-card-card-visual')).toMatchObject({
      initial: { style: { opacity: 1, x: 0 } },
      actions: {
        'page-a-bdc-text-card-card:enter': { style: { x: { from: -250, to: 0, duration: 300 } } },
      },
    })
  })

  it('projects a simple video bdc to one media perso with native controls', () => {
    const initial = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initial, {
      type: 'media.add',
      media: { id: 'media-video-1',  name: 'video.mp4', mimeType: 'video/mp4', size: 10, caption: '' },
    })
    const createdCard = applyDocumentCommand(withMedia, {
      type: 'bdc.create',
      bdcId: 'bdc-video-1',
      bdcType: BDC_TYPE.CARD,
      presetId: 'photo-basic',
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    })
    const withVideo = applyDocumentCommand(createdCard, { type: 'bdc.card.media.set', bdcId: 'bdc-video-1', mediaId: 'media-video-1' })
    const build = buildFluxSceneForTest(withVideo.pages[0]!, withVideo.bdcs, {
      mediaSources: { 'media-video-1': 'blob:video-1' },
      mediaTypes: { 'media-video-1': MEDIA_TYPE.VIDEO },
    })
    const visualPerso = build.sceneDoc.stories['page-a-page']?.persos[4]
    const videoPerso = build.sceneDoc.stories['page-a-page']?.persos[5]

    expect(visualPerso).toMatchObject({
      type: 'layout',
      actions: {
        'page-a-bdc-video-1-card:enter': { style: {
          opacity: { from: 0, to: 1, duration: 300 },
          x: { from: -250, to: 0, duration: 300 },
        } },
      },
    })
    expect(videoPerso).toMatchObject({
      type: 'media',
      initial: {
        tag: 'video', src: 'blob:video-1', controls: true, sync: 'independent',
        move: { target: 'page-a:bdc-video-1:card:bdc-video-1:media' },
      },
    })
    expect(videoPerso?.actions).toBeUndefined()
  })

  it('projects Question inputs, instructions, validation, and reset as a CodPlay story', () => {
    const questionService = new ElceQuestionService()
    const withQuestion = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'bdc.create',
      bdcId: 'bdc-question-1',
      bdcType: BDC_TYPE.QUESTION,
      presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a', index: 0 },
    })
    const createdQuestion = withQuestion.bdcs.find((bdc) => bdc.id === 'bdc-question-1')!.question!
    const multipleChoice = questionService.setPrompt(
      questionService.changeType(createdQuestion, QUESTION_TYPE.MULTIPLE_CHOICE),
      'Quels éléments sont corrects ?',
    )
    const documentModel = applyDocumentCommand(withQuestion, {
      type: 'bdc.question.update',
      bdcId: 'bdc-question-1',
      question: multipleChoice,
    })
    const build = buildFluxSceneForTest(documentModel.pages[0]!, documentModel.bdcs)
    const questionStory = build.sceneDoc.stories['page-a-bdc-question-1']
    const answerInputs = questionStory?.persos.filter((perso) => perso.type === 'input')
    const codplay = new CodPlay({
      pauseOnDocumentHidden: false,
      engine: {
        idle: false,
      },
    })

    expect(build.sceneDoc.stories['page-a-page']?.persos[1]?.initial).toMatchObject({
      markup: expect.stringContaining('<!-- data-part="page-a:bdc-question-1:question:answers" -->'),
    })
    expect(answerInputs).toHaveLength(2)
    expect(answerInputs?.map((perso) => perso.initial)).toEqual(expect.arrayContaining([
      expect.objectContaining({ inputType: 'checkbox', value: multipleChoice.answers[0]?.id }),
      expect.objectContaining({ inputType: 'checkbox', value: multipleChoice.answers[1]?.id }),
    ]))
    expect(questionStory?.persos.map((perso) => perso.initial)).toEqual(expect.arrayContaining([
      expect.objectContaining({ content: 'Quels éléments sont corrects ?' }),
      expect.objectContaining({ content: 'Plusieurs réponses possibles. Sélectionnez-les, puis validez.' }),
      expect.objectContaining({ tag: 'button', attr: { type: 'button', disabled: true } }),
    ]))
    expect(questionStory?.listen).toEqual(expect.arrayContaining([
      expect.objectContaining({ on: 'page-a:bdc-question-1:validate' }),
      expect.objectContaining({ on: ELCE_EVENTS.QUESTION_RESET }),
    ]))
    const result = codplay.build({ scene: build.sceneDoc })
    expect(result.ok).toBe(true)
    codplay.destroy()
  })

  it.each([MEDIA_TYPE.IMAGE, MEDIA_TYPE.VIDEO])('projects the Question %s illustration with its existing viewport commands', (mediaType) => {
    const withMedia = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-question-image', name: 'question', mimeType: mediaType === MEDIA_TYPE.IMAGE ? 'image/png' : 'video/mp4', size: 10, caption: '' },
    })
    const withQuestion = applyDocumentCommand(withMedia, {
      type: 'bdc.create',
      bdcId: 'bdc-question-image',
      bdcType: BDC_TYPE.QUESTION,
      presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a', index: 0 },
    })
    const question = withQuestion.bdcs.find((bdc) => bdc.id === 'bdc-question-image')!.question!
    const withIllustration = applyDocumentCommand(withQuestion, {
      type: 'bdc.question.update',
      bdcId: 'bdc-question-image',
      question: { ...question, mediaId: 'media-question-image' },
    })
    const build = buildFluxSceneForTest(withIllustration.pages[0]!, withIllustration.bdcs, {
      mediaSources: { 'media-question-image': 'blob:question-image' },
      mediaTypes: { 'media-question-image': mediaType },
    })
    const image = build.sceneDoc.stories['page-a-page']?.persos.find((perso) => perso.type === (mediaType === MEDIA_TYPE.IMAGE ? 'img' : 'media'))

    if (mediaType === MEDIA_TYPE.IMAGE) {
      // The image carries no transform channel: the Card revelation circuit reveals its wrapping layout.
      const reveal = build.sceneDoc.stories['page-a-page']?.persos.find((perso) => perso.id === `${image?.id}-reveal`)
      expect(image).toMatchObject({
        type: 'img',
        initial: { src: 'blob:question-image', img: { className: 'elce-flux-image__native' }, move: { target: `${image?.id}:reveal` } },
      })
      expect(image?.emit).not.toHaveProperty('observe')
      expect(image?.actions).not.toHaveProperty(`${image?.id}:enter`)
      expect(image?.initial).not.toHaveProperty('style')
      expect(reveal).toMatchObject({
        type: 'layout',
        emit: { observe: { root: 'page-a-scrollport', enter: [{ name: `${image?.id}:enter` }], leave: [{ name: `${image?.id}:leave` }] } },
        actions: { [`${image?.id}:enter`]: expect.any(Object), [`${image?.id}:leave`]: expect.any(Object) },
      })
      return
    }
    expect(image).toMatchObject({
      type: 'media',
      initial: { src: 'blob:question-image', sync: 'independent', controls: true },
      emit: { observe: {
        root: 'page-a-scrollport',
        enter: [{ name: `${image?.id}:fully-visible` }],
        leave: [{ name: `${image?.id}:half-hidden` }],
      } },
      actions: {
        [`${image?.id}:fully-visible`]: { broadcast: { type: 'START' } },
        [`${image?.id}:half-hidden`]: { broadcast: { type: 'PAUSE' } },
      },
    })
  })

  it('projects identified Card BDCs through AutoCapsule, CodPlay stories, and reusable media persos', () => {
    const carouselService = new ElceCarouselService()
    const initial = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initial, {
      type: 'media.add',
      media: { id: 'media-carousel-image',  name: 'slide.png', mimeType: 'image/png', size: 10, caption: '' },
    })
    let withCarousel = applyDocumentCommand(withMedia, createCarouselBdcCommand('bdc-carousel-1', 'page-a', 1))
    const createdCarousel = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-1')!.carousel!
    const firstCardBdcId = createdCarousel.cards[0]!.bdcId
    withCarousel = applyDocumentCommand(withCarousel, createCardBdcCommand(
      'bdc-card-2', 'bdc-carousel-1', 1, DEFAULT_PRESET_ID.IMAGE_CAPTION,
    ))
    withCarousel = applyDocumentCommand(withCarousel, {
      type: 'bdc.card.layout.set',
      bdcId: firstCardBdcId,
      layoutId: DEFAULT_PRESET_ID.TEXT_IMAGE,
    })
    const firstCard = withCarousel.bdcs.find((bdc) => bdc.id === firstCardBdcId)!.card!
    withCarousel = applyDocumentCommand(withCarousel, {
      type: 'bdc.card.update',
      bdcId: firstCardBdcId,
      card: { ...firstCard, title: 'Première carte', imagePosition: 'right' },
    })
    withCarousel = applyDocumentCommand(withCarousel, { type: 'bdc.card.media.set', bdcId: firstCardBdcId, mediaId: 'media-carousel-image' })
    const secondCard = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-card-2')!.card!
    withCarousel = applyDocumentCommand(withCarousel, {
      type: 'bdc.card.update',
      bdcId: 'bdc-card-2',
      card: { ...secondCard, caption: 'Légende de l’image' },
    })
    withCarousel = applyDocumentCommand(withCarousel, { type: 'bdc.card.media.set', bdcId: 'bdc-card-2', mediaId: 'media-carousel-image' })
    const carousel = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-1')!.carousel!
    const automaticCarousel = carouselService.setRepeatCount(
      carouselService.setPlaybackMode(
        carouselService.setDefaultViewDuration(carousel, 1000),
        CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
      ),
      0,
    )
    const timedCarousel = carouselService.setCardDuration(automaticCarousel, 'bdc-card-2', 2500)
    const documentModel = applyDocumentCommand(withCarousel, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-carousel-1',
      carousel: timedCarousel,
    })
    const build = buildFluxSceneForTest(documentModel.pages[0]!, documentModel.bdcs, {
      mediaSources: { 'media-carousel-image': 'blob:carousel-image' },
      mediaTypes: { 'media-carousel-image': MEDIA_TYPE.IMAGE },
      appearanceClassNamesByTarget: {
        [`bdc:${firstCardBdcId}`]: 'card-text-image bdc appearance-card-first density-normal',
        'bdc:bdc-card-2': 'card-image-caption bdc appearance-card-second density-normal',
      },
    })
    const carouselStory = build.sceneDoc.stories['page-a-bdc-carousel-1']
    const articleInitial = build.sceneDoc.stories['page-a-page']?.persos[1]?.initial
    const articleMarkup = String(articleInitial?.['markup'] ?? '')
    const codplay = new CodPlay({
      pauseOnDocumentHidden: false,
      engine: {
        idle: false,
      },
    })

    expect(documentModel.pages[0]?.bdcIds).toEqual(['bdc-section-1', 'bdc-carousel-1'])
    expect(articleMarkup.indexOf('elce-card--section')).toBeLessThan(articleMarkup.indexOf('elce-card--carousel'))
    expect(articleMarkup).not.toContain('page-a-bdc-carousel-1-frame')
    expect(articleMarkup).toMatch(/<section id="page-a-bdc-carousel-1"[^>]*>\s*<!-- data-part="page-a:bdc-carousel-1:carousel:frame" --><div id="page-a-bdc-carousel-1-capsule"/)
    expect(articleMarkup).toContain(ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS)
    expect(carouselStory?.eventimes).toEqual([{
      name: ELCE_CAROUSEL_AUTO_START_EVENT,
      startAt: 0,
      visibility: 'public',
      data: { storyId: 'page-a-bdc-carousel-1', commandEvent: 'page-a:bdc-carousel-1:command' },
    }])
    expect(carouselStory?.state?.[ELCE_CAROUSEL_RUNTIME_KEY]).toMatchObject({
      automatic: true,
      cardIds: [firstCardBdcId, 'bdc-card-2'],
      views: [expect.objectContaining({ bdcId: firstCardBdcId, durationMs: 1000 }), expect.objectContaining({ bdcId: 'bdc-card-2' })],
    })
    expect(carouselStory?.persos.find((perso) => perso.id.endsWith(`-card-${firstCardBdcId}`))?.initial).toMatchObject({
      className: expect.stringContaining('appearance-card-first'),
    })
    expect(carouselStory?.persos.find((perso) => perso.id.endsWith('-card-bdc-card-2'))?.initial).toMatchObject({
      className: expect.stringContaining('appearance-card-second'),
    })
    expect(carouselStory?.persos).toEqual(expect.arrayContaining([
      expect.objectContaining({ initial: expect.objectContaining({ content: 'Première carte', move: { target: `page-a:bdc-carousel-1:card:${firstCardBdcId}:title` } }) }),
      expect.objectContaining({ initial: expect.objectContaining({ content: 'Légende de l’image', move: { target: 'page-a:bdc-carousel-1:card:bdc-card-2:caption' } }) }),
      expect.objectContaining({ initial: expect.objectContaining({ move: { target: `page-a:bdc-carousel-1:carousel:capsule` }, className: expect.stringContaining('elce-carousel-view--image-right') }) }),
    ]))
    expect(carouselStory?.persos.find((perso) => perso.id === 'card-bdc-card-2-media-media-carousel-image')).toMatchObject({
      type: 'img',
      initial: { src: 'blob:carousel-image', move: { target: 'page-a:bdc-carousel-1:card:bdc-card-2:image' } },
    })
    expect(carouselStory?.persos.find((perso) => perso.id === `card-${firstCardBdcId}-media-media-carousel-image`)).toMatchObject({
      type: 'img',
      initial: { src: 'blob:carousel-image', move: { target: `page-a:bdc-carousel-1:card:${firstCardBdcId}:image` } },
    })
    expect(carouselStory?.persos.some((perso) => perso.id === 'page-a-bdc-carousel-1-viewport-expansion-host')).toBe(true)
    expect(build.styleSheets[0]).toContain('ac-grid-carousel')
    expect(codplay.build({ scene: build.sceneDoc }).ok).toBe(true)
    codplay.destroy()
  })

  it('uses an 800 ms fade for Carousel Card entry and exit actions', () => {
    const carouselService = new ElceCarouselService()
    let documentModel = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createCarouselBdcCommand('bdc-carousel-fade', 'page-a', 1),
    )
    documentModel = applyDocumentCommand(documentModel, createCardBdcCommand(
      'bdc-carousel-fade-card-2', 'bdc-carousel-fade', 1, DEFAULT_PRESET_ID.TEXT_SHORT,
    ))
    const carousel = documentModel.bdcs.find((bdc) => bdc.id === 'bdc-carousel-fade')!.carousel!
    documentModel = applyDocumentCommand(documentModel, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-carousel-fade',
      carousel: carouselService.setTransition(carousel, CAROUSEL_TRANSITION.FADE),
    })
    const build = buildFluxSceneForTest(documentModel.pages[0]!, documentModel.bdcs)
    const cardPerso = build.sceneDoc.stories['page-a-bdc-carousel-fade']?.persos
      .find((perso) => perso.id.endsWith('-card-bdc-carousel-fade-card-2'))

    expect(cardPerso?.actions).toMatchObject({
      'page-a:bdc-carousel-fade:card:bdc-carousel-fade-card-2:selected': {
        style: { opacity: { from: 0, to: 1, duration: 800 } },
      },
      'page-a:bdc-carousel-fade:card:bdc-carousel-fade-card-2:unselected': {
        style: { opacity: { to: 0, duration: 800 } },
      },
    })
  })

  it('keeps hidden Card media and content when a layout changes', () => {
    const initial = learningDocumentService.createInitialDocument()
    const withMedia = applyDocumentCommand(initial, {
      type: 'media.add',
      media: { id: 'media-hidden-image',  name: 'hidden.png', mimeType: 'image/png', size: 10, caption: '' },
    })
    const withCarousel = applyDocumentCommand(withMedia, createCarouselBdcCommand('bdc-hidden-media', 'page-a', 1))
    let carousel = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-hidden-media')!.carousel!
    const cardBdcId = carousel.cards[0]!.bdcId
    let textOnlyDocument = applyDocumentCommand(withCarousel, { type: 'bdc.card.layout.set', bdcId: cardBdcId, layoutId: DEFAULT_PRESET_ID.PHOTO })
    textOnlyDocument = applyDocumentCommand(textOnlyDocument, { type: 'bdc.card.media.set', bdcId: cardBdcId, mediaId: 'media-hidden-image' })
    const card = textOnlyDocument.bdcs.find((bdc) => bdc.id === cardBdcId)!.card!
    textOnlyDocument = applyDocumentCommand(textOnlyDocument, {
      type: 'bdc.card.update',
      bdcId: cardBdcId,
      card: { ...card, title: 'Titre gardé', message: 'Message gardé', caption: 'Légende gardée' },
    })
    textOnlyDocument = applyDocumentCommand(textOnlyDocument, { type: 'bdc.card.layout.set', bdcId: cardBdcId, layoutId: DEFAULT_PRESET_ID.TEXT_SHORT })
    const hiddenBuild = buildFluxSceneForTest(textOnlyDocument.pages[0]!, textOnlyDocument.bdcs, {
      mediaSources: { 'media-hidden-image': 'blob:hidden-image' },
      mediaTypes: { 'media-hidden-image': MEDIA_TYPE.IMAGE },
    })
    const hiddenStory = hiddenBuild.sceneDoc.stories['page-a-bdc-hidden-media']
    expect(textOnlyDocument.bdcs.find((bdc) => bdc.id === cardBdcId)).toMatchObject({
      presetId: DEFAULT_PRESET_ID.TEXT_SHORT,
      card: { mediaId: 'media-hidden-image', title: 'Titre gardé', message: 'Message gardé', caption: 'Légende gardée' },
    })
    expect(hiddenStory).toBeDefined()
    expect(hiddenBuild.sceneDoc.stories['page-a-page']?.persos.some((perso) => perso.id.includes('media-hidden-image'))).toBe(false)

    const textImageDocument = applyDocumentCommand(textOnlyDocument, { type: 'bdc.card.layout.set', bdcId: cardBdcId, layoutId: DEFAULT_PRESET_ID.TEXT_IMAGE })
    const restoredBuild = buildFluxSceneForTest(textImageDocument.pages[0]!, textImageDocument.bdcs, {
      mediaSources: { 'media-hidden-image': 'blob:hidden-image' },
      mediaTypes: { 'media-hidden-image': MEDIA_TYPE.IMAGE },
    })
    const restoredStory = restoredBuild.sceneDoc.stories['page-a-bdc-hidden-media']
    expect(restoredStory?.persos).toEqual(expect.arrayContaining([
      expect.objectContaining({ initial: expect.objectContaining({ content: 'Titre gardé' }) }),
    ]))
    expect(restoredStory?.persos).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: `card-${cardBdcId}-media-media-hidden-image`, type: 'img' }),
    ]))

    const codplay = new CodPlay({
      pauseOnDocumentHidden: false,
      engine: {
        idle: false,
      },
    })
    expect(codplay.build({ scene: restoredBuild.sceneDoc }).ok).toBe(true)
    codplay.destroy()
  })

  it('hands ten additional automatic passes to the Carousel runtime with one start eventime', () => {
    const initial = learningDocumentService.createInitialDocument()
    const withCarousel = applyDocumentCommand(initial, createCarouselBdcCommand('bdc-repeat-10', 'page-a', 1))
    const carousel = withCarousel.bdcs.find((bdc) => bdc.id === 'bdc-repeat-10')!.carousel!
    const firstCardBdcId = carousel.cards[0]!.bdcId
    const withSecondCard = applyDocumentCommand(withCarousel, createCardBdcCommand(
      'bdc-repeat-10-card-2', 'bdc-repeat-10', 1, DEFAULT_PRESET_ID.TEXT_SHORT,
    ))
    const updatedCarousel = withSecondCard.bdcs.find((bdc) => bdc.id === 'bdc-repeat-10')!.carousel!
    const automaticCarousel = {
      ...updatedCarousel,
      playbackMode: CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
      defaultViewDurationMs: 1000,
      repeatCount: 10,
    }
    const documentModel = applyDocumentCommand(withSecondCard, {
      type: 'bdc.carousel.update',
      bdcId: 'bdc-repeat-10',
      carousel: automaticCarousel,
    })
    const scene = buildFluxSceneForTest(documentModel.pages[0]!, documentModel.bdcs).sceneDoc
    const story = scene.stories['page-a-bdc-repeat-10']

    expect(automaticCarousel.repeatCount).toBe(10)
    expect(story?.eventimes).toEqual([expect.objectContaining({ name: ELCE_CAROUSEL_AUTO_START_EVENT, startAt: 0 })])
    expect(story?.state?.[ELCE_CAROUSEL_RUNTIME_KEY]).toMatchObject({
      automatic: true,
      repeatCount: 10,
      cardIds: [firstCardBdcId, 'bdc-repeat-10-card-2'],
      views: [expect.objectContaining({ durationMs: 1000 }), expect.objectContaining({ durationMs: 1000 })],
    })
  })

  it('projects one Result BDC with success and failure persos through CodPlay', () => {
    const initial = learningDocumentService.createInitialDocument()
    const withChapter = applyDocumentCommand(initial, createChapterCommand(unitReaderOf(initial),
      'Évaluation de test',
      CHAPTER_TYPE.EVALUATION,
    ))
    const chapter = withChapter.chapters.at(-1)!
    const pageCommand = createDefaultPageCommand(unitReaderOf(withChapter),
      { kind: PAGE_LOCATION.CHAPTER, chapterId: chapter.id },
      'Page Évaluation',
      PAGE_TYPE.FLUX,
    )
    let withResult = applyDocumentCommand(withChapter, pageCommand)
    withResult = applyDocumentCommand(withResult, createEvaluationResultBdcCommand(
      'bdc-result-1', pageCommand.pageId, 1,
    ))
    const emptyPage = withResult.pages.find((candidate) => candidate.id === pageCommand.pageId)!
    const emptyBuild = buildFluxSceneForTest(emptyPage, withResult.bdcs, {
      buildAdditionalBdc: createLearningAdditionalBdcBuilder(
        withResult,
        emptyPage,
        withResult.bdcs,
        createLearningSceneBuilders().cardBdcSceneBuilder,
      ),
    })
    const emptySuccessStory = emptyBuild.sceneDoc.stories[`${pageCommand.pageId}-bdc-result-1-success`]
    const emptyFailureStory = emptyBuild.sceneDoc.stories[`${pageCommand.pageId}-bdc-result-1-failure`]
    expect(emptySuccessStory?.persos.some((perso) => perso.id.endsWith('-message'))).toBe(false)
    expect(emptyFailureStory?.persos.some((perso) => perso.id.endsWith('-message'))).toBe(false)
    const defaultResult = withResult.bdcs.find((bdc) => bdc.id === 'bdc-result-1')!.evaluationResult!
    const configuredResult = applyDocumentCommand(withResult, {
      type: 'bdc.evaluation-result.update',
      bdcId: 'bdc-result-1',
      evaluationResult: {
        success: {
          ...defaultResult.success,
          action: { type: EVALUATION_RESULT_ACTION.REPLAY, label: 'Relire les réponses' },
        },
        failure: {
          ...defaultResult.failure,
          action: { type: EVALUATION_RESULT_ACTION.RETRY, label: 'Recommencer l’évaluation' },
        },
      },
    })
    const configured = [
      { cardBdcId: defaultResult.success.cardBdcId, message: 'Bravo !' },
      { cardBdcId: defaultResult.failure.cardBdcId, message: 'À reprendre.' },
    ].reduce((document, { cardBdcId, message }) => {
      const card = document.bdcs.find((bdc) => bdc.id === cardBdcId)!.card!
      return applyDocumentCommand(document, { type: 'bdc.card.update', bdcId: cardBdcId, card: { ...card, message } })
    }, configuredResult)
    const page = configured.pages.find((candidate) => candidate.id === pageCommand.pageId)!
    const build = buildFluxSceneForTest(page, configured.bdcs, {
      buildAdditionalBdc: createLearningAdditionalBdcBuilder(
        configured,
        page,
        configured.bdcs,
        createLearningSceneBuilders().cardBdcSceneBuilder,
      ),
    })
    const successStory = build.sceneDoc.stories[`${page.id}-bdc-result-1-success`]
    const failureStory = build.sceneDoc.stories[`${page.id}-bdc-result-1-failure`]
    const pageStory = build.sceneDoc.stories[`${page.id}-page`]
    const successPersos = successStory?.persos ?? []
    const failurePersos = failureStory?.persos ?? []
    const successLayout = successPersos[0]
    const failureLayout = failurePersos[0]
    const articleInitial = pageStory?.persos.find((perso) => perso.id === `${page.id}-article`)?.initial
    const articleMarkup = articleInitial !== undefined && 'markup' in articleInitial ? String(articleInitial.markup) : ''
    const mountPartId = `${page.id}:bdc-result-1:evaluation-result`
    const mountMarker = `<!-- data-part="${mountPartId}" -->`
    const successCardId = defaultResult.success.cardBdcId
    const failureCardId = defaultResult.failure.cardBdcId
    const successAction = successPersos.find((perso) => perso.id.endsWith('-action'))
    const failureAction = failurePersos.find((perso) => perso.id.endsWith('-action'))
    const codplay = new CodPlay({
      pauseOnDocumentHidden: false,
      engine: {
        idle: false,
      },
    })

    expect(successPersos.map((perso) => perso.id)).toEqual([
      'bdc-result-1-success-result-card',
      `${page.id}:${successCardId}-card-${successCardId}-overline`,
      `${page.id}:${successCardId}-card-${successCardId}-message`,
      `${page.id}-bdc-result-1-card-${successCardId}-action`,
    ])
    expect(failurePersos.map((perso) => perso.id)).toEqual([
      'bdc-result-1-failure-result-card',
      `${page.id}:${failureCardId}-card-${failureCardId}-overline`,
      `${page.id}:${failureCardId}-card-${failureCardId}-message`,
      `${page.id}-bdc-result-1-card-${failureCardId}-action`,
    ])
    expect(successLayout?.initial).toMatchObject({
      move: '@off',
      markup: expect.stringContaining('elce-evaluation-result--success'),
    })
    expect(successLayout?.actions).toEqual({
      [ELCE_EVENTS.EVALUATION_RESULT_SUCCESS]: { move: { target: mountPartId } },
      [ELCE_EVENTS.EVALUATION_RESULT_FAILURE]: { move: '@off' },
    })
    expect(failureLayout?.initial).toMatchObject({
      move: '@off',
      markup: expect.stringContaining('elce-evaluation-result--failure'),
    })
    expect(failureLayout?.actions).toEqual({
      [ELCE_EVENTS.EVALUATION_RESULT_SUCCESS]: { move: '@off' },
      [ELCE_EVENTS.EVALUATION_RESULT_FAILURE]: { move: { target: mountPartId } },
    })
    expect(articleMarkup.split(mountMarker)).toHaveLength(2)
    expect(articleMarkup).not.toContain('elce-card--evaluation-result')
    expect(successAction?.emit?.click).toMatchObject({
      event: {
        name: ELCE_EVENTS.EVALUATION_RESULT_REPLAY,
        data: { branch: EVALUATION_RESULT_BRANCH.SUCCESS, action: EVALUATION_RESULT_ACTION.REPLAY },
      },
    })
    expect(failureAction?.emit?.click).toMatchObject({
      event: {
        name: ELCE_EVENTS.EVALUATION_RESULT_RETRY,
        data: { branch: EVALUATION_RESULT_BRANCH.FAILURE, action: EVALUATION_RESULT_ACTION.RETRY },
      },
    })
    expect(codplay.build({ scene: build.sceneDoc }).ok).toBe(true)
    codplay.destroy()
  })
})

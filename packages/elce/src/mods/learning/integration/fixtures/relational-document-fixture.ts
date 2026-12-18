import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../../learning-definition'
import { CAROUSEL_TRANSITION } from '../../../../resources/revelation/revelation-config'
import { CHAPTER_TYPE } from '../../organization/learning-organization-config'
import { EVALUATION_RESULT_ACTION, EVALUATION_RETRY_SCOPE } from '../../evaluation/learning-evaluation-config'
import { PAGE_LOCATION } from '../../organization/learning-page-placement'
import { STATISTICAL_GRAPH_RENDERING } from '../../../../resources/bdcs/statistical-graph/statistical-graph-config'
import { BDC_LOCATION } from '../../../../core/document/content-location'
import { assertDocumentInvariants, createStatisticalGraphCarouselBdcCommand } from '../../../../domain/commands/document-commands'
import { learningDocumentService } from '../../document/learning-document-service'
import type { LearningDocument } from '../../document/learning-document'
import type { LearningDocumentCommand } from '../../commands/learning-document-command-types'

/** Applies one command to a document; the fixture is built through it so a caller can record each step. */
export type ApplyDocumentCommand = (document: LearningDocument, command: LearningDocumentCommand) => LearningDocument

/** Builds a v6 fixture that exercises independent ordering and nested placements. */
export function buildRelationalFixture(applyDocumentCommand: ApplyDocumentCommand): LearningDocument {
  let document = learningDocumentService.createInitialDocument()
  document = applyDocumentCommand(document, {
    type: 'chapter.create',
    chapterId: 'chapter-evaluation',
    name: 'Évaluation',
    chapterType: CHAPTER_TYPE.EVALUATION,
  })
  document = applyDocumentCommand(document, {
    type: 'chapter.evaluation.settings.update',
    chapterId: 'chapter-evaluation',
    attemptLimit: 3,
    retryScope: EVALUATION_RETRY_SCOPE.INCORRECT_QUESTIONS,
  })
  document = applyDocumentCommand(document, {
    type: 'page.create',
    pageId: 'page-quiz',
    bdcId: 'bdc-question',
    defaultBdcType: BDC_TYPE.QUESTION,
    placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-evaluation' },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.create',
    bdcId: 'bdc-result',
    bdcType: BDC_TYPE.EVALUATION_RESULT,
    presetId: DEFAULT_PRESET_ID.EVALUATION_RESULT,
    placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-quiz' },
  })
  const resultContent = document.bdcs.find((bdc) => bdc.id === 'bdc-result')!.evaluationResult!
  document = applyDocumentCommand(document, {
    type: 'bdc.evaluation-result.update',
    bdcId: 'bdc-result',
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
  document = applyDocumentCommand(document, {
    type: 'page.create',
    pageId: 'page-diapo',
    bdcId: 'bdc-carousel',
    initialCardBdcId: 'bdc-card-photo',
    pageType: PAGE_TYPE.DIAPO,
    placement: { kind: PAGE_LOCATION.SCENARIO, index: 1 },
  })
  document = applyDocumentCommand(document, {
    type: 'page.create',
    pageId: 'page-catalog',
    bdcId: 'bdc-catalog-section',
    placement: { kind: PAGE_LOCATION.CATALOG },
  })
  document = applyDocumentCommand(document, {
    type: 'media.add',
    media: { id: 'media-image', name: 'photo.webp', mimeType: 'image/webp', size: 123, caption: '' },
  })
  document = applyDocumentCommand(document, {
    type: 'media.add',
    media: { id: 'media-video', name: 'clip.mp4', mimeType: 'video/mp4', size: 456, caption: 'Voix' },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.card.layout.set',
    bdcId: 'bdc-card-photo',
    layoutId: DEFAULT_PRESET_ID.PHOTO,
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.card.media.set',
    bdcId: 'bdc-card-photo',
    mediaId: 'media-image',
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.create',
    bdcId: 'bdc-card-message',
    bdcType: BDC_TYPE.CARD,
    presetId: DEFAULT_PRESET_ID.TEXT_IMAGE,
    placement: { kind: BDC_LOCATION.PARENT, parentBdcId: 'bdc-carousel' },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.card.media.set',
    bdcId: 'bdc-card-message',
    mediaId: 'media-image',
  })
  document = applyDocumentCommand(document, createStatisticalGraphCarouselBdcCommand(
    'bdc-statistical-graph',
    'bdc-carousel',
    2,
  ))
  const graphContent = document.bdcs.find((bdc) => bdc.id === 'bdc-statistical-graph')?.statisticalGraph
  if (graphContent == null) throw new Error('Le BDC Graphe de test doit avoir son contenu par défaut.')
  document = applyDocumentCommand(document, {
    type: 'bdc.statistical-graph.update',
    bdcId: 'bdc-statistical-graph',
    statisticalGraph: {
      ...graphContent,
      rendering: STATISTICAL_GRAPH_RENDERING.LINE,
      columnLabelsEnabled: false,
      rowLabelsEnabled: true,
      overline: '2026',
      title: 'Population',
      editorialText: 'Source locale',
      categories: [{ ...graphContent.categories[0]!, label: 'Nord' }],
      series: [{ ...graphContent.series[0]!, label: 'Habitants' }],
      values: [{
        categoryId: graphContent.categories[0]!.id,
        seriesId: graphContent.series[0]!.id,
        value: 1250.5,
      }],
    },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.question.media.set',
    bdcId: 'bdc-question',
    mediaId: 'media-video',
  })
  const carousel = document.bdcs.find((bdc) => bdc.id === 'bdc-carousel')!.carousel!
  document = applyDocumentCommand(document, {
    type: 'bdc.carousel.update',
    bdcId: 'bdc-carousel',
    carousel: {
      ...carousel,
      revelation: { intro: CAROUSEL_TRANSITION.FADE, outro: CAROUSEL_TRANSITION.SWIPE_RIGHT },
      cards: carousel.cards.map((entry, index) => index === 0
        ? {
          ...entry,
          durationMs: 2500,
          introTransitionRef: CAROUSEL_TRANSITION.SWIPE_LEFT,
          outroTransitionRef: CAROUSEL_TRANSITION.FADE,
        }
        : entry),
    },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.section.revelation.update',
    bdcId: 'bdc-section-1',
    revelation: { intro: CAROUSEL_TRANSITION.ZOOM, outro: null },
  })
  document = applyDocumentCommand(document, {
    type: 'document.revelation.update',
    revelationDefaults: { intro: CAROUSEL_TRANSITION.FADE, outro: CAROUSEL_TRANSITION.SWIPE_RIGHT },
  })

  assertDocumentInvariants(document)
  return document
}

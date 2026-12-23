import { createStableId } from '../../../core/document/stable-id'
import { ElceQuestionService } from '../../../resources/bdcs/question/domain/question-service'
import { QUESTION_BDC_TYPE, QUESTION_PRESET_ID } from '../../../resources/bdcs/question/question-config'
import { ElceCardService } from '../../../resources/bdcs/card/domain/card-service'
import { CARD_BDC_TYPE, CARD_PRESET_ID } from '../../../resources/bdcs/card/card-config'
import type { QuizHuntDocument } from './quiz-hunt-document-types'

/** Creates Quiz Hunt's initial authoring document and project identity. */
export class QuizHuntDocumentService {
  private readonly questions = new ElceQuestionService()
  private readonly cards = new ElceCardService()

  /** Creates the root summary and the two game banks. */
  public createInitialDocument(id = createStableId('quiz-hunt'), name = 'Quiz Hunt'): QuizHuntDocument {
    const summaryId = createStableId('summary')
    const questionsId = createStableId('questions')
    const finalsId = createStableId('finals')
    const initialQuestionPageId = createStableId('page')
    const initialQuestionBdcId = createStableId('bdc')
    const successCardBdcId = createStableId('bdc')
    const failureCardBdcId = createStableId('bdc')
    return {
      id,
      name,
      pages: [
        { id: summaryId, name: 'Sommaire', type: 'summary', chapterId: null, bdcIds: [], colorId: null, mandatory: false },
        { id: initialQuestionPageId, name: 'Question 1', type: 'flux', chapterId: questionsId, bdcIds: [initialQuestionBdcId], colorId: null, mandatory: false },
      ],
      chapters: [
        { id: questionsId, name: 'Questions', type: 'questions', pageIds: [initialQuestionPageId] },
        { id: finalsId, name: 'Finales', type: 'finals', pageIds: [] },
      ],
      scenarioEntries: [
        { kind: 'page', pageId: summaryId },
        { kind: 'chapter', chapterId: questionsId },
        { kind: 'chapter', chapterId: finalsId },
      ],
      bdcs: [
        {
          id: initialQuestionBdcId,
          type: QUESTION_BDC_TYPE,
          presetId: QUESTION_PRESET_ID,
          pageId: initialQuestionPageId,
          parentBdcId: null,
          section: null,
          question: this.questions.createDefault(),
        },
        {
          id: successCardBdcId,
          type: CARD_BDC_TYPE,
          presetId: CARD_PRESET_ID.TEXT_SHORT,
          pageId: null,
          parentBdcId: null,
          section: null,
          question: null,
          card: {
            ...this.cards.createDefault(),
            title: 'Bravo !',
            message: 'Vous avez remporté la partie.',
          },
        },
        {
          id: failureCardBdcId,
          type: CARD_BDC_TYPE,
          presetId: CARD_PRESET_ID.TEXT_SHORT,
          pageId: null,
          parentBdcId: null,
          section: null,
          question: null,
          card: {
            ...this.cards.createDefault(),
            title: 'Partie terminée',
            message: 'Vous pouvez recommencer pour tenter de gagner, ou revenir au sommaire.',
          },
        },
      ],
      medias: [],
      catalogPageIds: [],
      catalogBdcIds: [successCardBdcId, failureCardBdcId],
      settings: {
        groups: [
          { id: createStableId('color'), name: 'Rouge', color: '#d44b50' },
          { id: createStableId('color'), name: 'Bleu', color: '#3978bb' },
          { id: createStableId('color'), name: 'Vert', color: '#37886b' },
          { id: createStableId('color'), name: 'Jaune', color: '#c99826' },
        ],
        successCardBdcId,
        failureCardBdcId,
        seed: 1,
        random: true,
        timeBudgetMs: 180_000,
        clueDelayMs: 3_000,
        feedbackDelayMs: 2_000,
        extraEnabled: true,
        extraTriggerPageId: null,
        authoringGridDebug: false,
      },
    }
  }

  /** Applies a project identity while preserving every authored Quiz Hunt value. */
  public withProjectIdentity(document: QuizHuntDocument, id: string, name: string): QuizHuntDocument {
    return { ...document, id, name }
  }

  /** Creates a project with its supplied name or the next available default name. */
  public createProjectDocument(projects: readonly Readonly<{ name: string }>[], requestedName?: string): QuizHuntDocument {
    if (requestedName !== undefined) {
      const name = requestedName.trim()
      if (name.length === 0) throw new Error('Le nom du document ne peut pas être vide.')
      return this.withProjectIdentity(this.createInitialDocument(), createStableId('quiz-hunt'), name)
    }
    const usedNames = new Set(projects.map((project) => project.name))
    let index = 1
    while (usedNames.has(`Quiz Hunt ${index}`)) index += 1
    return this.withProjectIdentity(this.createInitialDocument(), createStableId('quiz-hunt'), `Quiz Hunt ${index}`)
  }

  /** Rewrites duplicate media references on one Quiz Hunt BDC. */
  public rebaseBdcMedia(
    bdc: QuizHuntDocument['bdcs'][number],
    canonicalMediaId: string,
    duplicateMediaIds: ReadonlySet<string>,
  ): QuizHuntDocument['bdcs'][number] {
    if (bdc.question?.mediaId !== null && bdc.question?.mediaId !== undefined && duplicateMediaIds.has(bdc.question.mediaId)) {
      return { ...bdc, question: { ...bdc.question, mediaId: canonicalMediaId } }
    }
    if (bdc.card?.mediaId !== null && bdc.card?.mediaId !== undefined && duplicateMediaIds.has(bdc.card.mediaId)) {
      return { ...bdc, card: { ...bdc.card, mediaId: canonicalMediaId } }
    }
    return bdc
  }
}

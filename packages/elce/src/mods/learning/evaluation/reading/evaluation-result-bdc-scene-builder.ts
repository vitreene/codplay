import type { StoryDoc } from 'codplay/scene/types'
import { appendClassToMarkupElement } from '../../../../builders/scene-style/scene-style-classes'
import type { AppearanceClassNamesByTarget } from '../../../../builders/scene-style/appearance-class-names'
import type { ResourceInlineTextSceneFeature } from '../../../../resources/document/resource-inline-text-feature'
import { ElceCardBdcSceneBuilder } from '../../../../resources/bdcs/card/reading/card-bdc-scene-builder'
import { CARD_BDC_TYPE } from '../../../../resources/bdcs/card/card-config'
import { ELCE_EVENTS } from '../../reading/learning-reading-events'
import {
  EVALUATION_RESULT_ACTION,
  EVALUATION_RESULT_BRANCH,
} from '../learning-evaluation-config'
import type { EvaluationResultAction, EvaluationResultBranch } from '../learning-evaluation-config'
import type { EvaluationResultBranchContent } from '../domain/learning-evaluation-result-types'
import type { LearningBdc, LearningPage } from '../../document/learning-document-types'
import type { LearningInlineTextSceneFeature } from '../../inline-text/learning-inline-text-scene'

export type EvaluationResultBdcSceneBuild = Readonly<{
  readonly mountPartId: string
  readonly mountMarkup: string
  readonly stories: readonly StoryDoc<string>[]
}>

/** Builds one story per outcome from the Result BDC's real Card children. */
export function buildEvaluationResultBdcScene(
  page: LearningPage,
  bdc: LearningBdc,
  bdcs: readonly LearningBdc[],
  cardBdcSceneBuilder: ElceCardBdcSceneBuilder,
  appearanceClassNamesByTarget?: AppearanceClassNamesByTarget,
  inlineTextSceneFeature?: LearningInlineTextSceneFeature,
): EvaluationResultBdcSceneBuild {
  if (bdc.evaluationResult == null) throw new Error(`Le bdc Résultat ${bdc.id} n’a pas de contenu.`)
  const prefix = `${page.id}:${bdc.id}`
  const mountPartId = `${prefix}:evaluation-result`
  const result = bdc.evaluationResult

  return {
    mountPartId,
    mountMarkup: `<!-- data-part="${mountPartId}" -->`,
    stories: [
      createEvaluationResultBranchStory(page, bdc, bdcs, cardBdcSceneBuilder, mountPartId, EVALUATION_RESULT_BRANCH.SUCCESS, result.success, prefix, appearanceClassNamesByTarget, inlineTextSceneFeature),
      createEvaluationResultBranchStory(page, bdc, bdcs, cardBdcSceneBuilder, mountPartId, EVALUATION_RESULT_BRANCH.FAILURE, result.failure, prefix, appearanceClassNamesByTarget, inlineTextSceneFeature),
    ].flatMap((story) => story === null ? [] : [story]),
  }
}

/** Builds one referenced Card BDC as an initially detached branch story. */
function createEvaluationResultBranchStory(
  page: LearningPage,
  resultBdc: LearningBdc,
  bdcs: readonly LearningBdc[],
  cardBdcSceneBuilder: ElceCardBdcSceneBuilder,
  mountPartId: string,
  branch: EvaluationResultBranch,
  content: EvaluationResultBranchContent,
  prefix: string,
  appearanceClassNamesByTarget?: AppearanceClassNamesByTarget,
  inlineTextSceneFeature?: LearningInlineTextSceneFeature,
): StoryDoc<string> | null {
  const cardBdc = bdcs.find((candidate) => candidate.id === content.cardBdcId)
  if (cardBdc === undefined) return null
  if (cardBdc.type !== CARD_BDC_TYPE || cardBdc.card == null) {
    throw new Error(`La Carte enfant ${content.cardBdcId} de la branche ${branch} est absente ou incomplète.`)
  }
  const branchPrefix = `${prefix}:${branch}`
  const branchInlineTextFeature = inlineTextSceneFeature === undefined
    ? undefined
    : {
      build: (document, idPrefix, options) => idPrefix.endsWith(':message')
        ? inlineTextSceneFeature.buildEvaluationResultMessage(document, idPrefix, branch)
        : inlineTextSceneFeature.build(document, idPrefix, options),
      projectSectionLinks: (markup, nodes, sectionBdcId, options) =>
        inlineTextSceneFeature.projectSectionLinks(markup, nodes, sectionBdcId, options),
    } satisfies ResourceInlineTextSceneFeature
  const actionButton = content.action === null
    ? undefined
    : {
      label: content.action.label,
      eventName: actionEventName(content.action.type),
      eventData: {
        pageId: page.id,
        chapterId: page.chapterId,
        bdcId: resultBdc.id,
        branch,
        action: content.action.type,
        prefix: branchPrefix,
      },
    }
  const cardBuild = cardBdcSceneBuilder.build({
    pageId: page.id,
    containerBdcId: resultBdc.id,
    bdc: cardBdc,
    mediaSources: {},
    mediaTypes: {},
    appearanceClassNamesByTarget,
    inlineTextSceneFeature: branchInlineTextFeature,
    ...(actionButton === undefined ? {} : { actionButton }),
  })
  const cardRootId = `${page.id}-${resultBdc.id}-card-${cardBdc.id}`
  // The mount classes join the Card root classes in the markup: a perso `className` string would replace them.
  const branchClassName = `elce-evaluation-result-branch-root elce-evaluation-result-branch-root--${branch} elce-evaluation-result--${branch}`
  const eventMoves = Object.fromEntries(Object.values(EVALUATION_RESULT_BRANCH).map((eventBranch) => [
    branchEventName(eventBranch),
    { move: eventBranch === branch ? { target: mountPartId } : '@off' },
  ]))

  return {
    id: `${page.id}-${resultBdc.id}-${branch}`,
    persos: [
      {
        id: `${resultBdc.id}-${branch}-result-card`,
        type: 'layout',
        initial: {
          move: '@off',
          markup: appendClassToMarkupElement(cardBuild.markup, cardRootId, branchClassName),
        },
        actions: eventMoves,
      },
      ...cardBuild.contentPersos,
    ],
  }
}

/** Maps the selected Result action to its established public event name. */
function actionEventName(action: EvaluationResultAction): string {
  if (action === EVALUATION_RESULT_ACTION.RETRY) return ELCE_EVENTS.EVALUATION_RESULT_RETRY
  if (action === EVALUATION_RESULT_ACTION.REPLAY) return ELCE_EVENTS.EVALUATION_RESULT_REPLAY
  return ELCE_EVENTS.EVALUATION_RESULT_ACTION
}

/** Names the page event that mounts one outcome branch. */
function branchEventName(branch: EvaluationResultBranch): string {
  return branch === EVALUATION_RESULT_BRANCH.SUCCESS
    ? ELCE_EVENTS.EVALUATION_RESULT_SUCCESS
    : ELCE_EVENTS.EVALUATION_RESULT_FAILURE
}

import { DIAPO_PAGE_TYPE } from '../../../../resources/pages/diapo/diapo-config'
import type { BuildAdditionalBdc } from '../../../../resources/pages/additional-bdc-types'
import type { AppearanceClassNamesByTarget } from '../../../../builders/scene-style/appearance-class-names'
import { buildEvaluationResultBdcScene } from './evaluation-result-bdc-scene-builder'
import { EVALUATION_RESULT_BDC_TYPE } from '../learning-evaluation-config'
import { CHAPTER_TYPE } from '../../organization/learning-organization-config'
import type { LearningBdc, LearningPage } from '../../document/learning-document-types'
import type { LearningReadingOrganization } from '../../reading/learning-reading-organization'
import type { ElceCardBdcSceneBuilder } from '../../../../resources/bdcs/card/reading/card-bdc-scene-builder'
import type { LearningInlineTextSceneFeature } from '../../inline-text/learning-inline-text-scene'
import { SUMMARY_BDC_TYPE } from '../../../../resources/bdcs/summary/summary-config'
import { buildSummaryBdcScene } from '../../organization/reading/learning-summary-scene-builder'
import { appearanceClassNameForBdc } from '../../../../builders/scene-style/appearance-class-names'

/** Builds the Learning Result contribution for shared page-format builders. */
export function createLearningAdditionalBdcBuilder(
  document: LearningReadingOrganization,
  page: LearningPage,
  bdcs: readonly LearningBdc[],
  cardBdcSceneBuilder: ElceCardBdcSceneBuilder,
  appearanceClassNamesByTarget?: AppearanceClassNamesByTarget,
  inlineTextSceneFeature?: LearningInlineTextSceneFeature,
): BuildAdditionalBdc {
  return (_contentPage, resourceBdc) => {
    const bdc = bdcs.find((candidate) => candidate.id === resourceBdc.id)
    if (resourceBdc.type === SUMMARY_BDC_TYPE) {
      if (bdc?.type !== SUMMARY_BDC_TYPE) {
        throw new Error(`Le BDC Sommaire ${resourceBdc.id} est incomplet dans le document Learning.`)
      }
      return buildSummaryBdcScene(
        document,
        page,
        bdc.id,
        appearanceClassNameForBdc(bdc.id, appearanceClassNamesByTarget),
      )
    }
    if (resourceBdc.type !== EVALUATION_RESULT_BDC_TYPE) return null
    if (bdc?.evaluationResult == null) {
      throw new Error(`Le BDC Résultat ${resourceBdc.id} est incomplet dans le document Learning.`)
    }
    if (page.type === DIAPO_PAGE_TYPE) {
      const chapter = page.chapterId === null ? undefined : document.chapters.find((candidate) => candidate.id === page.chapterId)
      if (chapter?.type !== CHAPTER_TYPE.EVALUATION) {
        throw new Error(`Le BDC Résultat ${bdc.id} ne peut être projeté que dans une Diapo d’Évaluation.`)
      }
    }
    return buildEvaluationResultBdcScene(
      page,
      bdc,
      bdcs,
      cardBdcSceneBuilder,
      appearanceClassNamesByTarget,
      inlineTextSceneFeature,
    )
  }
}

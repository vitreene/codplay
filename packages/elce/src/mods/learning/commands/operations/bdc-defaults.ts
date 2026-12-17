import { BDC_TYPE } from '../../learning-definition'
import type { BdcType } from '../../learning-definition'
import { CAROUSEL_CONFIG } from '../../../../resources/bdcs/carousel/carousel-config'
import { createEmptyRichTextDocument } from '../../../../resources/bdcs/section/domain/section-service'
import type { CardContent } from '../../../../resources/bdcs/card/domain/card-types'
import type { StatisticalGraphContent } from '../../../../resources/bdcs/statistical-graph/domain/statistical-graph-types'
import type { LearningBdc } from '../../document/learning-document-types'
import type { BdcId } from '../../../../core/document/content-document-types'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import { fail } from './command-helpers'

/** Creates the default Section payload for a new text BDC. */
export function sectionForBdc(type: BdcType, bdcId: BdcId): LearningBdc['section'] {
  switch (type) {
    case BDC_TYPE.SECTION:
      return {
        title: '',
        markup: `<p id="${bdcId}-text"></p>`,
        content: createEmptyRichTextDocument(),
        revelation: { intro: null, outro: null },
      }
    default:
      return null
  }
}

/** Creates the configured authored Question value for a new Question BDC. */
export function questionForBdc(type: BdcType, resources: LearningCommandResourceServices): LearningBdc['question'] {
  switch (type) {
    case BDC_TYPE.QUESTION:
      return resources.questionService.createDefault()
    default:
      return null
  }
}

/** Creates the two empty outcome branches for a new result BDC. */
export function evaluationResultForBdc(
  type: BdcType,
  resources: LearningCommandResourceServices,
  resultCardBdcIds?: Readonly<{ success: BdcId; failure: BdcId }>,
): NonNullable<LearningBdc['evaluationResult']> | null {
  switch (type) {
    case BDC_TYPE.EVALUATION_RESULT:
      if (resultCardBdcIds === undefined) fail('Les identifiants des Cartes du BDC Résultat sont requis.')
      return resources.evaluationResultService.createDefault(resultCardBdcIds.success, resultCardBdcIds.failure)
    default:
      return null
  }
}

/** Creates all Card fields for a new Card BDC, regardless of its selected layout. */
export function cardForBdc(type: BdcType, resources: LearningCommandResourceServices): CardContent | null {
  switch (type) {
    case BDC_TYPE.CARD:
      return resources.cardService.createDefault(CAROUSEL_CONFIG.defaultImagePosition)
    default:
      return null
  }
}

/** Creates the default statistical graph data for its BDC type. */
export function statisticalGraphForBdc(type: BdcType, resources: LearningCommandResourceServices): StatisticalGraphContent | null {
  return type === BDC_TYPE.STATISTICAL_GRAPH ? resources.statisticalGraphService.createDefaultStatisticalGraphContent() : null
}

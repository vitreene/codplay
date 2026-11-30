import type { BdcId } from '../../../../core/document/content-document-types'
import type { EvaluationResultAction } from '../learning-evaluation-config'

export interface EvaluationResultButtonAction {
  readonly type: EvaluationResultAction
  readonly label: string
}

export interface EvaluationResultBranchContent {
  readonly cardBdcId: BdcId
  readonly action: EvaluationResultButtonAction | null
}

export interface EvaluationResultContent {
  readonly success: EvaluationResultBranchContent
  readonly failure: EvaluationResultBranchContent
}

import type { BdcId } from '../../../../core/document/content-document-types'
import type { EvaluationResultAction, EvaluationResultBranch } from '../learning-evaluation-config'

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

/** Supplies Result branch operations to the authoring view from Learning's facade. */
export interface EvaluationResultEditorActions {
  readonly actionsFor: (branch: EvaluationResultBranch) => readonly Readonly<{ value: EvaluationResultAction; label: string }>[]
  readonly actionLabelFor: (branch: EvaluationResultBranch, action: EvaluationResultAction) => string
  readonly updateBranch: (
    content: EvaluationResultContent,
    branch: EvaluationResultBranch,
    value: EvaluationResultBranchContent,
  ) => EvaluationResultContent
}

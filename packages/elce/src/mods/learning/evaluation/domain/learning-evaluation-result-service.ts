import {
  EVALUATION_RESULT_ACTION,
  EVALUATION_RESULT_BRANCH,
  EVALUATION_RESULT_CONFIG,
} from '../learning-evaluation-config'
import type {
  EvaluationResultAction,
  EvaluationResultBranch,
} from '../learning-evaluation-config'
import type { EvaluationResultBranchContent, EvaluationResultContent } from './learning-evaluation-result-types'
import type { BdcId } from '../../../../core/document/content-document-types'

/** Owns the outcome-card references and optional action for each result branch. */
export class ElceEvaluationResultService {
  /** Creates an empty result BDC linked to its two Card children. */
  public createDefault(successCardBdcId: BdcId, failureCardBdcId: BdcId): EvaluationResultContent {
    return {
      success: this.createBranch(successCardBdcId),
      failure: this.createBranch(failureCardBdcId),
    }
  }

  /** Validates branch Card references and their optional action configuration. */
  public assertValid(content: EvaluationResultContent): void {
    for (const branch of Object.values(EVALUATION_RESULT_BRANCH)) {
      const value = content[branch]
      if (typeof value.cardBdcId !== 'string' || value.cardBdcId.length === 0) {
        throw new Error(`La Carte de la branche ${branch} doit être référencée.`)
      }
      if (value.action === null) continue
      if (typeof value.action.label !== 'string') throw new Error(`Le libellé du bouton ${branch} doit être du texte.`)
      this.assertActionAllowed(branch, value.action.type)
    }
  }

  /** Replaces one outcome branch without changing the other. */
  public updateBranch(
    content: EvaluationResultContent,
    branch: EvaluationResultBranch,
    value: EvaluationResultBranchContent,
  ): EvaluationResultContent {
    const updated = { ...content, [branch]: value }
    this.assertValid(updated)
    return updated
  }

  /** Returns the author-facing option list for a result branch. */
  public actionsFor(branch: EvaluationResultBranch): readonly Readonly<{ value: EvaluationResultAction; label: string }>[] {
    return EVALUATION_RESULT_CONFIG[branch].actions
  }

  /** Returns the default button label paired with a configured branch action. */
  public actionLabelFor(branch: EvaluationResultBranch, action: EvaluationResultAction): string {
    const option = this.actionsFor(branch).find((candidate) => candidate.value === action)
    if (option === undefined) throw new Error(`Action inconnue pour la branche ${branch}.`)
    return option.label
  }

  /** Creates one branch that references its Card child and starts without an action. */
  private createBranch(cardBdcId: BdcId): EvaluationResultBranchContent {
    return { cardBdcId, action: null }
  }

  /** Rejects an action that does not match the configured outcome branch. */
  private assertActionAllowed(branch: EvaluationResultBranch, action: EvaluationResultAction | null): void {
    switch (action) {
      case null:
        return
      case EVALUATION_RESULT_ACTION.MENU:
        return
      case EVALUATION_RESULT_ACTION.REPLAY:
        switch (branch) {
          case EVALUATION_RESULT_BRANCH.SUCCESS:
            return
          case EVALUATION_RESULT_BRANCH.FAILURE:
            throw new Error('La relecture des réponses est réservée à la réussite de l’évaluation.')
        }
      case EVALUATION_RESULT_ACTION.RETRY:
        switch (branch) {
          case EVALUATION_RESULT_BRANCH.FAILURE:
            return
          case EVALUATION_RESULT_BRANCH.SUCCESS:
            throw new Error('La reprise est réservée à l’échec de l’évaluation.')
        }
      default:
        throw new Error(`Action inconnue pour la branche ${branch}.`)
    }
  }
}

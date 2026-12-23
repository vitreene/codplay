import {
  EVALUATION_RESULT_ACTION,
  EVALUATION_RESULT_BRANCH,
  EVALUATION_RESULT_CONFIG,
} from '../evaluation/learning-evaluation-config'
import type {
  EvaluationResultAction,
  EvaluationResultBranch,
} from '../evaluation/learning-evaluation-config'
import type { EvaluationResultContent, EvaluationResultEditorActions } from '../evaluation/domain/learning-evaluation-result-types'
import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'
import { on, type RemixNode } from 'remix/component'

import { renderAppearanceTrigger } from '../../../core/authoring/appearance-trigger'
import { renderRemixShortTextCardFields } from '../../../resources/bdcs/card/authoring/remix-card-editor-fields'
import type { CardContent, CardTextField } from '../../../resources/bdcs/card/domain/card-types'
import type { ResourceBdc } from '../../../resources/document/resource-document-types'
import type { LearningTextFieldFeature } from '../inline-text/learning-inline-text-field'

type ShortTextCardField = Exclude<CardTextField, 'caption'>

/** Renders both Result branches with their real Card BDC editor fields. */
export function renderRemixEvaluationResultEditor(
  bdcId: string,
  content: EvaluationResultContent,
  cards: Readonly<Record<EvaluationResultBranch, ResourceBdc>>,
  onChange: (content: EvaluationResultContent) => void,
  onCardTextChange: (cardBdcId: string, field: ShortTextCardField, value: CardContent[ShortTextCardField]) => void,
  onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void,
  textFieldFeature: LearningTextFieldFeature,
  summaryPageAvailable: boolean,
  resultActions: EvaluationResultEditorActions,
): RemixNode {
  return <section
    id={`elce-evaluation-result-editor-${bdcId}`}
    className="elce-evaluation-result-editor"
    aria-label="Résultat de l’évaluation"
  >
    {[
      <div
        id={`elce-evaluation-result-heading-${bdcId}`}
        className="elce-evaluation-result-editor__heading"
      >
        <span id={`elce-evaluation-result-title-${bdcId}`}>
          Résultat
        </span>
      </div>,
      ...Object.values(EVALUATION_RESULT_BRANCH).map((branch) => renderResultBranch(
        bdcId,
        branch,
        content,
        cards[branch],
        onChange,
        onCardTextChange,
        onOpenAppearanceTarget,
        textFieldFeature,
        summaryPageAvailable,
        resultActions,
      )),
    ]}
  </section>
}

/** Renders one actual Short Text Card and its Result-owned action settings. */
function renderResultBranch(
  resultBdcId: string,
  branch: EvaluationResultBranch,
  content: EvaluationResultContent,
  cardBdc: ResourceBdc,
  onChange: (content: EvaluationResultContent) => void,
  onCardTextChange: (cardBdcId: string, field: ShortTextCardField, value: CardContent[ShortTextCardField]) => void,
  onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void,
  textFieldFeature: LearningTextFieldFeature,
  summaryPageAvailable: boolean,
  resultActions: EvaluationResultEditorActions,
): RemixNode {
  const branchConfig = EVALUATION_RESULT_CONFIG[branch]
  const branchContent = content[branch]
  if (cardBdc.type !== 'card' || cardBdc.card == null || cardBdc.id !== branchContent.cardBdcId) {
    throw new Error(`La Carte enfant de la branche ${branch} est absente ou incomplète.`)
  }
  return <section
    key={branch}
    id={`elce-evaluation-result-branch-${resultBdcId}-${branch}`}
    className="elce-card-editor elce-evaluation-result-editor__branch"
    aria-label={`Carte de ${branchConfig.label.toLocaleLowerCase()}`}
  >
    <header
      id={`elce-evaluation-result-card-heading-${resultBdcId}-${branch}`}
      className="elce-card-editor__header"
    >
      <h3
        id={`elce-evaluation-result-card-title-${resultBdcId}-${branch}`}
        className="elce-card-editor__title"
      >
        {branchConfig.label}
      </h3>
      <div
        id={`elce-evaluation-result-card-header-actions-${resultBdcId}-${branch}`}
        className="elce-bdc-header-actions"
      >
        {renderAppearanceTrigger({
          id: `elce-evaluation-result-card-style-${cardBdc.id}`,
          target: { kind: 'bdc', bdcId: cardBdc.id },
          label: `Ouvrir le style de la carte ${branchConfig.label.toLocaleLowerCase()}`,
          onOpen: onOpenAppearanceTarget,
        })}
      </div>
    </header>
    {renderRemixShortTextCardFields({
      bdcId: cardBdc.id,
      card: cardBdc.card,
      idPrefix: `elce-evaluation-result-card-${branch}-${resultBdcId}`,
      textFieldFeature,
      onChangeText: (field, value) => onCardTextChange(cardBdc.id, field, value),
      renderMessageField: (options) => textFieldFeature.renderEvaluationResult(options),
    })}
    {renderActionSettings(resultBdcId, branch, branchContent.action, content, onChange, summaryPageAvailable, resultActions)}
  </section>
}

/** Renders branch action type and editable button label as part of its Card. */
function renderActionSettings(
  resultBdcId: string,
  branch: EvaluationResultBranch,
  action: EvaluationResultContent[EvaluationResultBranch]['action'],
  content: EvaluationResultContent,
  onChange: (content: EvaluationResultContent) => void,
  summaryPageAvailable: boolean,
  resultActions: EvaluationResultEditorActions,
): RemixNode {
  const branchConfig = EVALUATION_RESULT_CONFIG[branch]
  const selectedAction = action?.type ?? ''
  const unavailableMenuAction = !summaryPageAvailable && action?.type === EVALUATION_RESULT_ACTION.MENU
  return <div
    id={`elce-evaluation-result-action-fields-${resultBdcId}-${branch}`}
    className="elce-evaluation-result-editor__action"
  >
    <label
      id={`elce-evaluation-result-action-select-label-${resultBdcId}-${branch}`}
      className="elce-carousel-editor__setting"
    >
      <span id={`elce-evaluation-result-action-caption-${resultBdcId}-${branch}`}>
        {branchConfig.actionLabel}
      </span>
      <select
        id={`elce-evaluation-result-action-${resultBdcId}-${branch}`}
        aria-label={`${branchConfig.label} : ${branchConfig.actionLabel}`}
        mix={on<HTMLSelectElement, 'change'>('change', (event) => updateAction(content, branch, event.currentTarget.value, onChange, resultActions))}
      >
        {[
          <option
            id={`elce-evaluation-result-action-option-none-${resultBdcId}-${branch}`}
            key="none"
            value=""
            selected={selectedAction === ''}
          >
            Aucune action
          </option>,
          ...(unavailableMenuAction ? [<option
            id={`elce-evaluation-result-action-option-${resultBdcId}-${branch}-${EVALUATION_RESULT_ACTION.MENU}-unavailable`}
            key={`${EVALUATION_RESULT_ACTION.MENU}-unavailable`}
            value={EVALUATION_RESULT_ACTION.MENU}
            selected
            disabled
          >
            Retour au menu (Sommaire non affiché)
          </option>] : []),
          ...resultActions.actionsFor(branch)
            .filter((option) => summaryPageAvailable || option.value !== EVALUATION_RESULT_ACTION.MENU)
            .map((option) => <option
            id={`elce-evaluation-result-action-option-${resultBdcId}-${branch}-${option.value}`}
            key={option.value}
            value={option.value}
            selected={option.value === selectedAction}
          >
            {option.label}
          </option>),
        ]}
      </select>
    </label>
    {action === null ? null : <label
      id={`elce-evaluation-result-action-label-field-${resultBdcId}-${branch}`}
      className="elce-carousel-editor__setting"
    >
      <span id={`elce-evaluation-result-action-label-caption-${resultBdcId}-${branch}`}>
        Libellé du bouton
      </span>
      <input
        id={`elce-evaluation-result-action-label-${resultBdcId}-${branch}`}
        aria-label={`${branchConfig.label} : libellé du bouton`}
        value={action.label}
        mix={on<HTMLInputElement, 'input'>('input', (event) => updateActionLabel(content, branch, event.currentTarget.value, onChange, resultActions))}
      />
    </label>}
  </div>
}

/** Stores a selected Result action with its configured default button label. */
function updateAction(
  content: EvaluationResultContent,
  branch: EvaluationResultBranch,
  value: string,
  onChange: (content: EvaluationResultContent) => void,
  resultActions: EvaluationResultEditorActions,
): void {
  const action = value === ''
    ? null
    : { type: value as EvaluationResultAction, label: resultActions.actionLabelFor(branch, value as EvaluationResultAction) }
  onChange(resultActions.updateBranch(content, branch, { ...content[branch], action }))
}

/** Keeps the selected Result action while changing its visible button label. */
function updateActionLabel(
  content: EvaluationResultContent,
  branch: EvaluationResultBranch,
  label: string,
  onChange: (content: EvaluationResultContent) => void,
  resultActions: EvaluationResultEditorActions,
): void {
  const action = content[branch].action
  if (action === null) return
  onChange(resultActions.updateBranch(content, branch, { ...content[branch], action: { ...action, label } }))
}

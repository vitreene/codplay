import { on, type Handle } from 'remix/component'
import { FileText, List, RefreshCw } from 'lucide-static'
import { renderLucideIcon } from '../authoring/lucide-static-icon'
import type { EvaluationResultBranch } from '../../mods/learning/evaluation/learning-evaluation-config'
import type { PreviewAccessMode } from '../../mods/learning/reading/learning-scenario-types'

export interface PopupPreviewWindowProps {
  readonly hasSnapshot: boolean
  readonly automaticSync: boolean
  readonly error: string | null
  readonly pending: boolean
  readonly isNetworkPreview: boolean
  readonly isCatalogPage: boolean
  readonly testStateNotice: string | null
  readonly testControlsOpen: boolean
  readonly profileEnabled: boolean
  readonly previewAccessMode: PreviewAccessMode
  readonly hasEvaluationResultBdc: boolean
  readonly previewEvaluationResultBranch: EvaluationResultBranch | null
  readonly onReturnToEditedPage: () => void
  readonly onToggleAutomaticSync: () => void
  readonly onToggleTestControls: () => void
  readonly onResetTestProfile: () => void
  readonly onResetTestProgress: () => void
  readonly onToggleProfileMode: (enabled: boolean) => void
  readonly onPreviewAccessModeChange: (mode: PreviewAccessMode) => void
  readonly onPreviewEvaluationResultBranchChange: (branch: EvaluationResultBranch | null) => void
}

type PopupPreviewChoiceProps = Readonly<{
  readonly id: string
  readonly label: string
  readonly value: string
  readonly options: readonly Readonly<{ value: string; label: string }>[]
  readonly onChange: (value: string) => void
}>

/** Renders an in-flow choice menu so its options stay attached to the visible field. */
function PopupPreviewChoice(handle: Handle<PopupPreviewChoiceProps>) {
  const props = handle.props
  return () => {
    const selectedLabel = props.options.find((option) => option.value === props.value)?.label ?? ''
    const labelId = `${props.id}-label`
    return <div className="elce-popup-reader__test-setting">
      <span id={labelId}>{props.label}</span>
      <details id={`${props.id}-details`} className="elce-popup-reader__test-choice" name="elce-popup-reader-test-choice">
        <summary id={`${props.id}-summary`} aria-labelledby={`${labelId} ${props.id}-value`}>
          <span id={`${props.id}-value`}>{selectedLabel}</span>
        </summary>
        <div id={`${props.id}-options`} className="elce-popup-reader__test-choice-options" role="group" aria-labelledby={labelId}>
          {props.options.map((option) => <button
            id={`${props.id}-option-${option.value}`}
            type="button"
            aria-pressed={option.value === props.value}
            mix={on<HTMLButtonElement, 'click'>('click', (event) => {
              const details = event.currentTarget.closest('details')
              details?.querySelector('summary')?.focus()
              details?.removeAttribute('open')
              props.onChange(option.value)
            })}
          >{option.label}</button>)}
        </div>
      </details>
    </div>
  }
}

/** Renders the shared preview window controls around the supplied player stage. */
export function PopupPreviewWindow(handle: Handle<PopupPreviewWindowProps>) {
  const state = handle.props
  return () => <div
    id="elce-popup-reader"
    className={state.isNetworkPreview ? 'elce-popup-reader elce-popup-reader--network-preview' : 'elce-popup-reader'}
    mix={on<HTMLDivElement, 'click'>('click', (event) => {
      const openChoice = event.currentTarget.querySelector('details.elce-popup-reader__test-choice[open]')
      if (openChoice !== null && !openChoice.contains(event.target as Node)) openChoice.removeAttribute('open')
    })}
  >
    <header id="elce-popup-reader-header" className="elce-popup-reader__header">
      <h1 id="elce-popup-reader-title">Lecture Elcé</h1>
      <div id="elce-popup-reader-actions" className="elce-popup-reader__actions">
        <button
          id="elce-popup-reader-test-controls"
          type="button"
          title="Accéder au profil et aux réglages du test auteur"
          aria-label="Accéder au profil et aux réglages du test auteur"
          aria-expanded={state.testControlsOpen}
          aria-controls="elce-popup-reader-test-panel"
          disabled={!state.hasSnapshot || state.pending}
          mix={on<HTMLButtonElement, 'click'>('click', state.onToggleTestControls)}
        >
          {renderLucideIcon(List, 'elce-popup-reader-test-controls-icon')}
          <span className="elce-popup-reader__action-label">Test auteur</span>
        </button>
        {state.isNetworkPreview ? null : <button
          id="elce-popup-reader-edited-page"
          type="button"
          title="Revenir sur la page éditée et reprendre la synchronisation"
          aria-label="Revenir sur la page éditée et reprendre la synchronisation"
          disabled={!state.hasSnapshot || state.pending}
          mix={on<HTMLButtonElement, 'click'>('click', state.onReturnToEditedPage)}
        >
          {renderLucideIcon(FileText, 'elce-popup-reader-edited-page-icon')}
          <span id="elce-popup-reader-edited-page-label" className="elce-popup-reader__action-label">
            Revenir sur la page éditée
          </span>
        </button>}
        {state.isNetworkPreview ? null : <button
          id="elce-popup-reader-sync"
          type="button"
          title={state.automaticSync ? 'Arrêter la synchronisation automatique' : 'Activer la synchronisation automatique'}
          aria-label={state.automaticSync ? 'Arrêter la synchronisation automatique' : 'Activer la synchronisation automatique'}
          aria-pressed={state.automaticSync}
          disabled={!state.hasSnapshot}
          mix={on<HTMLButtonElement, 'click'>('click', state.onToggleAutomaticSync)}
        >
          {renderLucideIcon(RefreshCw, 'elce-popup-reader-sync-icon')}
          <span id="elce-popup-reader-sync-label" className="elce-popup-reader__action-label">
            {state.automaticSync ? 'Synchro active' : 'Synchro arrêtée'}
          </span>
        </button>}
      </div>
    </header>
    {!state.testControlsOpen || !state.hasSnapshot ? null : <section
      id="elce-popup-reader-test-panel"
      className="elce-popup-reader__test-panel"
      role="dialog"
      aria-label="Réglages du test auteur"
    >
      <label id="elce-popup-reader-profile-mode-label" htmlFor="elce-popup-reader-profile-mode">
        <input
          id="elce-popup-reader-profile-mode"
          type="checkbox"
          checked={state.profileEnabled}
          mix={on<HTMLInputElement, 'change'>('change', (event) => state.onToggleProfileMode(event.currentTarget.checked))}
        />
        Appliquer le profil et ses filtres
      </label>
      <PopupPreviewChoice
        id="elce-popup-reader-access-mode"
        label="Parcours"
        value={state.previewAccessMode}
        options={[{ value: 'visitor', label: 'Visiteur' }, { value: 'author', label: 'Auteur' }]}
        onChange={(value) => state.onPreviewAccessModeChange(value === 'author' ? 'author' : 'visitor')}
      />
      {state.hasEvaluationResultBdc && state.previewAccessMode === 'author' ? <PopupPreviewChoice
        id="elce-popup-reader-evaluation-result-preview"
        label="Résultat à prévisualiser"
        value={state.previewEvaluationResultBranch ?? ''}
        options={[{ value: '', label: 'Automatique' }, { value: 'success', label: 'Réussite' }, { value: 'failure', label: 'Échec' }]}
        onChange={(value) => state.onPreviewEvaluationResultBranchChange(value === 'success' || value === 'failure' ? value : null)}
      /> : null}
      <button id="elce-popup-reader-reset-profile" type="button" mix={on<HTMLButtonElement, 'click'>('click', state.onResetTestProfile)}>
        Réinitialiser le profil
      </button>
      <button id="elce-popup-reader-reset-progress" type="button" mix={on<HTMLButtonElement, 'click'>('click', state.onResetTestProgress)}>
        Réinitialiser la progression
      </button>
      {state.testStateNotice === null ? null : <p id="elce-popup-reader-test-notice" role="status">{state.testStateNotice}</p>}
    </section>}
    <main
      id="elce-popup-reader-main"
      className={state.isNetworkPreview ? 'elce-popup-reader__main elce-popup-reader__main--network-preview' : 'elce-popup-reader__main'}
    >
      {state.error === null ? null : <p id="elce-popup-reader-error" role="alert">{state.error}</p>}
      {!state.hasSnapshot && !state.isNetworkPreview && state.error === null
        ? <p id="elce-popup-reader-loading">Chargement de la lecture…</p>
        : null}
      {!state.isNetworkPreview && state.isCatalogPage
        ? <p id="elce-player-catalog-message">Cette page est dans le catalogue et n’est pas diffusée.</p>
        : null}
      <div
        id="elce-player-stage"
        className="elce-player-stage"
        aria-label="Prévisualisation du document"
        hidden={!state.hasSnapshot}
      />
    </main>
  </div>
}

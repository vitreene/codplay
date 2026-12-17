import { on, type RemixNode } from 'remix/component'
import type { LearningTheme, LearningThemeSettings } from '../themes/theme-types'

export interface LearningAdminThemePanelProps {
  readonly projectId: string
  readonly themes: readonly LearningTheme[]
  readonly settings: LearningThemeSettings
  readonly name: string
  readonly loading: boolean
  readonly saving: boolean
  readonly error: string | null
  readonly onNameChange: (name: string) => void
  readonly onCreate: () => void
  readonly onDelete: (themeId: string) => void
  readonly onAssign: (themeId: string, assigned: boolean) => void
  readonly onActivate: (themeId: string, active: boolean) => void
}

/** Renders local custom CSS files and their assignment to the open document. */
export function renderLearningAdminThemePanel(props: LearningAdminThemePanelProps): RemixNode {
  const unavailable = props.loading || props.saving
  return <section
    id="elce-admin-theme-panel"
    className="elce-admin-theme-panel"
    aria-labelledby="elce-admin-theme-title"
  >
    <header id="elce-admin-theme-heading" className="elce-admin-theme-heading">
      <h1 id="elce-admin-theme-title">Admin — décor du document</h1>
      <p id="elce-admin-theme-document">Document {props.projectId}</p>
    </header>
    <div
      id="elce-admin-theme-create-form"
      className="elce-admin-theme-create-form"
    >
      <label id="elce-admin-theme-name-label" htmlFor="elce-admin-theme-name">Nom du décor</label>
      <input
        id="elce-admin-theme-name"
        type="text"
        maxLength={80}
        value={props.name}
        disabled={unavailable}
        mix={on<HTMLInputElement, 'input'>('input', (event) => props.onNameChange(event.currentTarget.value))}
      />
      <button
        id="elce-admin-theme-create"
        type="button"
        disabled={unavailable || props.name.trim().length === 0}
        mix={on<HTMLButtonElement, 'click'>('click', props.onCreate)}
      >Créer un fichier CSS</button>
    </div>
    {props.error === null ? null : <p id="elce-admin-theme-error" role="alert">{props.error}</p>}
    {props.loading ? <p id="elce-admin-theme-loading" role="status">Chargement du catalogue…</p> : null}
    <ul id="elce-admin-theme-list" className="elce-admin-theme-list">
      {props.themes.map((theme) => {
        const assigned = props.settings.assignedThemeIds.includes(theme.id)
        const active = props.settings.activeThemeIds.includes(theme.id)
        return <li id={`elce-admin-theme-item-${theme.id}`} className="elce-admin-theme-item" key={theme.id}>
          <h2 id={`elce-admin-theme-name-${theme.id}`}>{theme.name}</h2>
          <p id={`elce-admin-theme-file-${theme.id}`}>Fichier : <code>{theme.sourcePath ?? `themes/${theme.id}.css`}</code></p>
          <label id={`elce-admin-theme-assign-label-${theme.id}`} htmlFor={`elce-admin-theme-assign-${theme.id}`}>
            <input
              id={`elce-admin-theme-assign-${theme.id}`}
              type="checkbox"
              checked={assigned}
              disabled={unavailable}
              mix={on<HTMLInputElement, 'change'>('change', (event) => props.onAssign(theme.id, event.currentTarget.checked))}
            />
            Affecter à ce document
          </label>
          <label id={`elce-admin-theme-active-label-${theme.id}`} htmlFor={`elce-admin-theme-active-${theme.id}`}>
            <input
              id={`elce-admin-theme-active-${theme.id}`}
              type="checkbox"
              checked={active}
              disabled={unavailable || !assigned}
              mix={on<HTMLInputElement, 'change'>('change', (event) => props.onActivate(theme.id, event.currentTarget.checked))}
            />
            Activer dans le lecteur
          </label>
          <button
            id={`elce-admin-theme-delete-${theme.id}`}
            type="button"
            disabled={unavailable}
            mix={on<HTMLButtonElement, 'click'>('click', () => props.onDelete(theme.id))}
          >Supprimer</button>
        </li>
      })}
    </ul>
    {props.themes.length === 0 && !props.loading
      ? <p id="elce-admin-theme-empty">Aucun fichier CSS custom.</p>
      : null}
  </section>
}

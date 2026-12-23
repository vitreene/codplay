import type { LearningAdminThemePanelProps } from './learning-admin-theme-panel'
import { LearningProjectApiClient } from '../persistence/learning-project-api-client'
import type { LearningTheme, LearningThemeSettings } from '../themes/theme-types'
import { Emitter } from '../../../core/state/emitter'

export type LearningAdminThemeView = Pick<LearningAdminThemePanelProps,
  'projectId' | 'themes' | 'settings' | 'name' | 'loading' | 'saving' | 'error'>
type LearningAdminThemeApi = Pick<LearningProjectApiClient,
  'listThemes' | 'readThemeSettings' | 'setThemeSettings' | 'createTheme' | 'deleteTheme'
  | 'watchProjectStylesheet' | 'readProjectStylesheet'>

/** Owns Learning theme administration, project CSS observation, and async state. */
export class LearningAdminThemeFacade {
  /** Project API used for theme settings, files, and stylesheet events. */
  private readonly api: LearningAdminThemeApi
  /** Notifies the workspace after a change to the panel state. */
  private readonly onChange: () => void
  /** Publishes stylesheet updates to the open reader. */
  public readonly stylesheetChanged = new Emitter<Readonly<{ projectId: string; cssText: string }>>()
  /** Project whose stylesheet is currently observed. */
  private projectId: string | null = null
  /** Whether the theme administration panel is active. */
  private adminEnabled = false
  /** Distinguishes successive selections so stale responses are ignored. */
  private projectGeneration = 0
  /** Tracks live updates arriving during the initial stylesheet read. */
  private stylesheetEventRevision = 0
  /** Releases the stylesheet subscription for the previous project. */
  private stopWatchingStylesheet: (() => void) | null = null
  /** Latest stylesheet available for this project. */
  private stylesheetValue = ''
  /** Available custom themes in the current catalog. */
  private themesValue: readonly LearningTheme[] = []
  /** Assigned and enabled custom themes for the selected project. */
  private settingsValue: LearningThemeSettings = { assignedThemeIds: [], activeThemeIds: [] }
  /** Unsaved name entered in the create-theme field. */
  private nameValue = ''
  /** Tracks the initial theme settings and catalog request. */
  private loadingValue = false
  /** Tracks an in-flight theme mutation. */
  private savingValue = false
  /** Current error reported by the theme panel. */
  private errorValue: string | null = null

  /** Binds the theme API and the workspace notification callback. */
  public constructor(
    api: LearningAdminThemeApi,
    onChange: () => void,
  ) {
    this.api = api
    this.onChange = onChange
  }

  /** Returns the current panel values owned by this facade. */
  public getView(): LearningAdminThemeView {
    return {
      projectId: this.projectId ?? '',
      themes: this.themesValue,
      settings: this.settingsValue,
      name: this.nameValue,
      loading: this.loadingValue,
      saving: this.savingValue,
      error: this.errorValue,
    }
  }

  /** Returns the CSS currently supplied to a newly opened preview. */
  public get stylesheet(): string {
    return this.stylesheetValue
  }

  /** Switches the theme owner to one project and reloads its administration data. */
  public setProject(projectId: string | null, adminEnabled: boolean): void {
    if (this.projectId === projectId && this.adminEnabled === adminEnabled) return
    this.projectGeneration += 1
    this.projectId = projectId
    this.adminEnabled = adminEnabled
    this.stopWatchingStylesheet?.()
    this.stopWatchingStylesheet = null
    this.stylesheetValue = ''
    this.themesValue = []
    this.settingsValue = { assignedThemeIds: [], activeThemeIds: [] }
    this.loadingValue = adminEnabled && projectId !== null
    this.savingValue = false
    this.errorValue = null
    if (projectId !== null) this.watchStylesheet(projectId, this.projectGeneration)
    this.onChange()
    if (adminEnabled && projectId !== null) void this.load(projectId, this.projectGeneration)
  }

  /** Updates the unsaved theme name in the authoring panel. */
  public setName(name: string): void {
    this.nameValue = name
    this.onChange()
  }

  /** Assigns or removes one custom theme from the active project. */
  public assign(themeId: string, assigned: boolean): void {
    const assignedThemeIds = assigned
      ? [...new Set([...this.settingsValue.assignedThemeIds, themeId])]
      : this.settingsValue.assignedThemeIds.filter((id) => id !== themeId)
    const activeThemeIds = this.settingsValue.activeThemeIds.filter((id) => assignedThemeIds.includes(id))
    void this.saveSettings({ assignedThemeIds, activeThemeIds })
  }

  /** Activates or deactivates one assigned theme in the reader. */
  public activate(themeId: string, active: boolean): void {
    const activeThemeIds = active
      ? [...new Set([...this.settingsValue.activeThemeIds, themeId])]
      : this.settingsValue.activeThemeIds.filter((id) => id !== themeId)
    void this.saveSettings({ ...this.settingsValue, activeThemeIds })
  }

  /** Creates one named custom theme and reloads the theme catalog. */
  public async create(): Promise<void> {
    const projectId = this.projectId
    const name = this.nameValue.trim()
    if (projectId === null || name.length === 0 || this.savingValue) return
    const generation = this.projectGeneration
    this.savingValue = true
    this.errorValue = null
    this.onChange()
    try {
      await this.api.createTheme(name)
      if (generation !== this.projectGeneration) return
      this.nameValue = ''
      await this.load(projectId, generation)
    } catch (cause: unknown) {
      if (generation === this.projectGeneration) {
        this.errorValue = cause instanceof Error ? cause.message : 'Le fichier CSS n’a pas pu être créé.'
      }
    } finally {
      if (generation === this.projectGeneration) {
        this.savingValue = false
        this.onChange()
      }
    }
  }

  /** Deletes one custom theme and reloads the theme catalog. */
  public async delete(themeId: string): Promise<void> {
    const projectId = this.projectId
    if (projectId === null || this.savingValue) return
    const generation = this.projectGeneration
    this.savingValue = true
    this.errorValue = null
    this.onChange()
    try {
      await this.api.deleteTheme(themeId)
      if (generation === this.projectGeneration) await this.load(projectId, generation)
    } catch (cause: unknown) {
      if (generation === this.projectGeneration) {
        this.errorValue = cause instanceof Error ? cause.message : 'Le fichier CSS n’a pas pu être supprimé.'
      }
    } finally {
      if (generation === this.projectGeneration) {
        this.savingValue = false
        this.onChange()
      }
    }
  }

  /** Stops the project stylesheet listener when its workspace is disposed. */
  public dispose(): void {
    this.projectGeneration += 1
    this.stopWatchingStylesheet?.()
    this.stopWatchingStylesheet = null
  }

  /** Loads theme catalog and assignment data for the current project generation. */
  private async load(projectId: string, generation: number): Promise<void> {
    this.loadingValue = true
    this.themesValue = []
    this.settingsValue = { assignedThemeIds: [], activeThemeIds: [] }
    this.errorValue = null
    this.onChange()
    try {
      const [themes, settings] = await Promise.all([
        this.api.listThemes(),
        this.api.readThemeSettings(projectId),
      ])
      if (generation !== this.projectGeneration) return
      this.themesValue = themes
      this.settingsValue = settings
    } catch (cause: unknown) {
      if (generation === this.projectGeneration) {
        this.errorValue = cause instanceof Error ? cause.message : 'Le catalogue CSS n’a pas pu être chargé.'
      }
    } finally {
      if (generation === this.projectGeneration) {
        this.loadingValue = false
        this.onChange()
      }
    }
  }

  /** Saves the selected theme settings and reloads the project state on failure. */
  private async saveSettings(settings: LearningThemeSettings): Promise<void> {
    const projectId = this.projectId
    if (projectId === null || this.savingValue) return
    const generation = this.projectGeneration
    this.savingValue = true
    this.settingsValue = settings
    this.errorValue = null
    this.onChange()
    try {
      this.settingsValue = await this.api.setThemeSettings(projectId, settings)
    } catch (cause: unknown) {
      if (generation !== this.projectGeneration) return
      const error = cause instanceof Error ? cause.message : 'Le décor du document n’a pas pu être enregistré.'
      await this.load(projectId, generation)
      if (generation === this.projectGeneration) this.errorValue = error
    } finally {
      if (generation === this.projectGeneration) {
        this.savingValue = false
        this.onChange()
      }
    }
  }

  /** Shares live and initial CSS with the reader preview without stale project updates. */
  private watchStylesheet(projectId: string, generation: number): void {
    const readRevision = this.stylesheetEventRevision
    this.stopWatchingStylesheet = this.api.watchProjectStylesheet(projectId, (cssText) => {
      if (generation !== this.projectGeneration) return
      this.stylesheetEventRevision += 1
      this.stylesheetValue = cssText
      this.stylesheetChanged.emit({ projectId, cssText })
    })
    void this.api.readProjectStylesheet(projectId).then((cssText) => {
      if (generation !== this.projectGeneration || this.stylesheetEventRevision !== readRevision) return
      this.stylesheetValue = cssText
      this.stylesheetChanged.emit({ projectId, cssText })
    }).catch((cause: unknown) => {
      if (generation === this.projectGeneration) console.warn('La feuille CSS admin du projet Elcé est indisponible.', cause)
    })
  }
}

/** Connects Learning theme administration to the standard project API. */
export function createLearningAdminThemeFacade(onChange: () => void): LearningAdminThemeFacade {
  return new LearningAdminThemeFacade(new LearningProjectApiClient(), onChange)
}

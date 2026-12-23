import type { LearningDocumentData } from '../document/learning-document-types'
import type { LearningDocument } from '../document/learning-document'
import { ProjectApiClient } from '../../../core/persistence/project-api/project-api-client'
import { ProjectHttpTransport } from '../../../core/persistence/project-api/project-http-transport'
import { learningDocumentCodec } from './learning-document-codec'
import type { LearningTheme, LearningThemeSettings } from '../themes/theme-types'

interface LearningThemesResponse {
  readonly themes: readonly LearningTheme[]
}

interface LearningThemeSettingsResponse {
  readonly settings: LearningThemeSettings
}

/** Adapts the generic project API client to the Learning document codec. */
export class LearningProjectApiClient extends ProjectApiClient<LearningDocument, LearningDocumentData> {
  public constructor(transport: ProjectHttpTransport = new ProjectHttpTransport()) {
    super(learningDocumentCodec, transport)
  }

  /** Lists the local custom CSS files available to the configured Admin panel. */
  public async listThemes(): Promise<readonly LearningTheme[]> {
    const response = await this.transport.request('/api/learning/themes')
    return (await this.transport.readResponseJson<LearningThemesResponse>(response)).themes
  }

  /** Creates one named custom CSS file in the local theme catalog. */
  public async createTheme(name: string): Promise<LearningTheme> {
    const response = await this.transport.request('/api/learning/themes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    return (await this.transport.readResponseJson<{ readonly theme: LearningTheme }>(response)).theme
  }

  /** Deletes one local custom CSS file and its document assignments. */
  public async deleteTheme(themeId: string): Promise<void> {
    const response = await this.transport.request(`/api/learning/themes/${encodeURIComponent(themeId)}`, { method: 'DELETE' })
    if (response.status !== 204) await this.transport.readResponseJson<never>(response)
  }

  /** Reads the assignment and activation state of one project. */
  public async readThemeSettings(projectId: string): Promise<LearningThemeSettings> {
    const response = await this.transport.request(`/api/learning/projects/${encodeURIComponent(projectId)}/themes`)
    return (await this.transport.readResponseJson<LearningThemeSettingsResponse>(response)).settings
  }

  /** Replaces the assigned and active custom files for one project. */
  public async setThemeSettings(projectId: string, settings: LearningThemeSettings): Promise<LearningThemeSettings> {
    const response = await this.transport.request(`/api/learning/projects/${encodeURIComponent(projectId)}/themes`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    })
    return (await this.transport.readResponseJson<LearningThemeSettingsResponse>(response)).settings
  }

  /** Reads the last valid compiled stylesheet for one project. */
  public async readProjectStylesheet(projectId: string): Promise<string> {
    const response = await this.transport.request(`/api/learning/projects/${encodeURIComponent(projectId)}/themes.css`)
    if (response.status === 404) return ''
    if (!response.ok) await this.transport.readResponseJson<never>(response)
    return response.text()
  }

  /** Observes compiled CSS updates on the project's existing SSE channel. */
  public watchProjectStylesheet(projectId: string, onStylesheet: (cssText: string) => void): (() => void) | null {
    if (typeof window === 'undefined' || typeof window.EventSource !== 'function') return null
    const source = new window.EventSource(this.transport.url(`/api/projects/${encodeURIComponent(projectId)}/events`))
    const receiveStylesheet = (event: Event): void => {
      const cssText: unknown = JSON.parse((event as MessageEvent<string>).data)
      if (typeof cssText === 'string') onStylesheet(cssText)
    }
    source.addEventListener('css', receiveStylesheet)
    return () => {
      source.removeEventListener('css', receiveStylesheet)
      source.close()
    }
  }
}

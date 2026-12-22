import { Store } from '../store/store'
import { mediaFormatOf } from './media-config'
import type { MediaAnalysis } from './media-analysis'
import type { MediaImportResult, StoredMedia } from './media-types'

/** Pixel size of an image or a video. */
export type MediaSize = Readonly<{ width: number; height: number }>

/** A file the catalogue could not import, with the reason shown to the author. */
export type MediaImportError = Readonly<{ name: string; message: string }>

/** What the media bin shows: the catalogue, the files being imported and the ones that failed. */
export type MediaCatalogueState = Readonly<{
  media: StoredMedia[]
  /** Names of the files being imported. */
  pending: string[]
  errors: MediaImportError[]
  /** Why the catalogue could not be loaded; null when it could. */
  loadError: string | null
  /** URLs of the files the player could not load. */
  missing: string[]
}>

/** What the catalogue needs from its environment, so that tests and the browser share one code path. */
export type MediaCatalogueOptions = Readonly<{
  fetch: (input: string, init?: RequestInit) => Promise<Response>
  /** Reads the pixel size of an image or a video; null when it has none. */
  readSize: (file: File) => Promise<MediaSize | null>
  /** Resolves once the current scene is saved, since a media is imported into a saved scene. */
  ensureSceneSaved: () => Promise<void>
  /** Computes the analysis of a sound at its import; absent, sounds are imported without one. */
  analyze?: (file: File) => Promise<MediaAnalysis>
}>

/** Client of the media API: it loads the catalogue, imports files into a scene and tells its subscribers. */
export class MediaCatalogue {
  private readonly store = new Store<MediaCatalogueState>({ media: [], pending: [], errors: [], loadError: null, missing: [] })
  private readonly options: MediaCatalogueOptions
  /** Analyses read or computed in this session, by media id. */
  private readonly analyses = new Map<string, MediaAnalysis>()

  /** Creates an empty catalogue; `open` loads it. */
  constructor(options: MediaCatalogueOptions) {
    this.options = options
  }

  /** Returns the current state, replaced as a whole at each change. */
  getState(): MediaCatalogueState {
    return this.store.getState()
  }

  /** Lists the media a scene imported or uses. */
  mediaOfScene(sceneId: string): StoredMedia[] {
    return this.store.getState().media.filter((media) => media.sceneIds.includes(sceneId))
  }

  /** Tells whether the player could not load the file of a media. */
  isMissing(media: StoredMedia): boolean {
    return this.store.getState().missing.includes(media.url)
  }

  /** Records the files the player could not load; nothing changes, so nobody is told, when they are the same. */
  setMissing(urls: readonly string[]): void {
    const { missing } = this.store.getState()
    if (urls.length === missing.length && urls.every((url, index) => url === missing[index])) return
    this.store.setState({ missing: [...urls] })
  }

  /** Reads the analysis attached to a media, from this session or from the server; null when it has none. */
  async getAnalysis(mediaId: string): Promise<MediaAnalysis | null> {
    const known = this.analyses.get(mediaId)
    if (known !== undefined) return known
    const response = await this.options.fetch(`/api/media-analysis/${encodeURIComponent(mediaId)}`).catch(() => null)
    if (response === null || !response.ok) return null
    const { analysis } = await response.json() as { analysis: MediaAnalysis | null }
    if (analysis !== null) this.analyses.set(mediaId, analysis)
    return analysis
  }

  /** Shows an error that no import produced, such as a drop that was refused before any import. */
  addError(error: MediaImportError): void {
    this.store.setState({ errors: [...this.store.getState().errors, error] })
  }

  /** Forgets the import errors the author has read. */
  clearErrors(): void {
    this.store.setState({ errors: [] })
  }

  /** Notifies a listener at each change of state; returns its unsubscription. */
  subscribe(listener: () => void): () => void {
    return this.store.subscribe(() => listener())
  }

  /** Loads the catalogue from the server. */
  async open(): Promise<void> {
    const response = await this.options.fetch('/api/media').catch(() => null)
    if (response === null || !response.ok) {
      this.store.setState({ loadError: `Catalogue des médias indisponible (${response === null ? 'serveur injoignable' : await errorCode(response)})` })
      return
    }
    const { media } = await response.json() as { media: StoredMedia[] }
    this.store.setState({ media, loadError: null })
  }

  /**
   * Imports files one after the other into a scene and returns the media they gave it, in order. A
   * file that is refused or fails is reported in the state and does not stop the next ones.
   */
  async importFiles(sceneId: string, files: readonly File[]): Promise<StoredMedia[]> {
    const accepted = files.filter((file) => mediaFormatOf(file.name) !== null)
    this.store.setState({
      errors: files.filter((file) => !accepted.includes(file)).map((file) => ({ name: file.name, message: `Format non accepté : ${file.name}` })),
    })
    if (accepted.length === 0) return []
    await this.options.ensureSceneSaved()

    const imported: StoredMedia[] = []
    for (const file of accepted) {
      this.store.setState({ pending: [...this.store.getState().pending, file.name] })
      const result = await this.importFile(sceneId, file)
      if ('media' in result) this.store.setState({ media: withMedia(this.store.getState().media, result.media) })
      else this.store.setState({ errors: [...this.store.getState().errors, result] })
      const media = 'media' in result ? await this.analyze(file, result.media) : undefined
      this.store.setState({ pending: this.store.getState().pending.filter((name) => name !== file.name) })
      if (media !== undefined) imported.push(media)
    }
    return imported
  }

  /**
   * Attaches the analysis of a sound to its media, once: a file the server already analyzed is not
   * analyzed again. A failed analysis is reported and leaves the sound imported.
   */
  private async analyze(file: File, media: StoredMedia): Promise<StoredMedia> {
    const { analyze } = this.options
    if (analyze === undefined || media.kind !== 'audio' || media.analyzed) return media
    const analysis = await analyze(file).catch(() => null)
    const stored = analysis === null ? null : await this.options.fetch(`/api/media-analysis/${encodeURIComponent(media.id)}`, {
      method: 'PUT',
      body: JSON.stringify(analysis),
      headers: { 'content-type': 'application/json' },
    }).catch(() => null)
    if (analysis === null || stored === null || !stored.ok) {
      this.addError({ name: file.name, message: `Analyse impossible : ${file.name}` })
      return media
    }
    this.analyses.set(media.id, analysis)
    const analyzed = { ...media, analyzed: true }
    this.store.setState({ media: withMedia(this.store.getState().media, analyzed) })
    return analyzed
  }

  /** Sends one file with its name and pixel size; its error, when it fails, is already worded. */
  private async importFile(sceneId: string, file: File): Promise<MediaImportResult | MediaImportError> {
    const size = await this.options.readSize(file)
    const query = new URLSearchParams({ name: file.name, ...(size === null ? {} : { width: String(size.width), height: String(size.height) }) })
    const response = await this.options.fetch(`/api/scenes/${encodeURIComponent(sceneId)}/media?${query}`, { method: 'POST', body: file })
      .catch(() => null)
    if (response === null) return { name: file.name, message: `Import impossible : ${file.name} (serveur injoignable)` }
    if (!response.ok) return { name: file.name, message: `Import impossible : ${file.name} (${await errorCode(response)})` }
    return await response.json() as MediaImportResult
  }

  /** Replaces the state with a changed copy and tells the subscribers. */
}

/** Replaces a media by its new version, or appends it. */
function withMedia(media: StoredMedia[], next: StoredMedia): StoredMedia[] {
  return media.some((candidate) => candidate.id === next.id)
    ? media.map((candidate) => candidate.id === next.id ? next : candidate)
    : [...media, next]
}

/** Reads the error code of a server answer, or its HTTP status when it has none. */
async function errorCode(response: Response): Promise<string> {
  const body = await response.json().catch(() => null) as { error?: unknown } | null
  return typeof body?.error === 'string' ? body.error : `HTTP ${response.status}`
}

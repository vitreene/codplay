import { mediaFormatOf } from './media-config'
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
}>

/** Client of the media API: it loads the catalogue, imports files into a scene and tells its subscribers. */
export class MediaCatalogue {
  private state: MediaCatalogueState = { media: [], pending: [], errors: [], loadError: null, missing: [] }
  private readonly listeners = new Set<() => void>()
  private readonly options: MediaCatalogueOptions

  /** Creates an empty catalogue; `open` loads it. */
  constructor(options: MediaCatalogueOptions) {
    this.options = options
  }

  /** Returns the current state, replaced as a whole at each change. */
  getState(): MediaCatalogueState {
    return this.state
  }

  /** Lists the media a scene imported or uses. */
  mediaOfScene(sceneId: string): StoredMedia[] {
    return this.state.media.filter((media) => media.sceneIds.includes(sceneId))
  }

  /** Tells whether the player could not load the file of a media. */
  isMissing(media: StoredMedia): boolean {
    return this.state.missing.includes(media.url)
  }

  /** Records the files the player could not load; nothing changes, so nobody is told, when they are the same. */
  setMissing(urls: readonly string[]): void {
    const { missing } = this.state
    if (urls.length === missing.length && urls.every((url, index) => url === missing[index])) return
    this.update({ missing: [...urls] })
  }

  /** Shows an error that no import produced, such as a drop that was refused before any import. */
  addError(error: MediaImportError): void {
    this.update({ errors: [...this.state.errors, error] })
  }

  /** Forgets the import errors the author has read. */
  clearErrors(): void {
    this.update({ errors: [] })
  }

  /** Notifies a listener at each change of state; returns its unsubscription. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Loads the catalogue from the server. */
  async open(): Promise<void> {
    const response = await this.options.fetch('/api/media').catch(() => null)
    if (response === null || !response.ok) {
      this.update({ loadError: `Catalogue des médias indisponible (${response === null ? 'serveur injoignable' : await errorCode(response)})` })
      return
    }
    const { media } = await response.json() as { media: StoredMedia[] }
    this.update({ media, loadError: null })
  }

  /**
   * Imports files one after the other into a scene and returns the media they gave it, in order. A
   * file that is refused or fails is reported in the state and does not stop the next ones.
   */
  async importFiles(sceneId: string, files: readonly File[]): Promise<StoredMedia[]> {
    const accepted = files.filter((file) => mediaFormatOf(file.name) !== null)
    this.update({
      errors: files.filter((file) => !accepted.includes(file)).map((file) => ({ name: file.name, message: `Format non accepté : ${file.name}` })),
    })
    if (accepted.length === 0) return []
    await this.options.ensureSceneSaved()

    const imported: StoredMedia[] = []
    for (const file of accepted) {
      this.update({ pending: [...this.state.pending, file.name] })
      const result = await this.importFile(sceneId, file)
      this.update({
        pending: this.state.pending.filter((name) => name !== file.name),
        ...('media' in result ? { media: withMedia(this.state.media, result.media) } : { errors: [...this.state.errors, result] }),
      })
      if ('media' in result) imported.push(result.media)
    }
    return imported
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
  private update(change: Partial<MediaCatalogueState>): void {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }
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

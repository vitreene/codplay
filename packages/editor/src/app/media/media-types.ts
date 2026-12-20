import type { MediaKind } from './media-config'

/** One imported media as the catalogue shows it. */
export type StoredMedia = Readonly<{
  id: string
  name: string
  kind: MediaKind
  mimeType: string
  size: number
  /** Pixel size of an image or a video, read by the browser at import; null when unknown. */
  width: number | null
  height: number | null
  /** Same-origin URL; it ends with the file extension, which CodPlay needs to type the resource. */
  url: string
  /** True once the analysis of the file (waveform, ...) is attached to the media. */
  analyzed: boolean
  /** Scenes that imported it or whose document uses it. */
  sceneIds: string[]
}>

/** Answer of an import: `created` is false when the same bytes were already known. */
export type MediaImportResult = Readonly<{ media: StoredMedia; created: boolean }>

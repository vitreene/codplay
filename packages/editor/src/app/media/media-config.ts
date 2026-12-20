/** Kind of media the Editor imports; `audio` is catalogued but not placed on the scene. */
export type MediaKind = 'image' | 'video' | 'audio'

/** One accepted file format. CodPlay types a resource by the extension of its URL, so only the ones it knows are listed. */
export type MediaFormat = Readonly<{ extension: string; kind: MediaKind; mimeType: string }>

/** Accepted formats, keyed by lowercase extension. */
const MEDIA_FORMATS: Readonly<Record<string, Omit<MediaFormat, 'extension'>>> = {
  '.png': { kind: 'image', mimeType: 'image/png' },
  '.jpg': { kind: 'image', mimeType: 'image/jpeg' },
  '.jpeg': { kind: 'image', mimeType: 'image/jpeg' },
  '.webp': { kind: 'image', mimeType: 'image/webp' },
  '.gif': { kind: 'image', mimeType: 'image/gif' },
  '.svg': { kind: 'image', mimeType: 'image/svg+xml' },
  '.avif': { kind: 'image', mimeType: 'image/avif' },
  '.mp4': { kind: 'video', mimeType: 'video/mp4' },
  '.webm': { kind: 'video', mimeType: 'video/webm' },
  '.ogv': { kind: 'video', mimeType: 'video/ogg' },
  '.mp3': { kind: 'audio', mimeType: 'audio/mpeg' },
  '.wav': { kind: 'audio', mimeType: 'audio/wav' },
  '.ogg': { kind: 'audio', mimeType: 'audio/ogg' },
  '.aac': { kind: 'audio', mimeType: 'audio/aac' },
}

/** Value of the `accept` attribute of the import field. */
export const MEDIA_ACCEPT = Object.keys(MEDIA_FORMATS).join(',')

/** Finds the format of a file from the extension of its name, or null when the Editor does not accept it. */
export function mediaFormatOf(fileName: string): MediaFormat | null {
  const dot = fileName.lastIndexOf('.')
  const extension = dot < 0 ? '' : fileName.slice(dot).toLowerCase()
  const format = MEDIA_FORMATS[extension]
  return format === undefined ? null : { extension, ...format }
}

/** Kinds in the order the media bin lists them, with the title of each group. */
export const MEDIA_KIND_GROUPS: ReadonlyArray<Readonly<{ kind: MediaKind; title: string }>> = [
  { kind: 'image', title: 'Images' },
  { kind: 'video', title: 'Vidéos' },
  { kind: 'audio', title: 'Sons' },
]

/** Kinds that can be placed on the scene by dragging them from the media bin; a sound goes to the master track. */
export const PLACEABLE_MEDIA_KINDS: readonly MediaKind[] = ['image', 'video']

/** Type of the drag payload of the media bin: the id of an image or a video. */
export const MEDIA_DRAG_TYPE = 'application/x-editor-media'

/** Type of the drag payload of a sound of the media bin: the id of the media, which the master track receives. */
export const SOUND_DRAG_TYPE = 'application/x-editor-sound'

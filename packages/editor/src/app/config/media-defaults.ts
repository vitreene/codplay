import type { MediaFit } from '../commands/types'
import type { MediaBinScope } from '../media/media-bin-view'

/** Framing of an image or a video whose author has not chosen one: it fills its frame, as in Elcé. */
export const DEFAULT_MEDIA_FIT: MediaFit = 'cover'

/** Largest box, in cqw, in which a media dropped on the scene keeps its proportions. */
export const MEDIA_DROP_MAX_SIZE = { width: 40, height: 30 } as const

/** Size, in cqw, of a media dropped on the scene whose pixel size is unknown. */
export const MEDIA_DROP_UNKNOWN_SIZE = { width: 30, height: 20 } as const

/**
 * temp: the media bin lists every media. The Scène / Tous choice is hidden while the tests go on;
 * `mediaBinGroups` keeps the filter. Remove this constant, and bring the choice back, once the
 * interface of the bin is reworked.
 */
export const MEDIA_BIN_SCOPE: MediaBinScope = 'all'

import type { BaseComponentVisualData } from '../base-component'
import type { MediaTransition } from '../component-surface-types'
import type { ReplacePresetName, ReplaceMediaOptions } from '../../capabilities/replace-presets'
import type { SlotReplaceTransition } from '../component-surface-types'

/** Native media element kinds supported by the unified media component. */
export type MediaTag = 'audio' | 'video'

/** Native event emitted when a media element rejects a requested play operation. */
export const MEDIA_PLAY_ERROR_EVENT = 'codplay:media-play-error'

/** Bubbled component event forwarded when the native media element reaches its end. */
export const MEDIA_ENDED_EVENT = 'codplay:media-ended'

/** Bubbled component event forwarded when the native media element reports an error. */
export const MEDIA_ERROR_EVENT = 'codplay:media-error'

/** Selects the relationship between native media time and the CodPlay clock. */
export type MediaSync = 'auto' | 'master' | 'independent'

/** Properties projected onto the persistent native audio or video element. */
export type MediaPartState = BaseComponentVisualData

/** Initial author profile accepted by the V2 HTML media component. */
export type MediaInitial = BaseComponentVisualData & Readonly<{
  src: string
  tag?: MediaTag
  controls?: boolean
  sync?: MediaSync
  video?: MediaPartState
}>

/** Resolved state accepted by one media update. */
export type MediaState = BaseComponentVisualData & Readonly<{
  src: string
  video?: MediaPartState
}>

/** Action patch accepted by one media perso. */
export type MediaReplace = ReplacePresetName | SlotReplaceTransition | ReplaceMediaOptions

export type MediaAction = Partial<Pick<MediaInitial, 'src' | 'className' | 'style' | 'attr' | 'video'>> & Readonly<{
  replace?: MediaReplace
}>

export type { MediaTransition }

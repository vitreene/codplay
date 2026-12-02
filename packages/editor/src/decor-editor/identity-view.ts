import type { IconName } from '../ui/icons'
import type { ItemIdentity, ItemType } from './types'

/** Name, and picto or glyph, of each item type in the palette header. */
export const ITEM_TYPE_PRESENTATION: Readonly<Record<ItemType, Readonly<{ label: string; icon: IconName; glyph?: string }>>> = {
  bloc: { label: 'Bloc', icon: 'block' },
  text: { label: 'Texte', icon: 'type', glyph: 'T' },
  image: { label: 'Image', icon: 'image' },
  media: { label: 'Média', icon: 'image' },
  video: { label: 'Vidéo', icon: 'video' },
  capsule: { label: 'Capsule', icon: 'capsule' },
}

/** A time in seconds with the decimal comma and two decimals: `4,70 s`. */
export function formatSeconds(timeMs: number): string {
  return `${(timeMs / 1000).toFixed(2).replace('.', ',')} s`
}

/** Where the palette edits: a keyframe by its rank and time, the playhead instant of a temporary decor, or the initial decor. */
export function formatPosition(identity: ItemIdentity, temporary: boolean): string {
  if (identity.keyframeNumber !== null) return `Keyframe ${identity.keyframeNumber} · ${formatSeconds(identity.timeMs)}`
  return temporary ? `Instant · ${formatSeconds(identity.timeMs)}` : 'Décor initial'
}

/** The count of properties changed at this target, in words; empty when none. */
export function formatModifiedCount(count: number): string {
  if (count === 0) return ''
  return `${count} modifié${count > 1 ? 's' : ''}`
}

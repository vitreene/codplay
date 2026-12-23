import type { MediaSync } from '../media'

/** Clock relationship of a sound; `independent` is not offered, a sound has no native controls. */
export type SoundSync = Exclude<MediaSync, 'independent'>

/** Initial author profile of a sound perso: one decoded source played by Web Audio. */
export type SoundInitial = Readonly<{
  src: string
  sync?: SoundSync
  /** Starting gain, from 0 to 1, full by default; afterwards the volume changes by transitions. */
  volume?: number
}>

/** Action patch accepted by a sound perso: its commands are carried by `broadcast`. */
export type SoundAction = Readonly<Record<never, never>>

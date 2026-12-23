/**
 * Every mood an author can name: TalkingHead's eight, then the catalogue moods
 * TalkingHead lacks. These take the baseline of the catalogue and the idle
 * animations of `neutral`.
 */
import type { MoodTemplate } from '../anim/anim-template'
import { AVATAR_MOOD_MOTION_NAMES, getAvatarMoodBaseline } from '../gesture/motion-catalog'
import { TH_MOODS } from './th-moods'

/** Moods keyed by name; the key set is `AVATAR_MOOD_MOTION_NAMES`. */
export const AVATAR_MOODS: Readonly<Record<string, MoodTemplate>> = Object.fromEntries(
  AVATAR_MOOD_MOTION_NAMES.map((name) => [
    name,
    TH_MOODS[name] ?? { baseline: getAvatarMoodBaseline(name) ?? {}, anims: TH_MOODS.neutral!.anims },
  ]),
)

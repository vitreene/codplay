/**
 * Animation template shape of TalkingHead (`animFactory`, talkinghead.mjs
 * l. 2227-2339) and of the MotionEngine catalogue. Variants that TalkingHead
 * stores as direct keys (`idle`, `speaking`, `M`, `full`, …) live under `variants`.
 */

/** A fixed number, or a random range `[min, max, skew?, samples?]` drawn by `gaussianRandom`. */
export type AnimNumber = number | readonly number[]

/** One keyframe value of a channel; `null` means "start from the current value". */
export type AnimValue = number | string | boolean | null | readonly unknown[] | Readonly<Record<string, unknown>>

/** One animation template. */
export type AnimTemplate = Readonly<{
  name?: string
  /** Probability of this alternative inside its parent's `alt` list. */
  p?: number
  delay?: AnimNumber
  /** Durations between keyframes, in ms. */
  dt?: readonly AnimNumber[]
  /** Keyframe values per channel. */
  vs?: Readonly<Record<string, readonly AnimValue[]>>
  alt?: readonly AnimTemplate[]
  /** Share of any added duration given to each segment (MotionEngine `rescale`). */
  rescale?: readonly number[]
  /**
   * MotionEngine: the head and body rotation keyframes of this animation ease
   * with a smoothstep instead of the default sigmoid (body.js l. 11 and 170).
   */
  smoothRotations?: boolean
  variants?: Readonly<Record<string, AnimTemplate>>
}>

/** A mood: the morph baseline it sets and the idle animations it runs on a loop. */
export type MoodTemplate = Readonly<{
  baseline: Readonly<Record<string, number>>
  anims: readonly AnimTemplate[]
}>

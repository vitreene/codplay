/**
 * What the feature persos tell the controller. A contribution only lists the
 * occurrences a perso received, sorted by start time. It is a pure function of
 * the perso's `activeActions`, `state` and `initial`, and keeps no value: the
 * controller turns it into animation at any time `t`, so Play and Seek give the
 * same result.
 */

/** Identity of one occurrence: `${startAt}:${eventSeq ?? ''}:${declarationPath?.join('.') ?? ''}`. */
export type AvatarOccurrenceKey = string

/** A mood change. Without `durationMs` the baseline follows TalkingHead's smoothing. */
export type MoodOccurrence = Readonly<{ at: number; name: string; durationMs?: number }>

/** A face and head expression of the catalogue. `released` is the time a release cut it short. */
export type ExpressionOccurrence = Readonly<{
  at: number
  key: AvatarOccurrenceKey
  name: string
  durationMs?: number
  released?: number
}>

/** A hand gesture: a TalkingHead template or an entry of the catalogue. */
export type GestureOccurrence = Readonly<{
  at: number
  key: AvatarOccurrenceKey
  name: string
  durationMs?: number
  mirror: boolean
  released?: number
}>

/** Talking hands switched on or off. */
export type TalkingHandsOccurrence = Readonly<{ at: number; enabled: boolean }>

/** One hand reaching for a perso; `targetId` null lets the arm go. */
export type ReachOccurrence = Readonly<{
  at: number
  targetId: string | null
  hand: 'left' | 'right'
  durationMs: number
}>

/** A clip, a posture, or the release of either. */
export type MotionOccurrence = Readonly<{
  at: number
  kind: 'clip' | 'posture' | 'release'
  name?: string
  speed?: number
  loop?: boolean
  durationMs?: number
}>

/** Where the avatar looks. */
export type GazeOccurrence = Readonly<{
  at: number
  mode: 'camera' | 'target' | 'ahead' | 'off'
  targetId?: string
  durationMs?: number
}>

/** One viseme envelope: it rises, peaks and falls around `at`. */
export type VisemeOccurrence = Readonly<{ at: number; viseme: string; durationMs: number; weight: number }>

/** The switches of the idle perso. */
export type IdleSettings = Readonly<{
  blink: boolean
  breathe: boolean
  headDrift: boolean
  eyes: boolean
  posture: boolean
  variation: boolean
  pose: string
}>

/** Everything one perso contributes. Every list is sorted by `at`. */
export type AvatarContribution = Readonly<{
  persoId: string
  mood?: readonly MoodOccurrence[]
  expressions?: readonly ExpressionOccurrence[]
  gestures?: readonly GestureOccurrence[]
  talkingHands?: readonly TalkingHandsOccurrence[]
  reaches?: readonly ReachOccurrence[]
  motions?: readonly MotionOccurrence[]
  gaze?: readonly GazeOccurrence[]
  visemes?: readonly VisemeOccurrence[]
  idle?: IdleSettings
}>

/** The capability the central avatar publishes to its feature persos. */
export type AvatarTarget = Readonly<{
  /** Replaces what the perso contributed before. */
  contribute: (contribution: AvatarContribution) => void
  /** Removes everything the perso contributed. */
  withdraw: (persoId: string) => void
}>

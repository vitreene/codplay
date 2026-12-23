/** Public authoring types for the Avatar component family. */
import type { PersoInitialCommon } from 'codplay'
import type { RetargetConfig } from '../model/retargeter'

/** Supported external animation container understood by the Avatar loader. */
export type AvatarAnimationFormat = 'glb' | 'fbx'

/** One animation resource associated with the central Avatar model. */
export type AvatarAnimationSource = Readonly<{
  /** URL of a preloaded GLB or FBX animation resource. */
  src: string
  /** Container format; inferred from `src` when omitted. */
  format?: AvatarAnimationFormat
  /** Clip name or zero-based clip index inside the resource. */
  clip?: string | number
  /** Position scale applied to imported animation tracks. */
  scale?: number
}>

/** Stable author data used to load one Avatar model into a Three host. */
export type AvatarInitial = PersoInitialCommon & Readonly<{
  /** URL of the prepared Avatar model resource. */
  src: string
  /** Prefix used to resolve the model morph targets. */
  morphPrefix?: string
  /** Bone and model adjustment configuration applied before the rest pose is read. */
  retarget?: RetargetConfig
  /** Mood the avatar starts in; its morph baseline applies from time 0. */
  mood?: string
  /** Body type, which picks the variants of the animations that differ between male and female models. */
  body?: 'M' | 'F'
  /** Initial rotation around the model's vertical axis, in radians. */
  modelRotationY?: number
  /** Initial local position of the model inside its Three host. */
  position?: readonly [number, number, number]
  /** Named animation clips loaded with this Avatar model, played by `avatar-motion`. */
  animations?: Readonly<Record<string, AvatarAnimationSource>>
}>

/** Mood contribution attached to one Avatar target. */
export type AvatarMoodInitial = PersoInitialCommon & Readonly<{
  /** A mood the perso sets at time 0, on top of the avatar's own. */
  mood?: string
  /** Transition duration used when a mood action has none. */
  durationMs?: number
}>

/** Face and head expressions attached to one Avatar target. */
export type AvatarExpressionInitial = PersoInitialCommon & Readonly<{
  /** An expression played from time 0, or null for none. */
  expression?: string | null
}>

/** Lip-sync contribution attached to one Avatar target. */
export type AvatarLipSyncInitial = PersoInitialCommon & Readonly<{
  /** Multiplier applied to the intensity of every viseme without a `weight`. */
  weight?: number
  /** Length of a viseme without a `durationMs`. */
  durationMs?: number
}>

/** Hands, gestures and reaching arms attached to one Avatar target. */
export type AvatarGestureInitial = PersoInitialCommon & Readonly<{
  /** Whether the hands move while the avatar speaks; true like TalkingHead. */
  talkingHands?: boolean
}>

/** Idle behaviour of one Avatar target: switches of the animations each mood brings. */
export type AvatarIdleInitial = PersoInitialCommon & Readonly<{
  /** Pose the body starts in. */
  pose?: string
  /** Eye blinking. */
  blink?: boolean
  /** Chest breathing. */
  breathe?: boolean
  /** Slow drift of the head and body. */
  headDrift?: boolean
  /** Wandering eyes. */
  eyes?: boolean
  /** Spontaneous changes of posture. */
  posture?: boolean
  /** Small random changes of the mouth and brows. */
  variation?: boolean
}>

/** Gaze contribution attached to one Avatar target. */
export type AvatarGazeInitial = PersoInitialCommon & Readonly<{
  /** Whether the avatar looks at the camera from time 0; unset leaves it to the short looks of speech and expressions. */
  enabled?: boolean
  /** Duration of the turn of a gaze action without a `durationMs`. */
  durationMs?: number
}>

/** Clips and postures attached to one Avatar target. */
export type AvatarMotionInitial = PersoInitialCommon & Readonly<{
  /** A clip or posture played from time 0, or null for none. */
  motion?: string | null
  /** Playback speed of the clips of this perso. */
  speed?: number
  /** Whether the clips of this perso loop. */
  loop?: boolean
}>

/** Data of `avatar:mood:<name>`. */
export type AvatarMoodAction = Readonly<{ durationMs?: number }>

/** Data of `avatar:expression:<name>`. */
export type AvatarExpressionAction = Readonly<{ durationMs?: number }>

/** Data of `avatar:viseme`. */
export type AvatarLipSyncAction = Readonly<{
  /** Canonical viseme, or null for a pause. */
  viseme: string | null
  /** Duration of the viseme; required unless the perso has an initial `durationMs`. */
  durationMs?: number
  /** Multiplier applied to the intensity of the viseme. */
  weight?: number
}>

/** Data of `avatar:gesture:<name>`. */
export type AvatarGestureAction = Readonly<{
  /** How long the gesture is held before the arms let go. */
  durationMs?: number
  /** Whether the gesture is made with the other hand. */
  mirror?: boolean
}>

/** Data of `avatar:reach:<persoId>` and `avatar:reach:release`. */
export type AvatarReachAction = Readonly<{
  /** Which arm reaches or lets go; the right one to reach, both to let go. */
  hand?: 'left' | 'right'
  /** Time the arm takes. */
  durationMs?: number
}>

/** Data of `avatar:gaze:*`. */
export type AvatarGazeAction = Readonly<{ durationMs?: number }>

/** Data of `avatar:motion:<name>` and `avatar:motion:release`. */
export type AvatarMotionAction = Readonly<{
  /** Playback speed of the clip. */
  speed?: number
  /** Whether the clip repeats until released. */
  loop?: boolean
  /** Time the body takes to come back, for a release. */
  durationMs?: number
}>

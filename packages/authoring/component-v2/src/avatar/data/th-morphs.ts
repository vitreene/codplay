/**
 * Morph target tables of TalkingHead (talkinghead.mjs l. 695-752 and the
 * per-morph setup of l. 1335-1360): which morphs are virtual, how fast each one
 * eases, its baseline and its range, which ones the idle variation draws from,
 * and the ARKit-style morphs a model may lack.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import { MORPH_ACC_DEFAULT, MORPH_ACC_FAST, MORPH_MAXV_BODY, MORPH_MAXV_DEFAULT } from '../config/avatar-config'

/** Morphs that exist only in the controller: they move bones, never a mesh (`mtCustoms`). */
export const VIRTUAL_MORPHS: readonly string[] = [
  'handFistLeft',
  'handFistRight',
  'bodyRotateX',
  'bodyRotateY',
  'bodyRotateZ',
  'headRotateX',
  'headRotateY',
  'headRotateZ',
  'chestInhale',
]

/** Morphs with the fast acceleration (`mtAccExceptions`): eyelids and eye-look. */
const FAST_MORPHS: ReadonlySet<string> = new Set([
  'eyeBlinkLeft',
  'eyeBlinkRight',
  'eyeLookOutLeft',
  'eyeLookInLeft',
  'eyeLookOutRight',
  'eyeLookInRight',
])

/** Morphs with the slow maximum velocity (`mtMaxVExceptions`). */
const BODY_MORPHS: ReadonlySet<string> = new Set(['bodyRotateX', 'bodyRotateY', 'bodyRotateZ'])

/** Morphs that have no baseline: they keep their last value (`mtBaselineExceptions`, all `null`). */
const HOLD_MORPHS: ReadonlySet<string> = new Set([
  'bodyRotateX',
  'bodyRotateY',
  'bodyRotateZ',
  'eyeLookOutLeft',
  'eyeLookInLeft',
  'eyeLookOutRight',
  'eyeLookInRight',
  'eyesLookDown',
  'eyesLookUp',
])

/** Morphs that may go below zero (`mtMinExceptions`). */
const SIGNED_MORPHS: ReadonlySet<string> = new Set([
  'bodyRotateX',
  'bodyRotateY',
  'bodyRotateZ',
  'headRotateX',
  'headRotateY',
  'headRotateZ',
])

/** Morphs the idle expression variation draws from (`mtRandomized`). */
export const RANDOMIZED_MORPHS: readonly string[] = [
  'mouthDimpleLeft',
  'mouthDimpleRight',
  'mouthLeft',
  'mouthPressLeft',
  'mouthPressRight',
  'mouthStretchLeft',
  'mouthStretchRight',
  'mouthShrugLower',
  'mouthShrugUpper',
  'noseSneerLeft',
  'noseSneerRight',
  'mouthRollLower',
  'mouthRollUpper',
  'browDownLeft',
  'browDownRight',
  'browOuterUpLeft',
  'browOuterUpRight',
  'cheekPuff',
  'cheekSquintLeft',
  'cheekSquintRight',
]

/** A morph a model may lack, written as a mix of ARKit morphs (`mtExtras`). */
export type MorphExtra = Readonly<{ key: string; mix: Readonly<Record<string, number>> }>

/** Ready Player Me extras, built from ARKit morphs when the model does not have them. */
export const MORPH_EXTRAS: readonly MorphExtra[] = [
  { key: 'mouthOpen', mix: { jawOpen: 0.5 } },
  { key: 'mouthSmile', mix: { mouthSmileLeft: 0.8, mouthSmileRight: 0.8 } },
  { key: 'eyesClosed', mix: { eyeBlinkLeft: 1, eyeBlinkRight: 1 } },
  { key: 'eyesLookUp', mix: { eyeLookUpLeft: 1, eyeLookUpRight: 1 } },
  { key: 'eyesLookDown', mix: { eyeLookDownLeft: 1, eyeLookDownRight: 1 } },
]

/** Acceleration of one morph, per ms². */
export function morphAcceleration(name: string): number {
  return FAST_MORPHS.has(name) ? MORPH_ACC_FAST : MORPH_ACC_DEFAULT
}

/** Maximum velocity of one morph, per ms. */
export function morphMaxVelocity(name: string): number {
  return BODY_MORPHS.has(name) ? MORPH_MAXV_BODY : MORPH_MAXV_DEFAULT
}

/** Lowest value of one morph. */
export function morphMin(name: string): number {
  return SIGNED_MORPHS.has(name) ? -1 : 0
}

/** Highest value of one morph. */
export const MORPH_MAX = 1

/**
 * Baseline of one morph (TalkingHead `setMood`, l. 2084-2110): the mood's own
 * value, else 0. `null` for the morphs that keep their last value. The avatar
 * baseline of TalkingHead has no counterpart here.
 */
export function morphBaseline(name: string, moodBaseline: Readonly<Record<string, number>>): number | null {
  if (Object.hasOwn(moodBaseline, name)) return moodBaseline[name]!
  return HOLD_MORPHS.has(name) ? null : 0
}

/**
 * Baseline as `animFactory` reads it (TalkingHead `getBaselineValue`,
 * l. 2126-2146): `eyesRotateX` and `eyesRotateY` are the difference of their
 * two split morphs. `undefined` for a channel that is not a morph; a `null`
 * baseline counts as 0 when it is added to a value.
 */
export function baselineValue(
  name: string,
  baselineOf: (morph: string) => number | null | undefined,
): number | null | undefined {
  if (name === 'eyesRotateY') return (baselineOf('eyeLookOutLeft') ?? 0) - (baselineOf('eyeLookInLeft') ?? 0)
  if (name === 'eyesRotateX') return (baselineOf('eyesLookDown') ?? 0) - (baselineOf('eyesLookUp') ?? 0)
  return baselineOf(name)
}

const ROTATION_MORPH = /^(head|body)Rotate[XYZ]$/

/** Whether a morph is one of the head or body rotations that MotionEngine eases with a smoothstep. */
export function isRotationMorph(name: string): boolean {
  return ROTATION_MORPH.test(name)
}

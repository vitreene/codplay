/**
 * The morph values TalkingHead computes from the rest of the state after the
 * animations: eye contact (`animate`, l. 2631-2653), the limits of the eyelids
 * (`mtLimits`, l. 723-726) and the range of every morph.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { Euler, Quaternion } from 'three'
import {
  EYE_CONTACT_LIMIT,
  EYE_CONTACT_X_GAIN,
  EYE_CONTACT_X_OFFSET,
  EYE_CONTACT_Y_GAIN,
  EYELID_FOLLOW_GAIN,
} from '../config/avatar-config'
import { MORPH_MAX, morphMin } from '../data/th-morphs'

function limit(value: number): number {
  return Math.max(-EYE_CONTACT_LIMIT, Math.min(EYE_CONTACT_LIMIT, value))
}

/**
 * Eye contact: the eyes follow where the head points, so they keep meeting the
 * camera while the head turns. `head` is the Head bone as written, the turns
 * of the virtual morphs included: TalkingHead reads the bone (l. 2642). It overrides the animations without smoothing
 * (plan, deviation 2). `euler` is scratch space.
 */
export function applyEyeContact(head: Quaternion, euler: Euler, values: Record<string, number>): void {
  euler.setFromQuaternion(head)
  const x = limit(EYE_CONTACT_X_GAIN * euler.x + EYE_CONTACT_X_OFFSET)
  const y = limit(EYE_CONTACT_Y_GAIN * euler.y)
  values.eyesLookDown = x < 0 ? -x : 0
  values.eyesLookUp = x < 0 ? 0 : x
  values.eyeLookInLeft = y < 0 ? -y : 0
  values.eyeLookOutLeft = y < 0 ? 0 : y
  values.eyeLookInRight = y < 0 ? 0 : y
  values.eyeLookOutRight = y < 0 ? -y : 0
}

/** The eyelids close at least as far as the gaze and brow are lowered; then every morph is kept in its range. */
export function limitMorphs(values: Record<string, number>): void {
  const closed = values.eyesClosed ?? 0
  const follow = (side: 'Left' | 'Right'): number => (EYELID_FOLLOW_GAIN * ((values.eyesLookDown ?? 0) + (values[`browDown${side}`] ?? 0))) / 2
  for (const side of ['Left', 'Right'] as const) {
    const name = `eyeBlink${side}`
    values[name] = Math.max(values[name] ?? 0, follow(side)) - closed
  }
  clampMorphs(values)
}

/** Keeps every morph in its range. */
export function clampMorphs(values: Record<string, number>): void {
  for (const name of Object.keys(values)) values[name] = Math.min(MORPH_MAX, Math.max(morphMin(name), values[name]!))
}

import { FRAME_MS, MORPH_SNAP_DISTANCE } from '../config/avatar-config'
import { sigmoid5 } from './easing'

/**
 * Closed forms of TalkingHead's frame-by-frame integrators, evaluated at its
 * reference frame rate (`MODEL_FPS`). They return exactly what TalkingHead
 * holds after `n` reference frames, and interpolate linearly between frames,
 * so a value depends only on the time since its change.
 */

/** Sum of the exponent of the morph relaxation after `frames` reference frames. */
function relaxExponent(frames: number, acc: number, maxv: number): number {
  const rampFrames = Math.ceil(maxv / (acc * FRAME_MS) - 1e-9)
  let exponent = 0
  for (let frame = 1; frame <= frames; frame += 1) {
    exponent += acc * FRAME_MS * Math.min(frame, rampFrames) * FRAME_MS
  }
  return exponent
}

/**
 * Fraction of the distance to its target a morph has covered `elapsedMs` after
 * a change, for TalkingHead's velocity-limited exponential smoothing
 * (`updateMorphTargets`, l. 1727-1755). `acc` and `maxv` are per ms.
 */
export function relaxProgress(elapsedMs: number, acc: number, maxv: number): number {
  if (elapsedMs <= 0) return 0
  const position = elapsedMs / FRAME_MS
  const frame = Math.floor(position)
  const from = relaxExponent(frame, acc, maxv)
  const to = relaxExponent(frame + 1, acc, maxv)
  return 1 - Math.exp(-(from + (to - from) * (position - frame)))
}

/**
 * Value of a morph relaxing from `from` to `to`. TalkingHead tests its snap
 * distance on the value of the previous frame, so the jump to the target comes
 * one reference frame after the value gets close enough.
 */
export function relaxToward(from: number, to: number, elapsedMs: number, acc: number, maxv: number): number {
  if (elapsedMs <= 0) return from
  const previous = from + (to - from) * relaxProgress(elapsedMs - FRAME_MS, acc, maxv)
  if (Math.abs(to - previous) < MORPH_SNAP_DISTANCE) return to
  return from + (to - from) * relaxProgress(elapsedMs, acc, maxv)
}

/** Fraction of the remaining pose distance left after `frames` frames of a `durationMs` pose transition. */
function poseRemaining(frames: number, durationMs: number): number {
  let remaining = 1
  for (let frame = 1; frame <= frames; frame += 1) {
    const alpha = (frame * FRAME_MS) / durationMs
    if (alpha > 1) return 0
    remaining *= 1 - sigmoid5(alpha)
  }
  return remaining
}

/**
 * Fraction of a pose change completed `elapsedMs` after it started, for
 * TalkingHead's in-place `slerp(base, target, ease(alpha))` per frame
 * (`updatePoseBase`, l. 1613-1629). Reaches 1 once `elapsedMs` exceeds the duration.
 */
export function poseProgress(elapsedMs: number, durationMs: number): number {
  if (elapsedMs <= 0) return 0
  if (elapsedMs >= durationMs) return 1
  const position = elapsedMs / FRAME_MS
  const frame = Math.floor(position)
  const from = poseRemaining(frame, durationMs)
  const to = poseRemaining(frame + 1, durationMs)
  return 1 - (from + (to - from) * (position - frame))
}

/**
 * Time after which a morph easing over a distance of at most `distance` has
 * snapped onto its target: the first frame whose remaining distance is under
 * the snap distance, plus the frame the snap waits for.
 */
export function relaxSettleMs(acc: number, maxv: number, distance: number): number {
  for (let frame = 1; ; frame += 1) {
    if (distance * (1 - relaxProgress(frame * FRAME_MS, acc, maxv)) < MORPH_SNAP_DISTANCE) return (frame + 1) * FRAME_MS
  }
}

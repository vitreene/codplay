/**
 * Procedural oscillation laid over the bones while a catalogue motion plays
 * (MotionEngine `Oscillation`, body.js l. 241-258). It runs on its own clock,
 * so it can start late and outlast the motion that carries it.
 *
 * Attribution: MotionEngine by lhupyn (MIT).
 */
import { OVERLAY_RAMP_MS } from '../config/avatar-config'

/** One bone of an overlay. */
export type AvatarOverlayBone = Readonly<{
  /** Angular frequency, in rad/s. */
  freq: number
  /** Rotation amplitude per axis, in radians. */
  amp: readonly number[]
  /** Phase added to the z axis. */
  phase?: number
  /** Named hand-written movement instead of an oscillation (`jump`). */
  custom?: string
}>

/** A set of bone oscillations. */
export type AvatarOverlay = Readonly<{
  bones: Readonly<Record<string, AvatarOverlayBone>>
  /** Wait before the overlay starts, in ms. */
  delay: number
  /** Length of the overlay once started, in ms. */
  duration: number
}>

type Vec3 = Readonly<{ x: number; y: number; z: number }>

/** Bone offsets of one overlay frame. */
export type AvatarOverlayFrame = Readonly<Record<string, Readonly<{ rotation?: Vec3; position?: Vec3 }>>>

/** Height of the `jump` movement, in model units. */
const JUMP_HEIGHT = 0.12

/**
 * Samples an overlay `timeMs` after its motion started. Returns `null` before
 * `delay` and after `delay + duration`.
 */
export function sampleOverlay(overlay: AvatarOverlay, timeMs: number): AvatarOverlayFrame | null {
  const elapsed = timeMs - overlay.delay
  if (elapsed < 0 || elapsed > overlay.duration || overlay.duration <= 0) return null

  const envelope = Math.min(elapsed / OVERLAY_RAMP_MS, 1) * Math.min((overlay.duration - elapsed) / OVERLAY_RAMP_MS, 1)
  const seconds = elapsed / 1000
  const frame: Record<string, { rotation?: Vec3; position?: Vec3 }> = {}
  for (const [bone, motion] of Object.entries(overlay.bones)) {
    if (motion.custom === 'jump') {
      frame[bone] = { position: { x: 0, y: Math.sin((elapsed / overlay.duration) * Math.PI) * JUMP_HEIGHT, z: 0 } }
      continue
    }
    const signal = Math.sin(seconds * motion.freq) * envelope
    const phased = Math.sin(seconds * motion.freq + (motion.phase ?? 0)) * envelope
    frame[bone] = {
      rotation: { x: signal * (motion.amp[0] ?? 0), y: signal * (motion.amp[1] ?? 0), z: phased * (motion.amp[2] ?? 0) },
    }
  }
  return frame
}

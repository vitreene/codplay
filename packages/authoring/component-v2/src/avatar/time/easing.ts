import { EASING_SHARPNESS } from '../config/avatar-config'

/** Sigmoid ease in/out over [0, 1], as TalkingHead `sigmoidFactory` (l. 2382-2386). */
export function sigmoidFactory(sharpness: number): (t: number) => number {
  const base = (t: number): number => 1 / (1 + Math.exp(-sharpness * t)) - 0.5
  const correction = 0.5 / base(1)
  return (t) => correction * base(2 * Math.max(Math.min(t, 1), 0) - 1) + 0.5
}

/** TalkingHead's default ease (`sigmoidFactory(5)`). */
export const sigmoid5 = sigmoidFactory(EASING_SHARPNESS)

/** Smoothstep, the curve MotionEngine uses for head and torso keyframes (body.js l. 11). */
export function smoothstep(x: number): number {
  return x * x * (3 - 2 * x)
}

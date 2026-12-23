import type { AnimInstance } from './anim-instance'

/**
 * Fits an instance to an authored duration, as MotionEngine `rescale` and
 * TalkingHead `playGesture` (l. 4661-4681) intend: a longer duration gives each
 * segment a share of the added time (`rescale`, or proportional to its length
 * when absent); a shorter one scales every segment uniformly.
 * The added time accumulates, so the last keyframe lands exactly on `durationMs`.
 */
export function fitDuration(instance: AnimInstance, durationMs: number, rescale?: readonly number[]): AnimInstance {
  const first = instance.ts[0]!
  const total = instance.ts[instance.ts.length - 1]! - first
  if (total <= 0) return instance
  const excess = durationMs - total
  if (excess === 0) return instance
  if (excess < 0) {
    const scale = durationMs / total
    return { ...instance, ts: instance.ts.map((time) => first + scale * (time - first)) }
  }
  const shares = rescale ?? instance.ts.slice(1).map((time, index) => (time - instance.ts[index]!) / total)
  const ts = [first]
  for (let index = 1; index < instance.ts.length; index += 1) {
    const segment = instance.ts[index]! - instance.ts[index - 1]!
    ts.push(ts[index - 1]! + segment + (shares[index - 1] ?? 0) * excess)
  }
  return { ...instance, ts }
}

import { poseProgress } from '../time/th-curves'
import type { ReachOccurrence } from './contribution'

/** Where one arm reaches at a time: how far it has gone (0 to 1), and for whom. */
export type ReachState = Readonly<{ weight: number; targetId: string | null }>

/**
 * The arm moves toward its target, or back, by `poseProgress` over the
 * duration of each occurrence; an occurrence that comes first interrupts the
 * one before it from where that one had got to. The target is the last perso
 * reached for, which a release lets go of while the arm is still coming back.
 */
export function reachState(occurrences: readonly ReachOccurrence[], timeMs: number): ReachState {
  let weight = 0
  let targetId: string | null = null
  let segment: { at: number; from: number; to: number; durationMs: number } | undefined
  const at = (time: number): number => (segment === undefined ? 0 : segment.from + (segment.to - segment.from) * poseProgress(time - segment.at, segment.durationMs))
  for (const occurrence of occurrences) {
    if (occurrence.at > timeMs) break
    weight = at(occurrence.at)
    segment = { at: occurrence.at, from: weight, to: occurrence.targetId === null ? 0 : 1, durationMs: occurrence.durationMs }
    if (occurrence.targetId !== null) targetId = occurrence.targetId
  }
  return { weight: at(timeMs), targetId }
}

/**
 * The mood of the avatar over time: which mood holds at each instant, and the
 * morph baseline it gives. A mood change restarts the resting animations of the
 * mood (TalkingHead `setMood`, l. 2084-2110).
 */
import { AVATAR_MOODS } from '../data/avatar-moods'
import { baselineValue, morphBaseline } from '../data/th-morphs'
import type { MoodOccurrence } from './contribution'

/** One mood, from the instant it was set; the initial one is set at minus infinity. */
export type MoodStep = Readonly<{ at: number; name: string; durationMs?: number }>

/** The sequence of moods, the initial one first. */
export class MoodTimeline {
  readonly steps: readonly MoodStep[]

  /**
   * Builds the steps from the initial mood and every mood occurrence, in time
   * order. A mood set at 0 is a change like any other: the morphs ease from
   * the initial mood toward it.
   */
  constructor(initial: string, occurrences: readonly MoodOccurrence[]) {
    this.steps = [{ at: -Infinity, name: initial }, ...[...occurrences].sort((a, b) => a.at - b.at)]
  }

  /** Index of the step that holds at `timeMs`; with `before`, the one that held just before it. */
  indexAt(timeMs: number, before = false): number {
    let index = 0
    for (let candidate = 1; candidate < this.steps.length; candidate += 1) {
      const at = this.steps[candidate]!.at
      if (before ? at < timeMs : at <= timeMs) index = candidate
      else break
    }
    return index
  }

  /** Baseline of a morph under the mood of step `index`, as TalkingHead `getBaselineValue` reads it. */
  baselineOf(morph: string, index: number): number | null | undefined {
    const baseline = AVATAR_MOODS[this.steps[index]!.name]!.baseline
    return baselineValue(morph, (name) => morphBaseline(name, baseline))
  }
}

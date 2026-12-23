/**
 * Speech as the controller needs it: the viseme animations, and when the
 * avatar is speaking. TalkingHead knows both from the audio; here the visemes
 * are all there is, so the avatar speaks from the first viseme of a run to the
 * end of the last, and a pause shorter than `SPEAKING_GAP_MS` does not end it.
 */
import { SPEAKING_GAP_MS } from '../config/avatar-config'
import type { AnimInstance } from '../anim/anim-instance'
import type { VisemeOccurrence } from './contribution'

/** A run of visemes. */
export type SpeechSegment = Readonly<{ start: number; end: number }>

/** Visemes that close the lips peak higher (TalkingHead l. 3164-3169). */
const STRONG_VISEMES: ReadonlySet<string> = new Set(['PP', 'FF'])
const STRONG_PEAK = 0.9
const PEAK = 0.6

/** The animation of one viseme: it rises over 7/6 of its duration, peaks, and falls over the full duration. */
export function visemeInstance(occurrence: VisemeOccurrence): AnimInstance {
  const { at, durationMs: d, viseme, weight } = occurrence
  const peak = (STRONG_VISEMES.has(viseme) ? STRONG_PEAK : PEAK) * weight
  return {
    template: { name: 'viseme' },
    ts: [at - (2 * d) / 3, at + d / 2, at + (3 * d) / 2],
    vs: { [`viseme_${viseme}`]: [null, peak, 0] },
  }
}

/** Visemes, their animations, and the speech segments they make. */
export class SpeechTimeline {
  readonly instances: readonly AnimInstance[]
  readonly segments: readonly SpeechSegment[]

  /** Builds both from the viseme occurrences of every lip-sync perso. */
  constructor(visemes: readonly VisemeOccurrence[]) {
    this.instances = [...visemes].sort((a, b) => a.at - b.at).map(visemeInstance)
    this.segments = mergeEnvelopes(this.instances.map((instance) => ({
      start: instance.ts[0]!,
      end: instance.ts[2]!,
    })))
  }

  /** Whether the avatar is speaking at `timeMs`. */
  speakingAt(timeMs: number): boolean {
    return this.segments.some((segment) => timeMs >= segment.start && timeMs < segment.end)
  }
}

/** Joins envelopes that overlap or are closer than the speaking gap. */
function mergeEnvelopes(envelopes: readonly SpeechSegment[]): SpeechSegment[] {
  const sorted = [...envelopes].sort((a, b) => a.start - b.start)
  const merged: { start: number; end: number }[] = []
  for (const envelope of sorted) {
    const last = merged[merged.length - 1]
    if (last !== undefined && envelope.start - last.end < SPEAKING_GAP_MS) last.end = Math.max(last.end, envelope.end)
    else merged.push({ ...envelope })
  }
  return merged
}

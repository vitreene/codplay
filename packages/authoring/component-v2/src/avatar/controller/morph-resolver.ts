/**
 * The value of every facial and virtual morph at any time, from the animation
 * queue, the mood baseline and the idle variation. TalkingHead moves a morph
 * one frame at a time (`updateMorphTargets`, l. 1652-1760): an animation sets
 * it directly while it runs, and when none does the morph eases toward its
 * resting value. Here both are closed forms of the time since the last change,
 * so a value depends on the timeline alone.
 *
 * A value looks back `MORPH_HISTORY_MS` for what it eases from; what moved
 * earlier counts as settled. The stretch is fixed, so the result does not
 * depend on which times were asked for before.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import { MORPH_HISTORY_MS, VARIATION_HISTORY_MS } from '../config/avatar-config'
import { isRotationMorph, morphAcceleration, morphMaxVelocity } from '../data/th-morphs'
import type { AnimInstance } from '../anim/anim-instance'
import { sigmoid5, smoothstep } from '../time/easing'
import { relaxSettleMs, relaxToward } from '../time/th-curves'
import type { AnimEntry } from './anim-entry'
import type { ExpressionVariation } from './expression-variation'
import type { MoodTimeline } from './mood-timeline'

/** Just before a time, for "the value an instant earlier". */
const EPSILON = 1e-6

/** Largest distance a morph can ease over (the virtual morphs go from -1 to 1). */
const LARGEST_DISTANCE = 2

/** What moves the resting value a morph eases toward. */
type Change = Readonly<{ at: number; kind: 'end' | 'mood' | 'draw'; offset: number; durationMs?: number }>

/** Resolves morph values over the animation queue. */
export class MorphResolver {
  private readonly entries: () => readonly AnimEntry[]
  private readonly moods: MoodTimeline
  private readonly variation: ExpressionVariation | undefined
  private readonly memo = new Map<string, number>()
  private readonly settle = new Map<string, number>()
  private floor = -Infinity

  /** Reads the queue through `entries`, which lists it by priority, lowest first. */
  constructor(entries: () => readonly AnimEntry[], moods: MoodTimeline, variation: ExpressionVariation | undefined) {
    this.entries = entries
    this.moods = moods
    this.variation = variation
  }

  /** Forgets what was worked out; call when the queue changes. */
  reset(): void {
    this.memo.clear()
    this.floor = -Infinity
  }

  /** Value of a morph at `timeMs`. */
  valueAt(morph: string, timeMs: number): number {
    const floor = timeMs - MORPH_HISTORY_MS
    if (floor !== this.floor) {
      this.floor = floor
      this.memo.clear()
    }
    return this.resolve(morph, timeMs, false)
  }

  /**
   * Value of a morph the instant before `timeMs`: what an animation starting
   * then replaces. `includeEnd` reads an instance ending at `timeMs` at its
   * end; a frame starting inside its own instance reads it as it was.
   */
  private valueBefore(morph: string, timeMs: number, includeEnd = true): number {
    const key = `${morph}@${timeMs}@${includeEnd}`
    let value = this.memo.get(key)
    if (value === undefined) {
      value = this.resolve(morph, timeMs - EPSILON, includeEnd)
      this.memo.set(key, value)
    }
    return value
  }

  /** The animated value, or the eased resting value when nothing animates the morph. */
  private resolve(morph: string, timeMs: number, includeEnd: boolean): number {
    return this.drivenValue(morph, timeMs, includeEnd) ?? this.restingValue(morph, timeMs)
  }

  /** Value from the highest-priority running instance that sets the morph, if any. */
  private drivenValue(morph: string, timeMs: number, includeEnd: boolean): number | undefined {
    const entries = this.entries()
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const instance = entries[index]!.activeAt(timeMs)
      if (instance === undefined || instance.vs[morph] === undefined) continue
      const at = includeEnd ? Math.min(timeMs + EPSILON, instance.ts[instance.ts.length - 1]!) : timeMs
      const value = this.keyframeValue(instance, morph, at)
      if (value !== undefined) return value
    }
    return undefined
  }

  /** Value of one instance's column at `timeMs`, or `undefined` while its next keyframe is empty. */
  private keyframeValue(instance: AnimInstance, morph: string, timeMs: number): number | undefined {
    const column = instance.vs[morph]!
    const last = instance.ts.length - 1
    let frame = 0
    while (frame < last && instance.ts[frame + 1]! <= timeMs) frame += 1
    if (frame === last) return typeof column[frame] === 'number' ? (column[frame] as number) : undefined
    const to = column[frame + 1]
    if (to === null || to === undefined) return undefined
    const span = instance.ts[frame + 1]! - instance.ts[frame]!
    let alpha = span > 1e-4 ? (timeMs - instance.ts[frame]!) / span : 1
    if (alpha >= 1) return to as number
    // An empty start takes the value the morph had when this frame began (TalkingHead l. 2505).
    const from = (column[frame] ?? this.valueBefore(morph, instance.ts[frame]!, frame === 0)) as number
    alpha = instance.template.smoothRotations === true && isRotationMorph(morph) ? smoothstep(alpha) : sigmoid5(alpha)
    return (1 - alpha) * from + alpha * (to as number)
  }

  /** Value of a morph no animation drives: easing from its value at the last change toward its resting value. */
  private restingValue(morph: string, timeMs: number): number {
    const baseline = this.moods.baselineOf(morph, this.moods.indexAt(timeMs))
    if (baseline === null) return this.heldValue(morph, timeMs)
    const change = this.lastChange(morph, timeMs)
    if (change === undefined) return baseline ?? 0
    const target = (this.moods.baselineOf(morph, this.moods.indexAt(change.at)) ?? 0) + change.offset
    const elapsed = timeMs - change.at
    const settled = change.kind === 'mood' && change.durationMs !== undefined ? change.durationMs : this.settleMs(morph)
    if (elapsed >= settled) return target
    const from = this.valueBefore(morph, change.at)
    if (change.kind === 'mood' && change.durationMs !== undefined) {
      return from + (target - from) * sigmoid5(elapsed / change.durationMs)
    }
    return relaxToward(from, target, elapsed, morphAcceleration(morph), morphMaxVelocity(morph))
  }

  /** The value a morph without baseline keeps: where the last animation that set it left off. */
  private heldValue(morph: string, timeMs: number): number {
    let best: { instance: AnimInstance; end: number } | undefined
    for (const entry of this.entries()) {
      const instance = entry.finishedBefore(morph, timeMs)
      if (instance === undefined) continue
      const end = entry.endOf(instance)
      if (best === undefined || end >= best.end) best = { instance, end }
    }
    if (best === undefined) return 0
    return this.keyframeValue(best.instance, morph, best.end) ?? 0
  }

  /** How long a morph takes to reach any target within reach, in ms. */
  private settleMs(morph: string): number {
    let settle = this.settle.get(morph)
    if (settle === undefined) {
      settle = relaxSettleMs(morphAcceleration(morph), morphMaxVelocity(morph), LARGEST_DISTANCE)
      this.settle.set(morph, settle)
    }
    return settle
  }

  /** The latest change at or before `timeMs` that moved the resting value of a morph, within its history. */
  private lastChange(morph: string, timeMs: number): Change | undefined {
    const from = Math.max(this.floor, timeMs - this.settleMs(morph))
    let latest: Change | undefined
    const keep = (change: Change): void => {
      if (change.at >= from && change.at <= timeMs && (latest === undefined || change.at > latest.at)) latest = change
    }
    const step = this.moods.steps[this.moods.indexAt(timeMs)]!
    if (Number.isFinite(step.at)) keep({ at: step.at, kind: 'mood', offset: 0, durationMs: step.durationMs })
    for (const entry of this.entries()) {
      for (const instance of entry.between(from, timeMs)) {
        if (instance.vs[morph] === undefined) continue
        const end = entry.endOf(instance)
        if (end > instance.ts[0]!) keep({ at: end, kind: 'end', offset: 0 })
      }
    }
    for (const draw of this.variation?.between(Math.max(from, timeMs - VARIATION_HISTORY_MS), timeMs) ?? []) {
      if (draw.morph === morph && !this.isDriven(morph, draw.at)) keep({ at: draw.at, kind: 'draw', offset: draw.offset })
    }
    return latest
  }

  /** Whether any running instance sets the morph at `timeMs`. */
  private isDriven(morph: string, timeMs: number): boolean {
    return this.entries().some((entry) => entry.activeAt(timeMs)?.vs[morph] !== undefined)
  }
}

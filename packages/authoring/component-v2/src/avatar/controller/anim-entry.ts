/**
 * One slot of TalkingHead's animation queue: a looping chain of instances (the
 * resting animations of a mood) or a single instance (an expression, a viseme,
 * a look). The queue's order is the priority: when two entries drive the same
 * morph, the one added later wins (TalkingHead `animate`, l. 2455-2477), and a
 * looping entry keeps its place when it starts its next loop.
 */
import type { AnimChain } from '../anim/anim-chain'
import type { AnimInstance } from '../anim/anim-instance'
import type { AnimValue } from '../anim/anim-template'

/** What put an entry in the queue. */
export type EntryKind = 'mood' | 'expression' | 'viseme' | 'look' | 'headmove' | 'hands'

/** A slot of the animation queue. */
export class AnimEntry {
  readonly name: string
  readonly kind: EntryKind
  /** When it entered the queue: its priority, with `order` to break a tie. */
  readonly createdAt: number
  readonly order: number
  /** When it leaves the queue: a mood change, a release, or the next look. */
  until = Infinity

  private readonly chain: AnimChain | undefined
  private single: AnimInstance | undefined

  /** An entry that loops `chain`, or that plays `instance` once. */
  constructor(
    name: string,
    kind: EntryKind,
    createdAt: number,
    order: number,
    source: AnimChain | AnimInstance,
  ) {
    this.name = name
    this.kind = kind
    this.createdAt = createdAt
    this.order = order
    if ('ts' in source) this.single = source
    else this.chain = source
  }

  /** Whether this entry loops. */
  get loops(): boolean {
    return this.chain !== undefined
  }

  /** The instance with that number: a looping entry has as many as needed, a single one has one. */
  instance(index: number): AnimInstance | undefined {
    if (this.chain !== undefined) return this.chain.get(index)
    return index === 0 ? this.single : undefined
  }

  /** The instance running at `timeMs`, once it has started and while the entry is in the queue. */
  activeAt(timeMs: number): AnimInstance | undefined {
    if (timeMs < this.createdAt || timeMs >= this.until) return undefined
    const instance = this.chain?.at(timeMs) ?? this.single
    if (instance === undefined) return undefined
    const end = instance.ts[instance.ts.length - 1]!
    return timeMs >= instance.ts[0]! && timeMs < end ? instance : undefined
  }

  /** The instances that overlap `[fromMs, toMs]` while the entry was in the queue. */
  between(fromMs: number, toMs: number): AnimInstance[] {
    const lastMs = Math.min(toMs, this.until)
    const found = this.chain !== undefined ? this.chain.between(fromMs, lastMs) : this.single === undefined ? [] : [this.single]
    return found.filter((instance) => instance.ts[0]! <= lastMs && instance.ts[instance.ts.length - 1]! >= fromMs)
  }

  /** Replaces the instance of an entry that plays a single one (a look follows its target). */
  setInstance(instance: AnimInstance): void {
    this.single = instance
  }

  /** The latest instance of this entry that set `morph` and was over by `timeMs`. */
  finishedBefore(morph: string, timeMs: number): AnimInstance | undefined {
    if (timeMs < this.createdAt) return undefined
    const done = (instance: AnimInstance): boolean => instance.vs[morph] !== undefined && instance.ts[0]! < this.until && this.endOf(instance) <= timeMs
    if (this.chain === undefined) return this.single !== undefined && done(this.single) ? this.single : undefined
    for (let index = this.chain.indexAt(timeMs); index >= 0; index -= 1) {
      const instance = this.chain.get(index)
      if (done(instance)) return instance
    }
    return undefined
  }

  /** The value of a state channel at `timeMs`: that of the latest keyframe passed, or `null` before any. */
  stateAt(channel: string, timeMs: number): AnimValue {
    const instance = this.activeAt(timeMs)
    const column = instance?.vs[channel]
    if (instance === undefined || column === undefined) return null
    let frame = instance.ts.length - 1
    while (frame > 0 && instance.ts[frame]! > timeMs) frame -= 1
    return column[frame] ?? null
  }

  /** Where this entry stops driving a morph: the end of an instance, or the moment the entry leaves the queue. */
  endOf(instance: AnimInstance): number {
    return Math.min(instance.ts[instance.ts.length - 1]!, this.until)
  }
}

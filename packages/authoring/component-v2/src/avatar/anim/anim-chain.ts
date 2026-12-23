import { createRng, seedFrom } from '../time/prng'
import type { AnimContext, AnimInstance } from './anim-instance'
import { instantiate } from './anim-instance'
import type { AnimTemplate } from './anim-template'

/** Context of an instance, without the parts the chain owns (start time and random generator). */
export type ChainContext = Omit<AnimContext, 'startMs' | 'rng'>

/** TalkingHead scales the values of `head` and `eyes` loops by 1/4 while speaking (l. 2558-2559). */
const SPEAKING_REDUCED_ANIMATIONS = ['head', 'eyes']
const SPEAKING_VALUE_SCALE = 1 / 4

/**
 * The endless loop of one template, as TalkingHead keeps an animation in its
 * queue (l. 2554-2562): each instance starts when the previous one ends. Every
 * instance draws from its own seed, so the chain is a pure function of its key
 * and can be evaluated at any time, in any order.
 */
export class AnimChain {
  private readonly instances: AnimInstance[] = []
  private readonly template: AnimTemplate
  private readonly seedKey: string
  private readonly contextAt: (timeMs: number) => ChainContext
  private nextStartMs: number

  constructor(
    template: AnimTemplate,
    startMs: number,
    seedKey: string,
    contextAt: (timeMs: number) => ChainContext,
  ) {
    this.template = template
    this.nextStartMs = startMs
    this.seedKey = seedKey
    this.contextAt = contextAt
  }

  /** The instance running at `timeMs`: the first whose keyframes have not all passed. */
  at(timeMs: number): AnimInstance {
    const found = this.firstEndingAfter(timeMs)
    return this.get(found)
  }

  /** Number of the instance running at `timeMs`. */
  indexAt(timeMs: number): number {
    return this.firstEndingAfter(timeMs)
  }

  /** Instance number `index`, created on demand. */
  get(index: number): AnimInstance {
    while (this.instances.length <= index) this.createNext()
    return this.instances[index]!
  }

  /** The instances whose keyframes overlap `[fromMs, toMs]`, oldest first. */
  between(fromMs: number, toMs: number): AnimInstance[] {
    const found: AnimInstance[] = []
    for (let index = this.firstEndingAfter(fromMs - 1); ; index += 1) {
      const instance = this.get(index)
      if (instance.ts[0]! > toMs) return found
      found.push(instance)
    }
  }

  /** Index of the first instance that ends after `timeMs`, creating instances until there is one. */
  private firstEndingAfter(timeMs: number): number {
    while (this.endOf(this.instances.length - 1) <= timeMs) this.createNext()
    let low = 0
    let high = this.instances.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.endOf(middle) > timeMs) high = middle
      else low = middle + 1
    }
    return low
  }

  /** End of instance number `index`; minus infinity before any exists. */
  private endOf(index: number): number {
    const instance = this.instances[index]
    return instance === undefined ? -Infinity : instance.ts[instance.ts.length - 1]!
  }

  /** Instantiates the next loop at the end of the previous one. */
  private createNext(): AnimInstance {
    const index = this.instances.length
    const context = this.contextAt(this.nextStartMs)
    const reduced = index > 0
      && context.state === 'speaking'
      && SPEAKING_REDUCED_ANIMATIONS.includes(this.template.name ?? '')
    const instance = instantiate(
      this.template,
      { ...context, startMs: this.nextStartMs, rng: createRng(seedFrom(this.seedKey, index)) },
      1,
      reduced ? SPEAKING_VALUE_SCALE : 1,
    )
    this.instances.push(instance)
    this.nextStartMs = instance.ts[instance.ts.length - 1]!
    return instance
  }
}

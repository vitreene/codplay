/**
 * Idle expression variation (TalkingHead `animate`, l. 2683-2689): each frame
 * picks one of twenty facial morphs at random and moves its resting value a
 * little above the mood's baseline. Here a frame is one 30 fps slice of the
 * timeline, drawn from a seed, so the same slice always picks the same morph.
 */
import { FRAME_MS } from '../config/avatar-config'
import { RANDOMIZED_MORPHS } from '../data/th-morphs'
import { createRng, seedFrom } from '../time/prng'

/** One draw: a morph and how far above its baseline it is sent. */
export type VariationDraw = Readonly<{ at: number; morph: string; offset: number }>

/** Share of a unit that a draw adds at most (the `/ 5` of TalkingHead). */
const OFFSET_RANGE = 1 / 5

/** The draw of every slice of the timeline. */
export class ExpressionVariation {
  private readonly cache = new Map<number, VariationDraw>()
  private readonly seed: string

  /** Draws come from seeds made of `seedKey` and the slice number. */
  constructor(seedKey: string) {
    this.seed = seedKey
  }

  /** The draws that fall in `(fromMs, toMs]`, oldest first. */
  between(fromMs: number, toMs: number): VariationDraw[] {
    const draws: VariationDraw[] = []
    for (let slice = Math.max(1, Math.floor(fromMs / FRAME_MS) + 1); slice * FRAME_MS <= toMs; slice += 1) {
      draws.push(this.drawOf(slice))
    }
    return draws
  }

  /** The draw of one slice. */
  private drawOf(slice: number): VariationDraw {
    let draw = this.cache.get(slice)
    if (draw === undefined) {
      const rng = createRng(seedFrom(this.seed, 'variation', slice))
      draw = {
        at: slice * FRAME_MS,
        morph: RANDOMIZED_MORPHS[Math.floor(rng() * RANDOMIZED_MORPHS.length)]!,
        offset: rng() * OFFSET_RANGE,
      }
      this.cache.set(slice, draw)
    }
    return draw
  }
}

/**
 * Instantiation of an animation template into concrete keyframes, ported from
 * TalkingHead `animFactory` (talkinghead.mjs l. 2227-2339) with an injected
 * random generator instead of `Math.random`.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import { gaussianRandom } from '../time/prng'
import type { AnimNumber, AnimTemplate, AnimValue } from './anim-template'

/** What the instantiation needs to know about the avatar at the instant it starts. */
export type AnimContext = Readonly<{
  /** Absolute time the instance starts at, in ms. */
  startMs: number
  state: 'idle' | 'speaking'
  /** Camera view name used to pick template variants (TalkingHead `viewName`). */
  view: string
  /** Body type used to pick template variants (`M` or `F`), when known. */
  body?: string
  /** Baseline of a morph (TalkingHead `getBaselineValue`): `undefined` for a non-morph channel. */
  baselineAt: (morph: string) => number | null | undefined
  rng: () => number
}>

/** Keyframes of one instantiated animation. `vs[mt][j]` is the value at `ts[j]`; index 0 is `null` (start from the current value). */
export type AnimInstance = Readonly<{
  template: AnimTemplate
  /** Absolute keyframe times, in ms. */
  ts: readonly number[]
  vs: Readonly<Record<string, readonly AnimValue[]>>
}>

const GESTURE_CHANNEL = 'gesture'

/** Draws a fixed or ranged number. */
function resolveNumber(value: AnimNumber, rng: () => number): number {
  if (typeof value === 'number') return value
  const [start = 0, end = 0, skew, samples] = value
  return gaussianRandom(rng, start, end, skew, samples)
}

/** Picks one alternative by probability, as TalkingHead does (l. 2245-2260). */
function pickAlternative(alternatives: readonly AnimTemplate[], rng: () => number): AnimTemplate {
  const first = alternatives[0]!
  if (alternatives.length === 1) return first
  const coin = rng()
  let cumulative = 0
  for (const [index, alternative] of alternatives.entries()) {
    cumulative += alternative.p ?? (1 - cumulative) / (alternatives.length - 1 - index)
    if (coin < cumulative) return alternative
  }
  return first
}

/** Follows `variants` (state, view, body) and `alt` down to the template that holds the keyframes. */
function resolveTemplate(template: AnimTemplate, context: AnimContext): AnimTemplate {
  let node = template
  for (;;) {
    const key = [context.state, context.view, context.body]
      .find((name) => name !== undefined && node.variants !== undefined && Object.hasOwn(node.variants, name))
    if (key !== undefined) {
      node = node.variants![key]!
      continue
    }
    if (node.alt === undefined) return node
    node = pickAlternative(node.alt, context.rng)
  }
}

/** Keyframe times relative to the start of the animation, before delay and time scale. */
function resolveOffsets(node: AnimTemplate, rng: () => number): number[] {
  if (node.dt === undefined) {
    const columns = Math.max(0, ...Object.values(node.vs ?? {}).map((values) => values.length))
    return Array<number>(columns + 1).fill(0)
  }
  const offsets = [0]
  for (const [index, duration] of node.dt.entries()) offsets[index + 1] = offsets[index]! + resolveNumber(duration, rng)
  return offsets
}

/** Turns one authored keyframe value into a concrete one. */
function resolveValue(channel: string, value: AnimValue, base: number, scale: number, rng: () => number): AnimValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (Array.isArray(value)) {
    if (channel === GESTURE_CHANNEL) return [...value]
    return base + scale * resolveNumber(value as readonly number[], rng)
  }
  if (typeof value === 'object') return { ...value }
  return base + scale * (value as number)
}

/** Adds one split channel (`eyesRotateX`/`Y`) the way TalkingHead splits it into two opposed morphs. */
function splitEyes(
  columns: Record<string, readonly AnimValue[]>,
  channel: string,
  values: readonly AnimValue[],
): void {
  const positive = (x: AnimValue): number => ((x as number) > 0 ? (x as number) : 0)
  const negative = (x: AnimValue): number => ((x as number) > 0 ? 0 : -(x as number))
  if (channel === 'eyesRotateY') {
    columns.eyeLookOutLeft = [null, ...values.map(positive)]
    columns.eyeLookInLeft = [null, ...values.map(negative)]
    columns.eyeLookOutRight = [null, ...values.map(negative)]
    columns.eyeLookInRight = [null, ...values.map(positive)]
    return
  }
  columns.eyesLookDown = [null, ...values.map(positive)]
  columns.eyesLookUp = [null, ...values.map(negative)]
}

/**
 * Builds one concrete animation from a template at `context.startMs`.
 * `scaleTime` stretches the keyframe times; `scaleValue` scales the values.
 */
export function instantiate(template: AnimTemplate, context: AnimContext, scaleTime = 1, scaleValue = 1): AnimInstance {
  const node = resolveTemplate(template, context)
  const delay = node.delay === undefined ? 0 : resolveNumber(node.delay, context.rng)
  const ts = resolveOffsets(node, context.rng).map((offset) => context.startMs + delay + offset * scaleTime)

  const columns: Record<string, readonly AnimValue[]> = {}
  for (const [channel, authored] of Object.entries(node.vs ?? {})) {
    const base = context.baselineAt(channel) ?? 0
    const values = authored.map((value) => resolveValue(channel, value, base, scaleValue, context.rng))
    if (channel === 'eyesRotateY' || channel === 'eyesRotateX') splitEyes(columns, channel, values)
    else columns[channel] = [null, ...values]
  }
  for (const [channel, column] of Object.entries(columns)) {
    const padded = [...column]
    while (padded.length <= ts.length) padded.push(padded[padded.length - 1]!)
    columns[channel] = padded
  }
  return { template, ts, vs: columns }
}

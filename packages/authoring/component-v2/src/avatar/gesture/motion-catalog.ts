/**
 * Catalogue of semantic motions: the 98 entries of `motions.json` (MotionEngine
 * `gestures.json` format) read as TalkingHead animation templates.
 *
 * An action is a template (`dt`, `vs`, `rescale`) plus an optional overlay. It
 * is an `expression` unless one of its frames carries a hand gesture marker,
 * in which case it is a `gesture`. A mood contributes only its baseline.
 *
 * Attribution: MotionEngine by lhupyn (MIT); TalkingHead by Mika Suominen
 * (met4citizen), MIT.
 */
import { CATALOG_GESTURE_FADE_IN_MS } from '../config/avatar-config'
import type { AnimNumber, AnimTemplate, AnimValue } from '../anim/anim-template'
import type { AvatarOverlay } from './overlay'
import rawMotions from './motions.json'

/** Which TalkingHead system plays an action. */
export type AvatarMotionClass = 'expression' | 'gesture'

/** Public metadata describing one available semantic Avatar motion. */
export type AvatarMotionDefinition = Readonly<{
  /** Stable name used in an authored `avatar:gesture:*` or `avatar:mood:*` action. */
  name: string
  /** Component track responsible for the motion. */
  track: 'action' | 'mood'
  /** Human-readable description from the source catalogue. */
  description: string
  /** Search tags from the source catalogue. */
  tags: readonly string[]
  /** Source motion duration, in ms. */
  durationMs: number
}>

/** One action of the catalogue, ready to be instantiated. */
export type AvatarMotion = AvatarMotionDefinition & Readonly<{
  motionClass: AvatarMotionClass
  template: AnimTemplate
  overlay?: AvatarOverlay
}>

type RawMotion = Readonly<{
  _description?: string
  _tags?: readonly string[]
  _track?: string
  dt?: readonly AnimNumber[]
  rescale?: readonly number[]
  vs?: Readonly<Record<string, readonly AnimValue[]>>
  _overlay?: Readonly<{ bones: AvatarOverlay['bones']; delay?: number; duration?: number }>
}>

type CatalogEntry = Readonly<{
  definition: AvatarMotionDefinition
  motion: AvatarMotion | undefined
  /** Source `vs` of a mood, from which its baseline is read. */
  moodValues: Readonly<Record<string, readonly AnimValue[]>>
}>

const GESTURE_CHANNEL = 'gesture'

/** Channels that belong to another Avatar capability and are never part of a baseline. */
const NON_BASELINE_CHANNELS: ReadonlySet<string> = new Set(['headMove', 'eyeContact', GESTURE_CHANNEL])

/** A `[min, max]` duration counts as its midpoint (MotionEngine `duration`, body.js l. 331-333). */
function meanDuration(value: AnimNumber): number {
  return typeof value === 'number' ? value : ((value[0] ?? 0) + (value[1] ?? 0)) / 2
}

/**
 * Completes the hand gesture frames the way MotionEngine does (`toTemplate`,
 * body.js l. 269-278): a missing duration holds, the hand defaults to the
 * authored side, a missing transition is `CATALOG_GESTURE_FADE_IN_MS`.
 */
function completeGestureFrames(values: readonly AnimValue[]): AnimValue[] {
  return values.map((frame) => {
    if (!Array.isArray(frame)) return frame
    const [name, duration, mirror, transition] = frame as readonly unknown[]
    return [name, duration ?? Infinity, mirror ?? false, transition ?? CATALOG_GESTURE_FADE_IN_MS]
  })
}

/** Builds the template of one action. */
function buildTemplate(name: string, raw: RawMotion, motionClass: AvatarMotionClass): AnimTemplate {
  const vs: Record<string, readonly AnimValue[]> = {}
  for (const [channel, values] of Object.entries(raw.vs ?? {})) {
    vs[channel] = channel === GESTURE_CHANNEL ? completeGestureFrames(values) : values
  }
  return {
    name,
    ...(raw.dt === undefined ? {} : { dt: raw.dt }),
    vs,
    ...(raw.rescale === undefined ? {} : { rescale: raw.rescale }),
    ...(motionClass === 'expression' ? { smoothRotations: true } : {}),
  }
}

/** Builds the overlay of one action; it runs as long as the action when it gives no length. */
function buildOverlay(raw: RawMotion, totalMs: number): AvatarOverlay | undefined {
  const overlay = raw._overlay
  if (overlay === undefined) return undefined
  return { bones: overlay.bones, delay: overlay.delay ?? 0, duration: overlay.duration ?? totalMs }
}

/** Builds the immutable catalogue from the source JSON. */
function createCatalog(): Readonly<Record<string, CatalogEntry>> {
  const catalog: Record<string, CatalogEntry> = {}
  for (const [name, raw] of Object.entries(rawMotions as Record<string, RawMotion>)) {
    const track = raw._track === 'mood' ? 'mood' : 'action'
    const durationMs = (raw.dt ?? []).reduce<number>((total, step) => total + meanDuration(step), 0)
    const definition: AvatarMotionDefinition = {
      name,
      track,
      description: raw._description ?? '',
      tags: raw._tags ?? [],
      durationMs,
    }
    const moodValues = raw.vs ?? {}
    if (track === 'mood') {
      catalog[name] = { definition, motion: undefined, moodValues }
      continue
    }
    const motionClass: AvatarMotionClass = GESTURE_CHANNEL in moodValues ? 'gesture' : 'expression'
    catalog[name] = {
      definition,
      motion: {
        ...definition,
        motionClass,
        template: buildTemplate(name, raw, motionClass),
        overlay: buildOverlay(raw, durationMs),
      },
      moodValues: {},
    }
  }
  return Object.freeze(catalog)
}

const CATALOG = createCatalog()

/** Metadata for every adapted motion, without exposing the source frame data. */
export const AVATAR_MOTION_CATALOG: Readonly<Record<string, AvatarMotionDefinition>> = Object.freeze(
  Object.fromEntries(Object.entries(CATALOG).map(([name, entry]) => [name, entry.definition])),
)

/** All action names routed to the avatar-gesture and avatar-expression components. */
export const AVATAR_GESTURE_MOTION_NAMES = Object.freeze(
  Object.values(CATALOG)
    .filter((entry) => entry.motion !== undefined)
    .map((entry) => entry.definition.name),
)

/** All mood names that carry usable baseline data for avatar-mood. */
export const AVATAR_MOOD_MOTION_NAMES = Object.freeze(
  Object.values(CATALOG)
    .filter(({ definition, moodValues }) => definition.track === 'mood'
      && (definition.name === 'neutral' || definition.name === 'happy' || Object.keys(moodValues).length > 0))
    .map(({ definition }) => definition.name),
)

/** Returns one action of the catalogue, or `undefined` if the name is not an action. */
export function getAvatarMotion(name: string): AvatarMotion | undefined {
  return Object.hasOwn(CATALOG, name) ? CATALOG[name]!.motion : undefined
}

/** A fixed or ranged number at its expected value, so a baseline never depends on a draw. */
function expectedNumber(value: AnimValue): number {
  if (typeof value === 'number') return value
  if (!Array.isArray(value) || value.length < 2) return 0
  const [min = 0, max = min, skewFrom = 1, skewTo = 1] = value as readonly number[]
  const power = skewFrom + (skewTo - skewFrom) * 0.5
  return min + (max - min) * Math.pow(0.5, 1 / Math.max(0.001, power))
}

/** The baseline of one catalogue mood, or `undefined` if the name is not a mood. */
export function getAvatarMoodBaseline(name: string): Readonly<Record<string, number>> | undefined {
  if (!Object.hasOwn(CATALOG, name)) return undefined
  const { definition, moodValues } = CATALOG[name]!
  if (definition.track !== 'mood') return undefined

  const baseline: Record<string, number> = {}
  for (const [channel, values] of Object.entries(moodValues)) {
    if (NON_BASELINE_CHANNELS.has(channel) || channel.startsWith('viseme_')) continue
    const source = values.length > 1 ? values[1] : values[0]
    if (source === undefined) continue
    const value = expectedNumber(source)
    if (channel === 'eyesRotateX') {
      baseline.eyesLookDown = Math.max(0, value)
      baseline.eyesLookUp = Math.max(0, -value)
    } else if (channel === 'eyesRotateY') {
      baseline.eyeLookOutLeft = Math.max(0, value)
      baseline.eyeLookInLeft = Math.max(0, -value)
      baseline.eyeLookOutRight = Math.max(0, -value)
      baseline.eyeLookInRight = Math.max(0, value)
    } else {
      baseline[channel] = value
    }
  }
  return baseline
}

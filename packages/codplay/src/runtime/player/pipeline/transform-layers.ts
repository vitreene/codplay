import { resolveScalarTransformProperty, type TransformProperty } from 'ace'
import { isPlainRecord } from '../../../shared'
import {
  isCompiledLengthValue,
  isLayerAction,
  readCompiledMove,
  type CompiledRecord,
  type CompiledValue,
} from '../../../scene/compiled'
import type { MaterializedAction, ResolvedImposedChannel, ResolvedTransformLayer } from './types'

/**
 * Transform layers and imposed channels of one perso, at one instant.
 *
 * - A layer is an action declared with `composition: 'add'`. Its transform channels (`x`, `y`,
 *   `rotate`, `scale`, `scaleX`, `scaleY`) do not write the perso state: they are resolved from their
 *   identity (an animation without `from` starts at 0, or 1 for a scale) and composed over the item's
 *   pose by its writer (`composeTransformLayers`). Layers keep the order of the active actions.
 * - An imposed channel is `width`, `height`, `rotate`, `scale`, `scaleX` or `scaleY` declared by an
 *   ordinary action that starts during an active `move` segment of the same perso, other than the
 *   action carrying the `move`. Its state value prevails over the interpolation of `move` until the
 *   segment ends.
 */

/** Transform channels accepted in a layer. */
export const LAYER_TRANSFORM_CHANNELS: ReadonlySet<TransformProperty> = new Set([
  'translateX',
  'translateY',
  'rotate',
  'scale',
  'scaleX',
  'scaleY',
])

/** Channels that an action simultaneous to a move segment imposes on the presented pose. */
const IMPOSABLE_CHANNELS: readonly ResolvedImposedChannel[] = ['width', 'height', 'rotate', 'scale', 'scaleX', 'scaleY']

/** Splits a layer action's style into its transform channels and its other properties. */
export function splitLayerStyle(style: CompiledRecord): Readonly<{ channels: CompiledRecord; rest: CompiledRecord }> {
  const channels: Record<string, CompiledValue> = {}
  const rest: Record<string, CompiledValue> = {}
  for (const [property, value] of Object.entries(style)) {
    const channel = resolveScalarTransformProperty(property)
    if (channel !== undefined && LAYER_TRANSFORM_CHANNELS.has(channel)) channels[property] = value
    else rest[property] = value
  }
  return { channels, rest }
}

/**
 * Builds one layer from its resolved channel values (`resolved`, keyed by authored property), as
 * logical lengths, degrees and factors. A value in another unit cannot be composed and throws.
 */
export function createTransformLayer(
  source: string,
  resolved: Readonly<Record<string, CompiledValue>>,
  orientToPath: boolean,
): ResolvedTransformLayer {
  let translateX = 0
  let translateY = 0
  let rotate = 0
  let scaleX = 1
  let scaleY = 1
  for (const [property, value] of Object.entries(resolved)) {
    const channel = resolveScalarTransformProperty(property)
    if (channel === 'translateX') translateX = readLayerLength(property, value)
    else if (channel === 'translateY') translateY = readLayerLength(property, value)
    else if (channel === 'rotate') rotate = readLayerAngle(property, value)
    else if (channel === 'scale') {
      const factor = readLayerFactor(property, value)
      scaleX *= factor
      scaleY *= factor
    } else if (channel === 'scaleX') scaleX *= readLayerFactor(property, value)
    else if (channel === 'scaleY') scaleY *= readLayerFactor(property, value)
  }
  return { source, translate: [translateX, translateY], rotate, scaleX, scaleY, orientToPath }
}

/** Identifies one active action occurrence as a layer source. */
export function layerSourceOf(action: MaterializedAction): string {
  return `${action.name}@${action.startAt}:${action.trackId}:${action.trackOrder}`
}

/** One active `move` segment of a perso: its occurrence, its kind and its time span. */
type ActiveMoveSegment = Readonly<{
  occurrence: MaterializedAction
  kind: 'position' | 'geometry'
  startAt: number
  endAt: number
}>

/**
 * Lists the `move` segments active at `timeMs`: an occurrence whose action carries a `move` with a
 * duration, from its start to `startAt + delay + duration`.
 */
function resolveActiveMoveSegments(
  actions: readonly MaterializedAction[],
  timeMs: number,
): readonly ActiveMoveSegment[] {
  return actions.flatMap((occurrence) => {
    const move = readCompiledMove(occurrence.action.move)
    const duration = move?.transition?.duration
    if (move === undefined || duration === undefined) return []
    const endAt = occurrence.startAt + (move.transition?.delay ?? 0) + duration
    return timeMs < endAt ? [{ occurrence, kind: move.kind, startAt: occurrence.startAt, endAt }] : []
  })
}

/**
 * Reports whether a captured `move` segment (a move to a target, measured in the DOM) is active at
 * `timeMs`. Its carrier is only known to the motion presentation, after the component updates.
 */
export function hasActiveCapturedMove(actions: readonly MaterializedAction[], timeMs: number): boolean {
  return resolveActiveMoveSegments(actions, timeMs).some((segment) => segment.kind === 'position')
}

/**
 * Styles of the ordinary actions that start during a `move` segment of the perso active at `timeMs`,
 * other than the action carrying the `move`.
 */
function collectSimultaneousStyles(
  actions: readonly MaterializedAction[],
  timeMs: number,
): readonly CompiledRecord[] {
  const segments = resolveActiveMoveSegments(actions, timeMs)
  if (segments.length === 0) return []
  return actions.flatMap((occurrence) => {
    if (isLayerAction(occurrence.action)) return []
    const simultaneous = segments.some((segment) => segment.occurrence !== occurrence
      && occurrence.startAt >= segment.startAt
      && occurrence.startAt < segment.endAt)
    const style = occurrence.action.style
    return simultaneous && isPlainRecord(style) ? [style as CompiledRecord] : []
  })
}

/** Collects the channels imposed on the presented pose at `timeMs` (see the module comment). */
export function resolveImposedChannels(
  actions: readonly MaterializedAction[],
  timeMs: number,
): readonly ResolvedImposedChannel[] {
  const imposed = new Set<ResolvedImposedChannel>()
  for (const style of collectSimultaneousStyles(actions, timeMs)) {
    for (const channel of IMPOSABLE_CHANNELS) if (style[channel] !== undefined) imposed.add(channel)
  }
  return IMPOSABLE_CHANNELS.filter((channel) => imposed.has(channel))
}

/**
 * Lists the translation axes (`x`, `y`, or their aliases) declared by an ordinary action that starts
 * during an active `move` segment of the same perso, other than the action carrying the `move`. The
 * composition leaves this case open: the translation keeps its current effect and the case is reported
 * (plan `transform-layer-composition-plan.md`, « Cas non tranchés »).
 */
export function resolveSimultaneousTranslation(
  actions: readonly MaterializedAction[],
  timeMs: number,
): readonly ('x' | 'y')[] {
  const axes = new Set<'x' | 'y'>()
  for (const style of collectSimultaneousStyles(actions, timeMs)) {
    for (const property of Object.keys(style)) {
      const channel = resolveScalarTransformProperty(property)
      if (channel === 'translateX') axes.add('x')
      else if (channel === 'translateY') axes.add('y')
    }
  }
  return (['x', 'y'] as const).filter((axis) => axes.has(axis))
}

/** Reads one layer translation as a logical length or a unitless number. */
function readLayerLength(property: string, value: CompiledValue): number {
  if (isCompiledLengthValue(value)) return value.value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  throw new Error(`RUNTIME_LAYER_UNIT: layer channel ${property} requires a logical length or a number.`)
}

/** Reads one layer rotation in degrees: a number or a `deg` string. */
function readLayerAngle(property: string, value: CompiledValue): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const match = typeof value === 'string' ? value.trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+))deg$/) : null
  if (match !== null) return Number(match[1])
  throw new Error(`RUNTIME_LAYER_UNIT: layer channel ${property} requires degrees.`)
}

/** Reads one layer scale factor. */
function readLayerFactor(property: string, value: CompiledValue): number {
  const factor = typeof value === 'string' ? Number(value) : value
  if (typeof factor === 'number' && Number.isFinite(factor)) return factor
  throw new Error(`RUNTIME_LAYER_UNIT: layer channel ${property} requires a number.`)
}

import {
  isColorValue,
  parseEase,
  prepareTransformTween,
  prepareTween,
  resolveScalarTransformProperty,
  resolveTween,
  type ColorValue,
  type TransformProperty,
} from 'ace'
import { cloneRecord, cloneValue, isPlainRecord } from '../../../shared'
import {
  isCompiledLengthValue,
  isLayerAction,
  readCompiledMove,
  type CompiledGeometryMove,
  type CompiledFunctionCollection,
  type CompiledRecord,
  type CompiledValue,
} from '../../../scene/compiled'
import { selectEffectiveMove } from '../../move/move-policy'
import { isActionSequence, isTweenAction } from './action-sequence'
import { resolveActionDefinition } from './action-resolution'
import { resolveStyleTweenTiming } from './style-timing'
import { isPathAxisTween, resolvePathAxisValue, resolvePathOrientation } from './style-path'
import { resolveGeometricMove, resolveGeometricMoveCarrier } from './geometric-move'
import {
  createTransformLayer,
  layerSourceOf,
  hasActiveCapturedMove,
  resolveImposedChannels,
  resolveSimultaneousTranslation,
  splitLayerStyle,
} from './transform-layers'
import type {
  MaterializedAction,
  MaterializedPerso,
  MaterializedScene,
  ResolvedPerso,
  ResolvedScene,
  ResolvedTransform,
  ResolvedTransformLayer,
} from './types'

/** Options of one scene resolution. */
export type ResolveSceneOptions = Readonly<{
  /**
   * Produces the transform composition data of each perso: layers (`composition: 'add'`), imposed
   * channels, carrier of a geometric move. `false` for a resolution that serves only the structural
   * order: placements are resolved from the active actions and do not depend on that data. A
   * geometric move then writes its geometry into the state, as without composition. Default `true`.
   */
  transforms?: boolean
}>

/** Resolves discrete patches and continuous ACE values for one materialized scene. */
export function resolveScene(
  materialized: MaterializedScene,
  functions: CompiledFunctionCollection = {},
  options: ResolveSceneOptions = {},
): ResolvedScene {
  const persos: Record<string, ResolvedPerso> = {}
  const resolvesTransforms = options.transforms !== false
  for (const perso of Object.values(materialized.persos)) {
    persos[perso.key] = {
      key: perso.key,
      storyId: perso.storyId,
      persoId: perso.persoId,
      type: perso.type,
      ...resolvePerso(perso, functions, resolvesTransforms),
      actions: perso.actions,
      ...resolvePlacement(perso),
    }
  }
  return {
    scene: materialized.scene,
    timeMs: materialized.timeMs,
    sceneState: materialized.sceneState,
    storyStates: materialized.storyStates,
    moveOccurrences: materialized.moveOccurrences,
    persos,
  }
}

/** Resolves one compiled live action against a current perso state without journaling it. */
export function resolveLiveActionState(
  baseState: CompiledRecord,
  actionValue: CompiledValue | undefined,
  eventData: CompiledRecord | undefined,
  functions: CompiledFunctionCollection = {},
): CompiledRecord | undefined {
  const action = resolveActionDefinition(actionValue, eventData)
  if (action === null) return undefined
  if (isActionSequence(action)) {
    throw new Error('Live capture actions cannot target an ActionSequence.')
  }
  const state = cloneRecord(baseState)
  applyAction(state, action, 0, functions)
  return state
}

/** Resolves the last active authored move without resolving its target registry yet. */
function resolvePlacement(perso: MaterializedPerso): Pick<ResolvedPerso, 'placement' | 'moveIssues'> {
  const result = selectEffectiveMove(perso.initial.move, perso.actions)
  return { placement: result.placement, moveIssues: result.issues }
}

/** Layers and geometric move collected while the active actions of one perso are applied. */
type TransformCollector = {
  layers: ResolvedTransformLayer[]
  geometricMove?: Readonly<{ move: CompiledGeometryMove; style: CompiledRecord; elapsedMs: number; segmentId?: string }>
}

/**
 * Resolves one perso without mutating compiled or materialized input data. Without
 * `resolvesTransforms`, no transform composition data is collected nor produced.
 */
function resolvePerso(
  perso: MaterializedPerso,
  functions: CompiledFunctionCollection,
  resolvesTransforms: boolean,
): Pick<ResolvedPerso, 'state' | 'transform'> {
  const state = cloneRecord(perso.initial)
  if (!resolvesTransforms) {
    for (const activeAction of perso.actions) {
      applyAction(state, activeAction.action, activeAction.elapsedMs, functions, perso.type, undefined, activeAction)
    }
    return { state }
  }
  const collector: TransformCollector = { layers: [] }
  for (const activeAction of perso.actions) {
    applyAction(state, activeAction.action, activeAction.elapsedMs, functions, perso.type, collector, activeAction)
  }
  const transform = resolvePersoTransform(state, perso.actions, collector)
  return transform === undefined ? { state } : { state, transform }
}

/**
 * Completes the transform composition data of one perso: its layers, the channels imposed by an
 * action simultaneous to a `move` segment, the translation axes such an action declares (reported by
 * the writer, not composed), and the carrier of a geometric move during its segment. After its segment
 * a geometric move has written its final geometry into the state.
 */
function resolvePersoTransform(
  state: Record<string, CompiledValue>,
  actions: readonly MaterializedAction[],
  collector: TransformCollector,
): ResolvedTransform | undefined {
  const timeMs = actions.reduce((latest, action) => Math.max(latest, action.startAt + action.elapsedMs), 0)
  const imposed = resolveImposedChannels(actions, timeMs)
  const style = isPlainRecord(state.style) ? state.style as CompiledRecord : {}
  const geometric = collector.geometricMove
  const carrier = geometric === undefined
    ? undefined
    : resolveGeometricMoveCarrier(geometric.move, geometric.style, style, imposed, geometric.elapsedMs, geometric.segmentId)
  if (geometric !== undefined && carrier === undefined) {
    state.style = { ...style, ...resolveGeometricMove(geometric.move, geometric.style, geometric.elapsedMs) }
  }
  const moveSegment = hasActiveCapturedMove(actions, timeMs)
  const simultaneousTranslation = resolveSimultaneousTranslation(actions, timeMs)
  if (
    collector.layers.length === 0
    && imposed.length === 0
    && carrier === undefined
    && !moveSegment
    && simultaneousTranslation.length === 0
  ) return undefined
  return {
    layers: collector.layers,
    imposed,
    ...(carrier === undefined ? {} : { carrier }),
    ...(simultaneousTranslation.length === 0 ? {} : { simultaneousTranslation }),
    ...(moveSegment ? { moveSegment: true } : {}),
  }
}

/** Applies the supported discrete and continuous action groups. */
function applyAction(
  state: Record<string, CompiledValue>,
  action: CompiledRecord,
  elapsedMs: number,
  functions: CompiledFunctionCollection,
  componentType?: string,
  collector?: TransformCollector,
  occurrence?: MaterializedAction,
): void {
  if (isTweenAction(action)) {
    const payload = resolveTweenAction(action, elapsedMs, functions)
    if (payload === undefined) return
    applyActionPayload(state, payload, elapsedMs, componentType, collector, occurrence)
    return
  }
  applyActionPayload(state, action, elapsedMs, componentType, collector, occurrence)
}

/** Applies one ordinary action payload after any continuous function evaluation. */
function applyActionPayload(
  state: Record<string, CompiledValue>,
  action: CompiledRecord,
  elapsedMs: number,
  componentType?: string,
  collector?: TransformCollector,
  occurrence?: MaterializedAction,
): void {
  if (isLayerAction(action)) {
    applyLayerAction(state, action, elapsedMs, componentType, collector, occurrence)
    return
  }
  // Source is reconstructible logical state; media components own side-effectful node caches.
  // Component-specific fields are copied as well so core components do not need a parallel
  // action-resolution circuit. Style and className retain their dedicated patch semantics.
  for (const [property, value] of Object.entries(action)) {
    if (property === 'className' || property === 'style') continue
    if (property === 'move' && readCompiledMove(value)?.kind === 'geometry') continue
    if (property === 'attr' || property === 'move') {
      state[property] = cloneValue(value)
      continue
    }
    if (isPlainRecord(value) && isPlainRecord(state[property])) {
      state[property] = { ...(state[property] as CompiledRecord), ...cloneRecord(value) }
      continue
    }
    state[property] = cloneValue(value)
  }
  if (isPlainRecord(action.className)) {
    state.className = applyClassNamePatch(state.className, action.className)
  }
  if (isPlainRecord(action.style)) {
    const previousStyle = isPlainRecord(state.style) ? state.style as CompiledRecord : {}
    const actionStyle = action.style as CompiledRecord
    const currentStyle: Record<string, CompiledValue> = { ...previousStyle }
    for (const [property, value] of Object.entries(actionStyle)) {
      currentStyle[property] = isPathAxisTween(property, value)
        ? resolvePathAxisValue(property as 'x' | 'y', previousStyle, actionStyle, elapsedMs)
        : resolveStyleValue(property, currentStyle[property], value, elapsedMs)
    }
    const orientation = resolvePathOrientation(previousStyle, actionStyle, elapsedMs)
    if (orientation !== undefined) currentStyle.rotate = orientation
    state.style = currentStyle
  }
  const move = readCompiledMove(action.move)
  if (move?.kind === 'geometry') {
    const style = isPlainRecord(state.style) ? state.style as CompiledRecord : {}
    if (collector === undefined) state.style = { ...style, ...resolveGeometricMove(move, style, elapsedMs) }
    else collector.geometricMove = { move, style, elapsedMs, ...(occurrence === undefined ? {} : { segmentId: occurrence.name }) }
  }

  if ((componentType === 'tag' || componentType === 'text')
    && Object.prototype.hasOwnProperty.call(action, 'replace')
    && (action.content === undefined || action.content === null || action.content === '')) {
    state.content = null
  }
}

/**
 * Applies one layer action (`composition: 'add'`): its transform channels form a layer resolved from
 * their identity and never write the state; its other properties keep their ordinary meaning.
 */
function applyLayerAction(
  state: Record<string, CompiledValue>,
  action: CompiledRecord,
  elapsedMs: number,
  componentType: string | undefined,
  collector: TransformCollector | undefined,
  occurrence: MaterializedAction | undefined,
): void {
  const { composition: _composition, orientToPath, style, ...ordinary } = action
  const split = isPlainRecord(style) ? splitLayerStyle(style as CompiledRecord) : { channels: {}, rest: {} }
  const ordinaryAction: CompiledRecord = Object.keys(split.rest).length === 0
    ? ordinary
    : { ...ordinary, style: split.rest }
  applyActionPayload(state, ordinaryAction, elapsedMs, componentType, collector, occurrence)
  if (collector === undefined || Object.keys(split.channels).length === 0) return
  const resolved: Record<string, CompiledValue> = {}
  for (const [property, value] of Object.entries(split.channels)) {
    resolved[property] = isPathAxisTween(property, value)
      ? resolvePathAxisValue(property as 'x' | 'y', {}, split.channels, elapsedMs)
      : resolveStyleValue(property, layerChannelIdentity(property, value), value, elapsedMs)
  }
  const source = occurrence === undefined ? 'live' : layerSourceOf(occurrence)
  const layer = createTransformLayer(source, resolved, orientToPath === true)
  // A layer whose animations are over and back to its identity disappears (plan, « Durée de vie »).
  if (elapsedMs >= layerAnimationEndMs(split.channels) && isIdentityLayer(layer)) return
  collector.layers.push(layer)
}

/**
 * Instant, from the action start, at which every animated channel of a layer has ended (delay,
 * repetitions and defaults of the style tweens included); 0 for static channels.
 */
function layerAnimationEndMs(channels: Readonly<Record<string, CompiledValue>>): number {
  let end = 0
  for (const value of Object.values(channels)) {
    const timing = resolveStyleTweenTiming(value)
    if (timing !== undefined) end = Math.max(end, timing.delay + timing.totalDuration)
  }
  return end
}

/** Reports whether a layer leaves the pose unchanged: no translation, no rotation, unit scale. */
function isIdentityLayer(layer: ResolvedTransformLayer): boolean {
  return layer.translate[0] === 0
    && layer.translate[1] === 0
    && layer.rotate === 0
    && layer.scaleX === 1
    && layer.scaleY === 1
}

/** Identity of one layer channel, in the shape of its target: 0 (length or angle) or 1 (scale). */
function layerChannelIdentity(property: string, value: CompiledValue): CompiledValue {
  const channel = resolveScalarTransformProperty(property)
  if (channel === 'scale' || channel === 'scaleX' || channel === 'scaleY') return 1
  const target = isPlainRecord(value) ? (value as CompiledRecord).to : value
  return isCompiledLengthValue(target) ? { kind: 'length', unit: target.unit, value: 0 } : 0
}

/** Evaluates one compiled TweenAction into an ordinary action payload. */
function resolveTweenAction(
  action: CompiledRecord,
  elapsedMs: number,
  functions: CompiledFunctionCollection,
): CompiledRecord | undefined {
  if (!isTweenAction(action)) return undefined
  const fn = functions[action.fn.ref]
  if (fn === undefined) {
    throw new Error(`TweenAction function is not available: ${action.fn.ref}`)
  }
  const rawProgress = Math.min(1, Math.max(0, elapsedMs / action.duration))
  const ease = parseEase(typeof action.ease === 'string' ? action.ease : 'linear')
  const progress = ease(rawProgress)
  let output: unknown
  try {
    output = fn({ progress, data: action })
  } catch (error) {
    throw new Error(
      `TweenAction function failed: ${action.fn.ref}: ${error instanceof Error ? error.message : 'unknown error'}`,
    )
  }
  if (output === undefined) return undefined
  if (!isPlainRecord(output)) {
    throw new Error(`TweenAction function must return a record or undefined: ${action.fn.ref}`)
  }
  return output as CompiledRecord
}

/** Resolves one explicit tween or preserves one direct style value. */
function resolveStyleValue(
  property: string,
  current: CompiledValue | undefined,
  value: CompiledValue,
  elapsedMs: number,
): CompiledValue {
  if (isLengthTween(value, current)) return resolveLengthStyleValue(property, current, value, elapsedMs)
  const transformProperty = resolveScalarTransformProperty(property)
  if (transformProperty !== undefined) return resolveTransformStyleValue(transformProperty, current, value, elapsedMs)
  if (!isPlainRecord(value) || !('to' in value)) return value
  const to = value.to
  if (!isTweenValue(to)) throw new Error('Resolve only supports scalar or color style tweens.')
  const from = value.from ?? current
  if (!isTweenValue(from)) throw new Error('Resolve requires an explicit or materialized tween from.')
  const timing = resolveStyleTweenTiming(value)
  if (timing === undefined) throw new Error('Resolve requires a style tween declaration.')
  const tween = prepareTween({
    from,
    to,
    ...timing,
  })
  return resolveTween(tween, elapsedMs) as CompiledValue
}

/** Resolves one tween whose bounds are explicit logical lengths and retains that shape. */
function resolveLengthStyleValue(
  property: string,
  current: CompiledValue | undefined,
  value: CompiledRecord,
  elapsedMs: number,
): CompiledValue {
  const to = value.to
  if (!isCompiledLengthValue(to)) {
    throw new Error(`RUNTIME_STYLE_LENGTH_INCOMPATIBLE: property ${property} mixes a cqw length with a CSS value.`)
  }
  const from = value.from ?? current
  if (!isCompiledLengthValue(from)) {
    throw new Error(`RUNTIME_STYLE_LENGTH_INCOMPATIBLE: property ${property} mixes a cqw length with a CSS value.`)
  }
  if (from.unit !== to.unit) {
    throw new Error(`RUNTIME_STYLE_LENGTH_INCOMPATIBLE: property ${property} uses incompatible length units.`)
  }
  const timing = resolveStyleTweenTiming(value)
  if (timing === undefined) throw new Error('Resolve requires a style tween declaration.')
  const resolved = resolveTween(prepareTween({
    from: `${from.value}${from.unit}`,
    to: `${to.value}${to.unit}`,
    ...timing,
  }), elapsedMs)
  const numericValue = typeof resolved === 'number' ? resolved : Number.parseFloat(String(resolved))
  if (!Number.isFinite(numericValue)) {
    throw new Error(`RUNTIME_STYLE_LENGTH_INCOMPATIBLE: property ${property} produced an invalid cqw value.`)
  }
  return { kind: 'length', unit: to.unit, value: numericValue }
}

/** Reports whether a style tween has an explicit logical length endpoint. */
function isLengthTween(value: CompiledValue, current: CompiledValue | undefined): value is CompiledRecord {
  if (!isPlainRecord(value) || !('to' in value)) return false
  return isCompiledLengthValue(value.to)
    || isCompiledLengthValue(value.from)
    || isCompiledLengthValue(current)
}

/** Resolves one scalar transform channel from the authored x/y aliases. */
function resolveTransformStyleValue(
  property: TransformProperty,
  current: CompiledValue | undefined,
  value: CompiledValue,
  elapsedMs: number,
): CompiledValue {
  if (!isPlainRecord(value) || !('to' in value)) return value
  if (!isScalar(value.to)) throw new Error(`Transform channel ${property} requires a scalar target.`)
  const from = value.from === undefined
    ? isScalar(current) ? current : undefined
    : isScalar(value.from) ? value.from : undefined
  if (value.from !== undefined && from === undefined) {
    throw new Error(`Transform channel ${property} requires a scalar from value.`)
  }
  const timing = resolveStyleTweenTiming(value)
  if (timing === undefined) throw new Error('Resolve requires a transform tween declaration.')
  return resolveTween(prepareTransformTween({
    property,
    from,
    to: value.to,
    ...timing,
  }), elapsedMs) as CompiledValue
}

/** Checks scalar and normalized color values accepted by ACE. */
function isTweenValue(value: unknown): value is string | number | ColorValue {
  return isScalar(value) || isColorValue(value)
}

/** Applies an authored class patch without mutating the previous state. */
function applyClassNamePatch(current: CompiledValue | undefined, patch: CompiledRecord): string {
  const classes = new Set(typeof current === 'string' ? current.split(/\s+/).filter(Boolean) : [])
  if (typeof patch.remove === 'string') {
    for (const name of patch.remove.split(/\s+/).filter(Boolean)) classes.delete(name)
  }
  if (typeof patch.add === 'string') {
    for (const name of patch.add.split(/\s+/).filter(Boolean)) classes.add(name)
  }
  return [...classes].join(' ')
}

/** Checks values accepted by the scalar and color resolver. */
function isScalar(value: unknown): value is string | number {
  return typeof value === 'string' || typeof value === 'number'
}

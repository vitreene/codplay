import type { Decor, EditorScene, Item, Keyframe } from '../app/commands/types'
import { resolveKeyframeChannel } from '../app/commands/types'
import { parseColor, prepareTween, resolveTween, type ColorValue, type InterpolationValue } from 'ace'
import { definedPoseProperties, loopTween, rotationTweenTarget, segmentLoop, segmentTurns, SegmentChain, type LoopTween, type PropertySegment } from '../segment-model/segment-chain'
import type { StyleDefaultCapture } from './types'
import { cssColorToCssOklch } from '../decor-editor/color-adapter'
import { normalizeAngleDegrees } from '../motion-editor/geometry'
import { resolveInitialPathRotation } from '../motion-editor/item-rotation/item-rotation'

/** Resolves one Decor into the style record consumed by the V2 tag component. */
export function resolveDecorStyle(decor: Decor | undefined): Record<string, unknown> {
  const decorStyle = resolveDecorChannelStyle(decor)
  return {
    ...decorStyle,
    ...resolvePoseChannelStyle(decor),
  }
}

/** Resolves the open decoration payload without projecting the current pose payload. */
export function resolveDecorChannelStyle(decor: Decor | undefined): Record<string, unknown> {
  return {
    ...resolveAuthoredStyle(decor?.style),
    ...resolveCustomStyle(decor?.custom),
  }
}

/**
 * Resolves the current pose projection of one Decor.
 *
 * `offset` is the current ed2 storage boundary for pose. It is deliberately kept behind this
 * adapter instead of being spread as a property whitelist through the builder; a later pose
 * contract can replace this projection without changing channel selection or decoration folding.
 */
export function resolvePoseChannelStyle(decor: Decor | undefined): Record<string, unknown> {
  return resolveOffsetAsStyle(decor?.offset)
}

/** Normalizes standalone CSS colors while preserving every other authored CSS value. */
function resolveAuthoredStyle(style: Decor['style']): Record<string, unknown> {
  if (style === undefined) return {}
  return Object.fromEntries(Object.entries(style).map(([property, value]) => [property, normalizeStyleValue(property, value)]))
}

/** Resolves the effective style at one keyframe using the ed2 cascade order. */
export function resolveKeyframeStyle(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
): Record<string, unknown> {
  const decorStyle = resolveKeyframeDecorStyle(scene, item, keyframe)
  return {
    ...decorStyle,
    ...resolveKeyframePoseStyle(scene, item, keyframe),
  }
}

/** Resolves all decoration-channel values through the keyframes up to one temporal point. */
export function resolveKeyframeDecorStyle(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
): Record<string, unknown> {
  return resolveDecorLayers(scene, item, keyframe, 'decoration')
    .reduce<Record<string, unknown>>(
      (style, decor) => ({ ...style, ...resolveDecorChannelStyle(decor) }),
      {},
    )
}

/**
 * The decoration style an item shows at one author time: the cascade of its last decoration keyframe
 * up to that time, and the properties running there interpolated by ACE on their own segments, with
 * the transient initial CSS defaults for a property its source does not set.
 */
export function resolveDecorationStyleAtTime(
  scene: EditorScene,
  item: Item,
  timeMs: number,
  styleDefaults?: StyleDefaultCapture,
): Record<string, unknown> {
  const keyframes = SegmentChain.decorations(scene, item).keyframes
  const source = keyframes.filter((keyframe) => keyframe.timeMs <= timeMs).at(-1)
  const base = source === undefined
    ? resolveDecorChannelStyle(scene.decors[item.initialDecorId])
    : resolveKeyframeDecorStyle(scene, item, source)
  return {
    ...styleDefaults?.values,
    ...base,
    ...resolveDecorationRunningStyle(scene, item, timeMs, styleDefaults),
  }
}

/**
 * The decoration properties running at one author time, interpolated by ACE on their own segments:
 * the value a keyframe that does not define a property shows for it.
 */
export function resolveDecorationRunningStyle(
  scene: EditorScene,
  item: Item,
  timeMs: number,
  styleDefaults?: StyleDefaultCapture,
): Record<string, unknown> {
  const segments = SegmentChain.decorations(scene, item)
    .propertySegments((keyframe) => definedDecorationProperties(scene.decors[keyframe.decorId]))
  return runningStyle(segments, timeMs, (segment) => {
    const toStyle = resolveKeyframeDecorStyle(scene, item, segment.target)
    return [resolveStyleDefaultsForTarget(resolveKeyframeDecorStyle(scene, item, segment.source), toStyle, styleDefaults), toStyle]
  }, () => 0, (segment, property) => realizedLoop(scene, segment, property))
}

/**
 * The pose properties running at one author time, interpolated by ACE on their own segments: the
 * value a keyframe that does not define a property shows for it.
 */
export function resolvePoseStyleAtTime(scene: EditorScene, item: Item, timeMs: number): Record<string, unknown> {
  const segments = SegmentChain.poses(scene, item)
    .propertySegments((keyframe) => definedPoseProperties(scene.decors[keyframe.decorId]))
  return runningStyle(segments, timeMs, (segment) => [
    resolveKeyframePoseStyle(scene, item, segment.source),
    resolveKeyframePoseStyle(scene, item, segment.target),
  ], (segment) => item.rotationMode === 'tangent' ? 0 : segmentTurns(scene, segment.target),
  (segment, property) => property === 'x' || property === 'y' ? undefined : realizedLoop(scene, segment, property))
}

/** The loop the Builder realizes on a property's segment (`loopTween`), if any: the same tween options. */
function realizedLoop(scene: EditorScene, segment: PropertySegment, property: string): LoopTween | undefined {
  const loop = segmentLoop(scene, segment.target, property)
  const options = loop === undefined ? undefined : loopTween(loop, segment.transition.durationMs)
  return typeof options === 'object' ? options : undefined
}

/**
 * The properties of the segments running strictly around one time, as the Builder's tweens resolve
 * them there (same transition, same shortest arc and turns for a rotation). A property ACE cannot
 * interpolate is not running: it changes at its target.
 */
function runningStyle(
  segments: readonly PropertySegment[],
  timeMs: number,
  endpoints: (segment: PropertySegment) => readonly [Record<string, unknown>, Record<string, unknown>],
  turns: (segment: PropertySegment) => number = () => 0,
  loops: (segment: PropertySegment, property: string) => LoopTween | undefined = () => undefined,
): Record<string, unknown> {
  return Object.fromEntries(segments
    .filter(({ source, target }) => source.timeMs < timeMs && timeMs < target.timeMs)
    .flatMap((segment) => {
      const [fromStyle, toStyle] = endpoints(segment)
      const { durationMs, startAtMs, ease } = segment.transition
      return segment.properties.flatMap((property) => {
        if (durationMs <= 0 || !isInterpolableStylePair(fromStyle[property], toStyle[property])) return []
        const [from, aligned] = alignColorSpaces(fromStyle[property], toStyle[property])
        const to = property === 'rotate' && typeof from === 'number' && typeof aligned === 'number'
          ? rotationTweenTarget(from, aligned, turns(segment))
          : aligned
        const tween = prepareTween({ from: from as InterpolationValue, to: to as InterpolationValue, duration: durationMs, ease, ...loops(segment, property) })
        return [[property, resolveTween(tween, timeMs - startAtMs)]]
      })
    }))
}

/** Fills only destination fields missing from the authored cascade with measured initial CSS. */
export function resolveStyleDefaultsForTarget(
  sourceStyle: Record<string, unknown>,
  targetStyle: Record<string, unknown>,
  capture?: StyleDefaultCapture,
): Record<string, unknown> {
  const fromStyle = { ...sourceStyle }
  if (capture === undefined) return fromStyle
  for (const [property, destination] of Object.entries(targetStyle)) {
    if (fromStyle[property] !== undefined) continue
    const measured = capture.values[property]
    if (measured === undefined) continue
    const value = normalizeMeasuredStyleDefault(measured, destination, capture.cqwWidthPx)
    if (value !== undefined) fromStyle[property] = value
  }
  return fromStyle
}

/** Resolves pose values through pose-channel keyframes while ignoring decoration-only points. */
export function resolveKeyframePoseStyle(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
): Record<string, unknown> {
  const pose = resolveDecorLayers(scene, item, keyframe, 'pose')
    .reduce<Record<string, unknown>>((style, decor) => {
      const next = { ...style, ...resolvePoseChannelStyle(decor) }
      const offset = decor?.offset
      if (offset === undefined) return next
      const hasX = offset.x != null || offset.translate?.x != null
      const hasY = offset.y != null || offset.translate?.y != null
      if (offset.x === null && offset.translate?.x == null && !hasX) delete next.x
      if (offset.y === null && offset.translate?.y == null && !hasY) delete next.y
      if (offset.width === null) delete next.width
      if (offset.height === null) delete next.height
      return next
    }, {})
  return item.rotationMode === 'tangent' ? { ...pose, rotate: resolveInitialPathRotation(scene, item) } : pose
}

/** The decoration properties a decor defines itself: its style and its custom CSS. */
export function definedDecorationProperties(decor: Decor | undefined): ReadonlySet<string> {
  return new Set(Object.keys(resolveDecorChannelStyle(decor)))
}

/** Resolves offset fields through the pose chain, retaining nulls that clear inherited geometry. */
export function resolveKeyframeOffset(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
): Decor['offset'] {
  const folded = resolveDecorLayers(scene, item, keyframe, 'pose')
    .reduce<Decor['offset']>((offset, decor) => mergeOffsetData(offset, decor?.offset), undefined)
  if (folded === undefined) return undefined
  // Turns and the tangent join belong to their keyframe's segments: they never cascade (L-11).
  const { turns: _turns, tangentJoin: _tangentJoin, ...offset } = folded
  const own = scene.decors[keyframe.decorId]?.offset
  return {
    ...offset,
    ...(own?.turns === undefined ? {} : { turns: own.turns }),
    ...(own?.tangentJoin === undefined ? {} : { tangentJoin: own.tangentJoin }),
  }
}

/**
 * The single cascade of an item at one keyframe: its initial decor, then the decor of every
 * keyframe up to and including `keyframe`, in temporal order. The `pose` channel keeps only pose
 * keyframes; `decoration` keeps them all, since a pose keyframe may also carry decoration values.
 * Each consumer folds these layers in its own representation (compiled style, editor patch).
 */
export function resolveDecorLayers(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
  channel: 'decoration' | 'pose',
): Array<Decor | undefined> {
  const orderedKeyframes = [...item.keyframes].sort((left, right) => left.timeMs - right.timeMs)
  const keyframeIndex = orderedKeyframes.findIndex((candidate) => candidate.id === keyframe.id)
  const keyframes = keyframeIndex >= 0 ? orderedKeyframes.slice(0, keyframeIndex + 1) : [keyframe]
  const layerKeyframes = channel === 'pose'
    ? keyframes.filter((candidate) => resolveKeyframeChannel(candidate) === 'pose')
    : keyframes
  return [scene.decors[item.initialDecorId], ...layerKeyframes.map((candidate) => scene.decors[candidate.decorId])]
}

/** Resolves the item's initial decor when no keyframe exists yet. */
export function resolveInitialStyle(scene: EditorScene, item: Item): Record<string, unknown> {
  return resolveDecorStyle(scene.decors[item.initialDecorId])
}

/** Resolves the initial structured offset before any pose keyframe. */
export function resolveInitialOffset(scene: EditorScene, item: Item): Decor['offset'] {
  return scene.decors[item.initialDecorId]?.offset
}

/** Resolves the static class value at one keyframe without treating classes as interpolable data. */
export function resolveKeyframeClassName(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
): string | undefined {
  const classes = resolveDecorLayers(scene, item, keyframe, 'decoration')
    .filter((decor) => decor?.classes !== undefined)
    .at(-1)?.classes
  return normalizeClassName(classes)
}

/** Resolves the static root decor without introducing an empty style value. */
export function resolveRootStyle(scene: EditorScene): Record<string, unknown> {
  return resolveDecorStyle(scene.rootDecorId === undefined ? undefined : scene.decors[scene.rootDecorId])
}

/** Resolves the root's static classes while preserving their editor-authored ordering. */
export function resolveRootClassName(scene: EditorScene): string | undefined {
  return normalizeClassName(scene.rootDecorId === undefined ? undefined : scene.decors[scene.rootDecorId]?.classes)
}

/** Resolves the item's static class value when it has no keyframe yet. */
export function resolveInitialClassName(scene: EditorScene, item: Item): string | undefined {
  return normalizeClassName(scene.decors[item.initialDecorId]?.classes)
}

/** Computes a forward style diff; absent destination properties are intentionally untouched. */
export function computeStyleDiff(
  fromStyle: Record<string, unknown>,
  toStyle: Record<string, unknown>,
): Record<string, unknown> {
  const diff: Record<string, unknown> = {}
  for (const [property, value] of Object.entries(toStyle)) {
    if (areStyleValuesEqual(fromStyle[property], value)) continue
    diff[property] = value
  }
  return diff
}

/** Compares primitive and structured logical style values without relying on object identity. */
function areStyleValuesEqual(source: unknown, destination: unknown): boolean {
  if (Object.is(source, destination)) return true
  if (Array.isArray(source) || Array.isArray(destination)) {
    if (!Array.isArray(source) || !Array.isArray(destination) || source.length !== destination.length) return false
    return source.every((value, index) => areStyleValuesEqual(value, destination[index]))
  }
  if (!isPlainStyleRecord(source) || !isPlainStyleRecord(destination)) return false
  const sourceKeys = Object.keys(source)
  const destinationKeys = Object.keys(destination)
  if (sourceKeys.length !== destinationKeys.length) return false
  return sourceKeys.every((key) => key in destination && areStyleValuesEqual(source[key], destination[key]))
}

/** Narrows one style value to a non-array record for structural comparison. */
function isPlainStyleRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

/** Reports whether two complete style values expose a numeric structure ACE can interpolate. */
export function isInterpolableStylePair(from: unknown, to: unknown): boolean {
  // An absent source is not an implicit CSS default. The builder has no authored value to
  // interpolate from; callers must route that destination-only property through the discrete
  // keyframe channel instead of emitting a V2 tween that the resolver cannot materialize.
  if (from === undefined || to === undefined) return false
  if (typeof from !== 'string' || typeof to !== 'string') return true
  const sourceColor = isColorString(from)
  const destinationColor = isColorString(to)
  if (sourceColor || destinationColor) return sourceColor && destinationColor
  const sourceNumbers = extractNumericParts(from).length
  const destinationNumbers = extractNumericParts(to).length
  if (sourceNumbers === 0 || sourceNumbers !== destinationNumbers) return false
  try {
    prepareTween({
      from: from as InterpolationValue,
      to: to as InterpolationValue,
      duration: 1,
      ease: 'linear',
    })
    return true
  } catch {
    return false
  }
}

/** Converts measured physical lengths only when the authored destination uses logical cqw. */
function normalizeMeasuredStyleDefault(
  measured: unknown,
  destination: unknown,
  cqwWidthPx: number | null,
): unknown {
  if (typeof measured !== 'string' || typeof destination !== 'string' || !/(?:^|[^a-z])cqw\b/i.test(destination)) {
    return measured
  }
  const pixelLength = /([+-]?(?:\d+\.?\d*|\.\d+))px\b/gi
  let unresolvedNonZero = false
  const normalized = measured.replace(pixelLength, (_match, numeric: string) => {
    const value = Number(numeric)
    if (cqwWidthPx === null || cqwWidthPx <= 0) {
      if (value === 0) return '0cqw'
      unresolvedNonZero = true
      return _match
    }
    const cqw = Math.round((value / cqwWidthPx) * 1e6) / 1e6
    return `${cqw}cqw`
  })
  return unresolvedNonZero ? undefined : normalized
}

/** Recognizes colors through the existing ACE parser, without a CSS property list. */
function isColorString(value: string): boolean {
  try {
    parseColor(value)
    return true
  } catch {
    return false
  }
}

/**
 * Puts the two endpoints of one color tween in a single ACE color space. Documents may hold sRGB
 * colors (hex, rgb, named) next to the oklch the palette writes, and ACE only tweens within one
 * space: the sRGB endpoint facing an oklch one is converted to oklch. Any other pair is unchanged.
 */
export function alignColorSpaces(from: unknown, to: unknown): [unknown, unknown] {
  if (!isColorValue(from) || !isColorValue(to) || from.space === to.space) return [from, to]
  return [toOklch(from), toOklch(to)]
}

/** Narrows one resolved style value to an ACE color. */
function isColorValue(value: unknown): value is ColorValue {
  return typeof value === 'object' && value !== null && (value as { kind?: unknown }).kind === 'color'
}

/** Converts one ACE sRGB color (normalized channels) to its oklch equivalent, keeping alpha. */
function toOklch(color: ColorValue): ColorValue {
  if (color.space === 'oklch') return color
  const [red, green, blue] = color.coords.map((channel) => Math.round(channel * 255))
  return parseColor(cssColorToCssOklch(`rgba(${red}, ${green}, ${blue}, ${color.alpha})`))
}

/** Counts numeric components used by ACE's generic compound-value interpolation. */
function extractNumericParts(value: string): readonly string[] {
  return value.match(/[-+]?(?:\d+\.?\d*|\.?\d+)(?:[eE][-+]?\d+)?/g) ?? []
}

/** Reports whether a Decor contains structured offset data. */
export function hasOffsetData(decor: Decor | undefined): boolean {
  return decor?.offset !== undefined && Object.keys(decor.offset).length > 0
}

/** Resolves structured offset lengths into unitless V2 transport values. */
export function resolveOffsetAsStyle(offset: Decor['offset']): Record<string, unknown> {
  if (offset === undefined) return {}
  const style: Record<string, unknown> = {}
  if (offset.x != null) style.x = offset.x
  if (offset.y != null) style.y = offset.y
  if (offset.translate?.x != null) style.x = offset.translate.x
  if (offset.translate?.y != null) style.y = offset.translate.y
  if (offset.width != null) style.width = offset.width
  if (offset.height != null) style.height = offset.height
  if (offset.rotate !== undefined) style.rotate = normalizeAngleDegrees(offset.rotate)
  if (offset.scale?.x !== undefined) style.scaleX = offset.scale.x
  if (offset.scale?.y !== undefined) style.scaleY = offset.scale.y
  if (offset.rotationOrigin !== undefined) {
    style['transform-origin'] = `${offset.rotationOrigin.fx * 100}% ${offset.rotationOrigin.fy * 100}%`
  }
  return style
}

/** Folds one sparse offset over its inherited fields without losing explicit clear markers. */
function mergeOffsetData(
  base: Decor['offset'],
  addition: Decor['offset'],
): Decor['offset'] {
  if (addition === undefined) return base
  return {
    ...base,
    ...addition,
    ...(base?.translate === undefined && addition.translate === undefined
      ? {}
      : { translate: { ...base?.translate, ...addition.translate } }),
    ...(base?.scale === undefined && addition.scale === undefined
      ? {}
      : { scale: { ...base?.scale, ...addition.scale } }),
  } as Decor['offset']
}

/** Reports whether a Decor uses an editor zone that is intentionally deferred to the zones tranche. */
export function hasZoneAssignment(decor: Decor | undefined): boolean {
  return decor?.zoneId !== undefined && decor.zoneId !== null
}

/** Resolves the small CSS declaration syntax stored in Decor.custom without qualifying its values. */
export function resolveCustomStyle(custom: string | undefined): Record<string, unknown> {
  if (custom === undefined || custom.trim() === '') return {}

  const style: Record<string, unknown> = {}
  for (const declaration of custom.split(';')) {
    const separator = declaration.indexOf(':')
    if (separator < 0) continue
    const property = declaration.slice(0, separator).trim()
    const value = declaration.slice(separator + 1).trim()
    if (property !== '' && value !== '') style[property] = normalizeStyleValue(property, value)
  }
  return style
}

/** Parses a complete color token only for a color-named property. */
function normalizeStyleValue(property: string, value: unknown): unknown {
  if (!isColorProperty(property) || typeof value !== 'string') return value
  try {
    return parseColor(value)
  } catch {
    return value
  }
}

/** Recognizes CSS color property naming without maintaining a fixed property whitelist. */
function isColorProperty(property: string): boolean {
  const normalized = property.trim()
  if (normalized.startsWith('--')) return false
  return normalized === 'color'
    || normalized.endsWith('-color')
    || normalized.endsWith('Color')
}

/** Normalizes the editor's string-or-array class form to the V2 className string form. */
function normalizeClassName(value: Decor['classes'] | undefined): string | undefined {
  if (value === undefined) return undefined
  const className = Array.isArray(value) ? value.join(' ') : value
  const normalized = className.trim().replace(/\s+/g, ' ')
  return normalized === '' ? undefined : normalized
}

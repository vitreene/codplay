/** Interpolation actions of one item: its decor segments and its pose segments, as ACE tweens and `move`. */
import type { Move } from 'codplay'
import { prepareSvgPath } from 'ace'
import type { EditorScene, Item, Keyframe } from '../app/commands/types'
import { definedPoseProperties, loopKey, loopTween, rotationTweenTarget, segmentLoop, segmentTangentJoin, segmentTurns, type PropertySegment, type SegmentChain } from '../segment-model/segment-chain'
import { resolveTangentJoinRotationOffset, type MotionProjection } from './item-rotation/tangent-reference'
import { OFFSET_STYLE_PROPERTIES } from '../decor-editor/units'
import { alignColorSpaces, computeStyleDiff, definedDecorationProperties, isInterpolableStylePair, resolveKeyframeDecorStyle, resolveStyleDefaultsForTarget, resolveKeyframeClassName, resolveKeyframePoseStyle } from './decor-resolution'
import type { StyleDefaultCapture, StyleDefaultRequest, BuilderDiagnostic } from './types'
import { resolvePlacementTargetAtPoseKeyframe, resolveMoveTarget } from './capsule-resolution'
import { error } from './diagnostics'

export type ClassNameAction = Readonly<{ add?: string; remove?: string }>
type DecorAction = Readonly<{
  name: string
  style?: Record<string, unknown>
  className?: ClassNameAction
  startAt: number
  move?: Move
}>

/**
 * Builds the interpolation actions of one item: each decoration and pose property runs between the
 * keyframes that define it, through the single ACE style action; the position segments carry `move`.
 */
export function buildInterpolationActions(
  scene: EditorScene,
  item: Item,
  parentPersoId: string,
  decorations: SegmentChain,
  poses: SegmentChain,
  preRollMs: number,
  diagnostics: BuilderDiagnostic[],
  initialClassName: string | undefined,
  styleDefaults: StyleDefaultCapture | undefined,
  styleDefaultRequests: StyleDefaultRequest[],
  projection: MotionProjection | undefined,
  rotationBaseline: number | undefined,
  holdsPose = false,
): Readonly<{ actions: DecorAction[] }> {
  const actions: DecorAction[] = []
  const missingStyleDefaultProperties = new Set<string>()
  const invalidPathKeyframeIds = new Set<string>()
  /** Name of the action of one segment: its target, and its source when keyframes lie between them. */
  const actionName = (prefix: string, { source, target, adjacent }: PropertySegment) =>
    `${item.id}-${prefix}-${target.id}${adjacent ? '' : `-from-${source.id}`}`
  /** Only the properties a segment carries: the others run on their own segments. */
  const pick = (style: Record<string, unknown>, properties: readonly string[]) =>
    Object.fromEntries(Object.entries(style).filter(([property]) => properties.includes(property)))

  // Each pose property runs between the keyframes that define it; the position segments carry `move`.
  const poseSegments = poses.propertySegments((keyframe) => definedPoseProperties(scene.decors[keyframe.decorId]))
    .map((segment) => {
      const fromStyle = resolvePlacementPoseStyle(scene, item, segment.source, resolveKeyframePoseStyle(scene, item, segment.source))
      const targetStyle = resolvePlacementPoseStyle(scene, item, segment.target, resolveKeyframePoseStyle(scene, item, segment.target))
      const authoredTurns = segment.properties.includes('rotate') ? segmentTurns(scene, segment.target) : 0
      // On the tangent the rotation follows the trajectory: turns are not realized there (L-11).
      if (authoredTurns !== 0 && item.rotationMode === 'tangent') {
        diagnostics.push({
          level: 'warning',
          code: 'EDITOR_V2_TURNS_ON_TANGENT',
          message: 'Turns are not realized on an item that follows its trajectory.',
          context: { itemId: item.id, keyframeId: segment.target.id },
        })
      }
      const turns = item.rotationMode === 'tangent' ? 0 : authoredTurns
      const diff = pick(computeStyleDiff(fromStyle, targetStyle), segment.properties)
      return {
        segment,
        fromStyle,
        // Turns make the rotation run even between two equal angles.
        diff: turns === 0 ? diff : { ...diff, rotate: targetStyle.rotate ?? 0 },
        turns,
        moves: segment.properties.includes('x') || segment.properties.includes('y'),
      }
    })
  const positionSegments = poseSegments.filter(({ moves }) => moves)
  // A tangent pause (no authored path, no translation) has no direction to follow: no `move`, so the
  // oriented pose of the incoming segment stays shown; it is transparent to the next join.
  const pauses = positionSegments.map(({ segment, diff }) => item.rotationMode === 'tangent'
    && scene.decors[segment.target.decorId]?.path === undefined
    && !('x' in diff) && !('y' in diff))
  const motions = new Map(positionSegments.map(({ segment }, index) => {
    const { source, target: destination } = segment
    const tangentPause = pauses[index]!
    const path = tangentPause ? undefined : segment.path
    const hasMotionPath = path !== undefined
    let validMotionPath = true
    if (hasMotionPath && path !== undefined) {
      try {
        prepareSvgPath(path, { traversal: 'arc-length', precision: 2 })
      } catch (cause) {
        diagnostics.push(error(
          'EDITOR_V2_MOTION_PATH_INVALID',
          cause instanceof Error ? cause.message : 'The authored motion path is invalid.',
          { itemId: item.id, keyframeId: destination.id, decorId: destination.decorId },
        ))
        invalidPathKeyframeIds.add(destination.id)
        validMotionPath = false
      }
    }
    // The incoming segment of the join is the last one that moves: pauses before this segment are skipped.
    const incoming = positionSegments[pauses.slice(0, index).findLastIndex((pause) => !pause)]?.segment
    const canResolveTangentSegment = validMotionPath && !invalidPathKeyframeIds.has(source.id)
      && projection !== undefined
      && [source, destination].every(keyframe => resolvePlacementTargetAtPoseKeyframe(scene, item, keyframe) === null)
    const tangentJoinRotationOffset = item.rotationMode === 'tangent'
      && incoming !== undefined && canResolveTangentSegment
      && [incoming.source, incoming.target, source, destination].every(keyframe => resolvePlacementTargetAtPoseKeyframe(scene, item, keyframe) === null)
      ? resolveTangentJoinRotationOffset(scene, item, incoming.source, incoming.target, source, destination)
      : undefined
    return [segment, {
      sourceTargetId: resolvePlacementTargetAtPoseKeyframe(scene, item, source),
      destinationTargetId: resolvePlacementTargetAtPoseKeyframe(scene, item, destination),
      path,
      hasMotionPath,
      validMotionPath,
      // After a captured `move` along a path, the item keeps that placement (a path tween writes its
      // position into the state).
      followsMotionPath: !tangentPause && positionSegments.slice(0, index).some(({ segment: previous }) => {
        const previousPath = scene.decors[previous.target.decorId]?.path
        return typeof previousPath === 'string' && previousPath.trim() !== ''
          && resolvePlacementTargetAtPoseKeyframe(scene, item, previous.source) !== resolvePlacementTargetAtPoseKeyframe(scene, item, previous.target)
      }),
      tangentJoinRotationOffset,
    }] as const
  }))

  // The loops each keyframe carries that a segment realizes, as `keyframeId:key`.
  const loopedKeys = new Set<string>()
  // Each decoration property runs between the keyframes that define it.
  const decorationSegments = decorations.propertySegments((keyframe) => definedDecorationProperties(scene.decors[keyframe.decorId]))
  for (const segment of decorationSegments) {
    const { source, target: destination, transition } = segment
    const sourceDecorStyle = resolveKeyframeDecorStyle(scene, item, source)
    const targetDecorStyle = pick(resolveKeyframeDecorStyle(scene, item, destination), segment.properties)
    const fromStyle = resolveStyleDefaultsForTarget(sourceDecorStyle, targetDecorStyle, styleDefaults)
    const missingDefaults = Object.keys(targetDecorStyle).filter((property) => fromStyle[property] === undefined)
    missingDefaults.forEach((property) => missingStyleDefaultProperties.add(property))
    const diff = computeStyleDiff(fromStyle, targetDecorStyle)
    const { durationMs, ease, startAtMs } = transition
    const startAt = startAtMs + preRollMs
    const style = buildStyleTransition(fromStyle, diff, durationMs, ease)
    applySegmentLoops(scene, item, segment, style.interpolated, durationMs, diagnostics, loopedKeys)
    const name = actionName('decor-kf', segment)
    if (Object.keys(style.interpolated).length > 0) {
      actions.push({ name, style: style.interpolated, startAt })
    }
    if (Object.keys(style.discrete).length > 0) {
      actions.push({ name: `${name}-discrete`, style: style.discrete, startAt: destination.timeMs + preRollMs })
    }
  }
  // Classes are discrete: they change at each decoration keyframe.
  for (const [index, { source, target: destination }] of decorations.segments.entries()) {
    const className = buildClassNameTransition(
      index === 0 ? initialClassName : resolveKeyframeClassName(scene, item, source),
      resolveKeyframeClassName(scene, item, destination),
    )
    if (className !== undefined) {
      actions.push({ name: `${item.id}-decor-kf-${destination.id}-classes`, className, startAt: destination.timeMs + preRollMs })
    }
  }

  if (missingStyleDefaultProperties.size > 0) {
    styleDefaultRequests.push({
      itemId: item.id,
      initialTimeMs: poses.keyframes[0]?.timeMs ?? 0,
      properties: [...missingStyleDefaultProperties].sort(),
    })
  }

  for (const { segment, fromStyle, diff, turns } of holdsPose ? [] : poseSegments) {
    const { source, target: destination, transition, clock: poseTiming } = segment
    const motion = motions.get(segment)
    if (motion?.validMotionPath === false) continue
    const hasMotionPath = motion?.hasMotionPath === true
    const orientToPath = hasMotionPath && item.rotationMode === 'tangent'
    const placementChanged = motion !== undefined && motion.sourceTargetId !== motion.destinationTargetId
    if (Object.keys(diff).length === 0 && !hasMotionPath && !placementChanged) continue

    const { durationMs, ease, startAtMs } = transition
    // `poseTiming`, the segment clock: a timed path moves over its whole interval from the source KF.
    const hasTimedMotionPath = hasMotionPath && destination.timeMs > source.timeMs
    const startAt = startAtMs + preRollMs
    const name = actionName('kf', segment)
    const pathTransition = motion === undefined || !hasTimedMotionPath ? undefined : {
      duration: poseTiming.durationMs,
      ease: poseTiming.ease,
      ...(motion.path === undefined ? {} : { path: motion.path }),
      orientToPath,
      // From the join to the initial angle, each end raised by what its keyframe still carries of a
      // join a cut split (`offset.tangentJoin`).
      ...(orientToPath ? {
        rotateOffset: {
          from: (motion.tangentJoinRotationOffset ?? rotationBaseline ?? 0) + segmentTangentJoin(scene, source),
          to: (rotationBaseline ?? 0) + segmentTangentJoin(scene, destination),
        },
      } : {}),
    }
    // A trajectory that keeps its placement is an x/y tween along the path (D4): no capture, the
    // same pose at Seek and Play, held by the state. A change of placement keeps `move` to its target.
    const pathTween = pathTransition !== undefined && !placementChanged ? segmentPathTween(fromStyle, diff, pathTransition) : null
    // Only a captured `move` measures the geometry of its bounds; a path tween interpolates the style.
    const style = buildStyleTransition(fromStyle, diff, durationMs, ease, true, hasTimedMotionPath && pathTween === null, turns)
    if (pathTween !== null) {
      Object.assign(style.interpolated, pathTween)
      delete style.discrete.x
      delete style.discrete.y
    }
    applySegmentLoops(scene, item, segment, style.interpolated, durationMs, diagnostics, loopedKeys)
    const move: Move | undefined = motion === undefined || pathTween !== null
      ? undefined
      : pathTransition !== undefined || placementChanged
        ? {
          target: resolveMoveTarget(parentPersoId, motion.destinationTargetId),
          transition: pathTransition ?? { duration: durationMs, ease },
        }
        : motion.followsMotionPath ? { target: resolveMoveTarget(parentPersoId, motion.destinationTargetId) } : undefined
    if (Object.keys(style.interpolated).length > 0 || move !== undefined) {
      actions.push({
        name,
        ...(Object.keys(style.interpolated).length === 0 ? {} : { style: style.interpolated }),
        ...(move === undefined ? {} : { move }),
        startAt: hasTimedMotionPath ? poseTiming.startAtMs + preRollMs : startAt,
      })
    }
    if (Object.keys(style.discrete).length > 0) {
      actions.push({
        name: `${name}-discrete`,
        style: style.discrete,
        startAt: destination.timeMs + preRollMs,
      })
    }
  }
  // A loop on a property whose segment does not end at its keyframe repeats nothing: it is reported.
  for (const keyframe of holdsPose ? [] : item.keyframes) {
    for (const key of Object.keys(scene.decors[keyframe.decorId]?.loop ?? {})) {
      if (loopedKeys.has(`${keyframe.id}:${key}`)) continue
      diagnostics.push({
        level: 'warning',
        code: 'EDITOR_V2_LOOP_WITHOUT_SEGMENT',
        message: 'A repeated property has no segment ending at this keyframe.',
        context: { itemId: item.id, keyframeId: keyframe.id, property: key },
      })
    }
  }
  return { actions }
}

/**
 * Writes the repetition of the looped properties of one segment on their tweens (L-7): `loop`,
 * `alternate` and the duration of one pass, the segment's start and total duration unchanged. A loop
 * the segment cannot realize is reported and its property runs once: a property that is not tweened
 * (equal on both sides, discrete), the position (the trajectory never loops), an invalid count.
 */
function applySegmentLoops(
  scene: EditorScene,
  item: Item,
  segment: PropertySegment,
  interpolated: Record<string, unknown>,
  durationMs: number,
  diagnostics: BuilderDiagnostic[],
  loopedKeys: Set<string>,
): void {
  for (const property of segment.properties) {
    const loop = segmentLoop(scene, segment.target, property)
    if (loop === undefined) continue
    loopedKeys.add(`${segment.target.id}:${loopKey(property)}`)
    const tween = interpolated[property]
    const options = loopTween(loop, durationMs)
    const issue = property === 'x' || property === 'y' ? 'position'
      : typeof tween !== 'object' || tween === null || !('to' in tween) ? 'not-tweened'
        : typeof options === 'string' ? options : undefined
    if (issue !== undefined) {
      diagnostics.push({
        level: 'warning',
        code: 'EDITOR_V2_LOOP_NOT_REALIZED',
        message: 'A repeated property runs once on its segment.',
        context: { itemId: item.id, keyframeId: segment.target.id, property: loopKey(property), reason: issue },
      })
      continue
    }
    interpolated[property] = { ...(tween as Record<string, unknown>), ...(options as Record<string, unknown>) }
  }
}

/**
 * The x/y tweens of a trajectory that keeps its placement: both axes follow the path between the
 * segment's two positions, with the transition of the pose segment; the orientation rides on `x`.
 * Null when a position is not numeric.
 */
function segmentPathTween(
  fromStyle: Readonly<Record<string, unknown>>,
  diff: Readonly<Record<string, unknown>>,
  transition: Readonly<{ duration: number; ease: string; path?: string; orientToPath: boolean; rotateOffset?: Readonly<{ from: number; to: number }> }>,
): Readonly<Record<'x' | 'y', Record<string, unknown>>> | null {
  const target = { ...fromStyle, ...diff }
  const values = [fromStyle.x, fromStyle.y, target.x, target.y]
  if (!values.every((value): value is number => typeof value === 'number')) return null
  const [fromX, fromY, toX, toY] = values
  const { orientToPath, rotateOffset, ...timing } = transition
  return {
    x: { from: fromX, to: toX, ...timing, ...(orientToPath ? { orientToPath, ...(rotateOffset === undefined ? {} : { rotateOffset }) } : {}) },
    y: { from: fromY, to: toY, ...timing },
  }
}

/** Clears inherited x/y runtime offsets when a pose returns to its structural zone target. */
function resolvePlacementPoseStyle(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
  style: Record<string, unknown>,
): Record<string, unknown> {
  return resolvePlacementTargetAtPoseKeyframe(scene, item, keyframe) === null
    ? style
    : { x: 0, y: 0, ...style }
}

/** Builds the visual class delta independently of the frame placement classes. */
function buildClassNameTransition(
  fromDecorClassName: string | undefined,
  toDecorClassName: string | undefined,
): ClassNameAction | undefined {
  const from = classTokens(fromDecorClassName)
  const to = classTokens(toDecorClassName)
  const remove = [...from].filter((token) => !to.has(token)).join(' ')
  const add = [...to].filter((token) => !from.has(token)).join(' ')
  if (remove === '' && add === '') return undefined
  return {
    ...(add === '' ? {} : { add }),
    ...(remove === '' ? {} : { remove }),
  }
}

/** Splits one complete class string into stable tokens for a discrete delta. */
function classTokens(value: string | undefined): Set<string> {
  return new Set(value?.split(/\s+/).filter((token) => token !== '') ?? [])
}

/** Converts a destination diff into tween and discrete channels. */
function buildStyleTransition(
  fromStyle: Record<string, unknown>,
  diff: Record<string, unknown>,
  durationMs: number,
  ease: string,
  poseRotationIdentity = false,
  capturesMotionGeometry = false,
  turns = 0,
): { interpolated: Record<string, unknown>; discrete: Record<string, unknown> } {
  const interpolated: Record<string, unknown> = {}
  const discrete: Record<string, unknown> = {}
  for (const [property, value] of Object.entries(diff)) {
    // Missing pose transforms use their CSS defaults without densifying source decor.
    const from = fromStyle[property]
      ?? (poseRotationIdentity && property === 'rotate' && typeof value === 'number' ? 0 : undefined)
      ?? (poseRotationIdentity && (property === 'scaleX' || property === 'scaleY')
        && typeof value === 'number' ? 1 : undefined)
      ?? (poseRotationIdentity && property === 'transform-origin' ? '50% 50%' : undefined)
    // FIRST precedes this action; LAST includes its resolved pose. Geometry-only assignments
    // therefore belong here even when the style resolver cannot tween the authored pair.
    if (capturesMotionGeometry && OFFSET_STYLE_PROPERTIES.has(property)
      && (from === undefined || !isInterpolableStylePair(from, value) || isCssCalc(from) || isCssCalc(value))) {
      if (value !== undefined) interpolated[property] = value
      continue
    }
    // Structured x/y channels are qualified as logical lengths by CodPlay. A CSS `calc()` that
    // mixes cqw with px cannot be represented by that channel's tween resolver, even though it is
    // valid CSS. Keep the authored endpoint as a discrete value; this preserves the open Decor
    // property and avoids teaching the core runtime about an editor-only border projection.
    if ((property === 'x' || property === 'y') && (isCssCalc(from) || isCssCalc(value))) {
      if (value !== undefined) discrete[property] = value
      continue
    }
    if (from === undefined) {
      // The destination property is authored, but the source has no authored value. Applying it
      // at the destination preserves the keyframe state without inventing a CSS endpoint.
      if (value !== undefined) discrete[property] = value
      continue
    }
    if (!isInterpolableStylePair(from, value)) {
      // A property with two authored endpoints still has a real destination value even when
      // ACE cannot interpolate it (font family, text alignment, object-fit, ...). Keep it in the
      // open discrete channel instead of dropping it behind a property whitelist.
      if (value !== undefined) discrete[property] = value
      continue
    }
    // Authored angles are stored normalized in [−180°, 180°). Between two pose keyframes the
    // rotation takes the shortest arc, plus the turns of the segment: only the tween target is
    // unwrapped, never the Decor.
    const [colorFrom, colorTo] = alignColorSpaces(from, value)
    const to = property === 'rotate' && typeof from === 'number' && typeof value === 'number'
      ? rotationTweenTarget(from, value, turns)
      : colorTo
    interpolated[property] = { from: colorFrom, to, duration: durationMs, ease }
  }
  return { interpolated, discrete }
}

/** Identifies a raw CSS calculation that cannot be encoded as a structured logical length tween. */
function isCssCalc(value: unknown): boolean {
  return typeof value === 'string' && /^\s*calc\(/i.test(value)
}

import { parseEase } from 'ace'
import { TransitionTiming } from '@codplay/capsule-automation'
import { resolveKeyframeChannel } from '../app/commands/types'
import type { Decor, EditorScene, Item, Keyframe, SegmentLoop } from '../app/commands/types'
import { DEFAULT_EASING } from '../sequence-editor/constants'
import { STRAIGHT_MOTION_PATH } from '../motion-editor/item-rotation/item-rotation'
import { normalizeAngleDegrees } from '../motion-editor/geometry'

/** Author-time clock of one segment: start, duration and ACE easing. */
export type SegmentClock = Readonly<{ startAtMs: number; durationMs: number; ease: string }>

/** One segment of a chain: the two keyframes it joins and how its values run between them. */
export type Segment = Readonly<{
  source: Keyframe
  target: Keyframe
  /** Transition window: `transitionIn` of the target, else `transitionOut` of the source, else the interval. */
  transition: SegmentClock
  /** Path of a pose segment: the target's `Decor.path`, or the straight path of a tangent item. */
  path: string | undefined
  /** Clock the segment's values follow: a timed path runs over the whole interval from its source. */
  clock: SegmentClock
}>

/**
 * The segments of one item's chain, in time order: the single reading of where a segment starts and
 * ends, of its transition and of its clock, for the Builder, the Selection Frame, the ghosts and the
 * keyframe insertion (`plan/2026-12-02-modele-de-segments-plan.md`). The pose chain joins the pose
 * keyframes; a decoration chain joins the keyframes its resolver gives.
 */
export class SegmentChain {
  readonly keyframes: readonly Keyframe[]
  readonly segments: readonly Segment[]
  /** Builds the segment joining two keyframes of the chain, adjacent or not. */
  private readonly between: (source: Keyframe, target: Keyframe) => Segment

  private constructor(keyframes: readonly Keyframe[], between: (source: Keyframe, target: Keyframe) => Segment) {
    this.keyframes = keyframes
    this.between = between
    this.segments = keyframes.slice(1).map((target, index) => between(keyframes[index]!, target))
  }

  /** The pose keyframes of an item in time order: the endpoints of its spatial segments. */
  static poseKeyframes(item: Item): Keyframe[] {
    return [...item.keyframes]
      .filter((keyframe) => resolveKeyframeChannel(keyframe) === 'pose')
      .sort((left, right) => left.timeMs - right.timeMs)
  }

  /** The pose chain of an item: its spatial segments, each with its path and its clock. */
  static poses(scene: EditorScene, item: Item): SegmentChain {
    return new SegmentChain(SegmentChain.poseKeyframes(item), (source, target) => {
      const transition = resolveTransition(source, target)
      const path = resolvePath(scene, item, target)
      const intervalMs = Math.max(0, target.timeMs - source.timeMs)
      const clock = path === undefined || intervalMs <= 0
        ? transition
        : { startAtMs: source.timeMs, durationMs: intervalMs, ease: transition.ease }
      return { source, target, transition, path, clock }
    })
  }

  /**
   * The position chain of an item: its first pose keyframe and the pose keyframes that define its
   * position. The trajectory runs through the others (`plan/2026-12-02-modele-de-segments-plan.md`).
   */
  static positions(scene: EditorScene, item: Item): SegmentChain {
    const poses = SegmentChain.poses(scene, item)
    const keyframes = poses.keyframes.filter((keyframe, index) => index === 0 || definedPoseProperties(scene.decors[keyframe.decorId]).has('x'))
    return new SegmentChain(keyframes, poses.between)
  }

  /**
   * The decoration chain of an item: its first keyframe, which starts it, then the keyframes that
   * carry decoration (`carriesDecoration`), in time order. Its values follow the transition window.
   */
  static decorations(scene: EditorScene, item: Item): SegmentChain {
    const keyframes = [...item.keyframes].sort((left, right) => left.timeMs - right.timeMs).filter((keyframe, index) =>
      index === 0 || resolveKeyframeChannel(keyframe) === 'decor' || carriesDecoration(scene.decors[keyframe.decorId]))
    return new SegmentChain(keyframes, (source, target) => {
      const transition = resolveTransition(source, target)
      return { source, target, transition, path: undefined, clock: transition }
    })
  }

  /**
   * The segments of each property (`plan/2026-12-02-modele-de-segments-plan.md`, step 2): a keyframe
   * ends, for each property it defines, the segment started by the last keyframe before it that
   * defines that property, the first keyframe of the chain defining them all. A segment follows the
   * transition of its target; the keyframes it skips leave its properties untouched. The properties
   * sharing both keyframes share one segment, in the order of their targets.
   */
  propertySegments(definedProperties: (keyframe: Keyframe) => ReadonlySet<string>): PropertySegment[] {
    const defined = this.keyframes.map(definedProperties)
    return this.keyframes.slice(1).flatMap((target, offset) => {
      const index = offset + 1
      const bySource = new Map<number, string[]>()
      for (const property of defined[index]!) {
        const sourceIndex = Math.max(0, defined.slice(1, index).findLastIndex((properties) => properties.has(property)) + 1)
        bySource.set(sourceIndex, [...bySource.get(sourceIndex) ?? [], property])
      }
      return [...bySource].sort(([left], [right]) => right - left).map(([sourceIndex, properties]) => ({
        ...this.between(this.keyframes[sourceIndex]!, target),
        properties,
        adjacent: sourceIndex === index - 1,
      }))
    })
  }

  /** The segment `timeMs` lies strictly inside, or null when it is outside the chain or on a keyframe. */
  around(timeMs: number): Segment | null {
    if (this.keyframes.some((keyframe) => keyframe.timeMs === timeMs)) return null
    return this.segments.find((segment) => segment.source.timeMs < timeMs && timeMs < segment.target.timeMs) ?? null
  }

  /** The segment that ends at a keyframe of the chain. */
  endingAt(keyframeId: string): Segment | undefined {
    return this.segments.find((segment) => segment.target.id === keyframeId)
  }
}

/**
 * The segment of some properties between the last keyframe before its target that defines them and
 * that target; `adjacent` when no keyframe of the chain lies between them.
 */
export type PropertySegment = Segment & Readonly<{ properties: readonly string[]; adjacent: boolean }>

/**
 * The pose properties a decor defines itself, as compiled style keys: a keyframe cuts only their
 * segments (`SegmentChain.propertySegments`). A placement (zone or cell) defines the position, so does
 * a path, the shape of the position segment ending there; turns define the rotation they add to; an
 * explicit `null` defines its field too: it clears it.
 */
export function definedPoseProperties(decor: Decor | undefined): ReadonlySet<string> {
  const offset = decor?.offset ?? {}
  const positioned = 'x' in offset || 'y' in offset || 'translate' in offset
    || (decor !== undefined && ('zoneId' in decor || 'cell' in decor || 'path' in decor))
  return new Set([
    ...(positioned ? ['x', 'y'] : []),
    ...('width' in offset ? ['width'] : []),
    ...('height' in offset ? ['height'] : []),
    ...('rotate' in offset || 'turns' in offset ? ['rotate'] : []),
    ...('scale' in offset ? ['scaleX', 'scaleY'] : []),
    ...('rotationOrigin' in offset ? ['transform-origin'] : []),
  ])
}

/**
 * Whether a decor carries decoration of its own: a style, or any other property than its pose, its
 * path and its turns (classes, custom CSS, zone, cell, a future open property). Shared by the Builder
 * and the timeline's decoration lane.
 */
export function carriesDecoration(decor: Decor | undefined): boolean {
  if (decor === undefined) return false
  if (decor.style !== undefined && Object.keys(decor.style).length > 0) return true
  return Object.keys(decor).some((property) => !['id', 'offset', 'path', 'loop', 'animation', 'style', 'orientToPath'].includes(property))
}

/** Whole turns a keyframe adds to the rotation of the segment ending there (L-11); 0 without. */
export function segmentTurns(scene: EditorScene, keyframe: Keyframe): number {
  return scene.decors[keyframe.decorId]?.offset?.turns ?? 0
}

/** Rotation offset a tangent item still carries at a keyframe beyond its initial angle; 0 without. */
export function segmentTangentJoin(scene: EditorScene, keyframe: Keyframe): number {
  return scene.decors[keyframe.decorId]?.offset?.tangentJoin ?? 0
}

/** The key a property's loop is stored under in `Decor.loop`: the scale axes share `scale`. */
export function loopKey(property: string): string {
  return property === 'scaleX' || property === 'scaleY' ? 'scale' : property
}

/**
 * The repetition a keyframe carries for one property of the segment ending there (`Decor.loop`,
 * `plan/2026-12-02-boucle-de-tween-plan.md`, L-6), if any; never cascaded.
 */
export function segmentLoop(scene: EditorScene, keyframe: Keyframe, property: string): SegmentLoop | undefined {
  return scene.decors[keyframe.decorId]?.loop?.[loopKey(property)]
}

/** The tween options of a looped property; each pass lasts the segment's duration ÷ passes. */
export type LoopTween = Readonly<{ duration: number; loop: number; alternate?: true }>

/**
 * The tween options of a loop over a segment of `durationMs`, or why it is not realized: the passes
 * are a whole count, and back and forth needs an odd number of passes so that the target keyframe's
 * value is the one shown at its time (L-7).
 */
export function loopTween(loop: SegmentLoop, durationMs: number): LoopTween | 'not-a-whole-count' | 'alternate-even-passes' {
  if (!Number.isInteger(loop.loop) || loop.loop < 1) return 'not-a-whole-count'
  const passes = loop.loop + 1
  if (loop.alternate === true && passes % 2 === 0) return 'alternate-even-passes'
  return { duration: durationMs / passes, loop: loop.loop, ...(loop.alternate === true ? { alternate: true as const } : {}) }
}

/** End of a rotation tween: the shortest arc to the target angle, plus the turns of the segment. */
export function rotationTweenTarget(from: number, to: number, turns: number): number {
  return from + normalizeAngleDegrees(to - from) + 360 * turns
}

/** Eased progress of a segment clock at one author time, clamped to [0, 1]. */
export function segmentProgress(clock: SegmentClock, timeMs: number): number {
  if (clock.durationMs <= 0) return 1
  const progress = Math.min(1, Math.max(0, (timeMs - clock.startAtMs) / clock.durationMs))
  return parseEase(clock.ease)(progress)
}

/** Transition window of a keyframe pair, as Capsule Automation triggers it. */
function resolveTransition(source: Keyframe, target: Keyframe): SegmentClock {
  const transition = target.transitionIn?.kind === 'interpolated'
    ? target.transitionIn
    : source.transitionOut?.kind === 'interpolated' ? source.transitionOut : undefined
  const durationMs = transition?.durationMs ?? Math.max(0, target.timeMs - source.timeMs)
  const startAtMs = durationMs <= 0 ? target.timeMs : TransitionTiming.interpolatedTransitionTriggerMs({
    sourceKfTimeMs: source.timeMs,
    destKfTimeMs: target.timeMs,
    durationMs,
    direction: transition?.direction ?? 'after',
  })
  return { durationMs, startAtMs, ease: transition?.easing ?? DEFAULT_EASING }
}

/** Path of the segment ending at `target`; `undefined` is a straight segment. */
function resolvePath(scene: EditorScene, item: Item, target: Keyframe): string | undefined {
  const path = scene.decors[target.decorId]?.path
    ?? (item.rotationMode === 'tangent' ? STRAIGHT_MOTION_PATH : undefined)
  return typeof path === 'string' && path.trim() !== '' ? path : undefined
}

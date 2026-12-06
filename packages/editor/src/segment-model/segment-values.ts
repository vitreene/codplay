import type { EditorScene, Item } from '../app/commands/types'
import type { DecorPatch, OffsetPatch } from '../decor-editor/types'
import { resolveKeyframePoseStyle } from '../builder-v2/decor-resolution'
import { normalizeAngleDegrees } from '../motion-editor/geometry'
import { definedPoseProperties, SegmentChain, segmentProgress, segmentTurns, type PropertySegment } from './segment-chain'
import { propertyDefinedInsideLoop } from './segment-loop'

/** What the item presents where a keyframe cuts its pose segment, captured by the caller. */
export type CutCapture = Readonly<{
  /**
   * Pose the item presents at the cut, on its path, in document units; the cut keeps its position.
   * Empty when the cut does not define the position (a placement drop, a palette commit).
   */
  pose: OffsetPatch
  /** The segment's path split where the item is; absent on a straight segment. */
  path?: PathCut
  /**
   * Tangent item: the rotation offset it presents at the cut beyond its initial angle (presented
   * rotation − path heading − initial angle), what remains there of the segment's join.
   */
  tangentJoin?: number
}>

/** The two arcs of a cut path, on either side of the item. */
export type PathCut = Readonly<{
  /** Target keyframe of the cut segment, which receives the arc after the item. */
  targetKeyframeId?: string
  before: string | undefined
  after: string | undefined
}>

/**
 * What the item presents around a keyframe being removed, captured by the caller: the path through
 * the three anchors of the trajectory, so that a cut then a merge gives the cut arc back.
 */
export type MergeCapture = Readonly<{
  path?: Readonly<{ targetKeyframeId: string; merged: string | undefined }>
}>

/** A segment value written on another keyframe of the chain than the one cut or removed. */
export type SegmentWrite = Readonly<{ keyframeId: string; patch: DecorPatch }>

/** A cut, before it is written: where, what the item presents there, and what the keyframe defines. */
export type CutContext = Readonly<{
  scene: EditorScene
  item: Item
  timeMs: number
  captured: CutCapture
  /** What the cutting keyframe defines, before the segment values add theirs. */
  defines: DecorPatch
}>

/** A merge, before it is written: the keyframe removed and what was captured around it. */
export type MergeContext = Readonly<{ scene: EditorScene; item: Item; keyframeId: string; captured: MergeCapture }>

/**
 * One value a segment carries on its target keyframe, and how it follows the segment's operations.
 * Adding a value is adding an entry, never a branch in a bridge.
 */
export type SegmentValueEntry = Readonly<{
  name: string
  /**
   * What the cutting keyframe and the other keyframes receive when a keyframe cuts the segment, or the
   * property whose value refuses the cut.
   */
  onCut: (context: CutContext) => Readonly<{ cutting?: DecorPatch; writes?: readonly SegmentWrite[]; refusedBy?: string }>
  /** What the keyframes of the merged segment receive when a keyframe is removed. */
  onMerge: (context: MergeContext) => readonly SegmentWrite[]
}>

/** The values of a segment (`scope: segment` of the Decor capabilities catalogue). */
export const SEGMENT_VALUES: readonly SegmentValueEntry[] = [
  {
    // Cut in two on the same curve: the cutting keyframe takes the arc before the item, the target
    // the arc after it. Merged, the target takes the arc through the three anchors.
    name: 'path',
    onCut: ({ captured: { path } }) => path === undefined ? {} : {
      cutting: path.before === undefined ? {} : { path: path.before },
      writes: path.targetKeyframeId === undefined ? [] : [{ keyframeId: path.targetKeyframeId, patch: { path: path.after } }],
    },
    onMerge: ({ captured: { path } }) => path === undefined ? [] : [{ keyframeId: path.targetKeyframeId, patch: { path: path.merged } }],
  },
  {
    // A tangent segment runs its rotation offset from its join down to the initial angle. Cut, the
    // first piece ends at what remains of the join there, the second starts from it: the item keeps
    // its angle. Merged, the removed keyframe takes its remainder with it.
    name: 'tangentJoin',
    onCut: ({ captured: { tangentJoin } }) => tangentJoin === undefined || Math.abs(tangentJoin) < 1e-6
      ? {}
      : { cutting: { offset: { tangentJoin } } },
    onMerge: () => [],
  },
  {
    // Not cut in v1 (L-9): a keyframe that defines a looped property inside its segment is refused,
    // the amplitude of the loop cannot come from the two pieces. A keyframe that does not define it
    // lets the loop run. Merged, the target keeps its own loop; the removed keyframe takes its own.
    name: 'loop',
    onCut: ({ scene, item, timeMs, defines }) => {
      const refusedBy = propertyDefinedInsideLoop(scene, item, timeMs, defines)
      return refusedBy === undefined ? {} : { refusedBy }
    },
    onMerge: () => [],
  },
  {
    // Carried by the keyframe that starts it, played up to the next pose keyframe: a pose keyframe cut
    // inside its interval ends it there; the keyframe removed takes its animation with it.
    name: 'animation',
    onCut: () => ({}),
    onMerge: () => [],
  },
  {
    // Carried by the keyframe: the cutting keyframe takes the default, the target keeps its own.
    name: 'transitionIn',
    onCut: () => ({}),
    onMerge: () => [],
  },
  {
    // A keyframe that defines the rotation inside a turning segment shares the travelled angle: each
    // piece keeps (angle travelled − shortest arc) ÷ 360. Merged, the travelled angles add up (L-11).
    name: 'turns',
    onCut: ({ scene, item, timeMs, defines }) => {
      const angle = defines.offset?.rotate
      const segment = angle === undefined || item.rotationMode === 'tangent' ? undefined : rotationSegments(scene, item)
        .find(({ source, target }) => source.timeMs < timeMs && timeMs < target.timeMs)
      if (angle === undefined || segment === undefined) return {}
      const [from, to] = rotationEndpoints(scene, item, segment)
      const total = travelled(from, to, segmentTurns(scene, segment.target))
      const before = total * segmentProgress(segment.transition, timeMs)
      const turnsBefore = wholeTurns(before, from, angle)
      const turnsAfter = wholeTurns(total - before, angle, to)
      return {
        ...(turnsBefore === 0 ? {} : { cutting: { offset: { turns: turnsBefore } } }),
        writes: turnsAfter === segmentTurns(scene, segment.target) ? [] : [{ keyframeId: segment.target.id, patch: { offset: { turns: turnsAfter } } }],
      }
    },
    onMerge: ({ scene, item, keyframeId }) => {
      if (item.rotationMode === 'tangent') return []
      const segments = rotationSegments(scene, item)
      const incoming = segments.find(({ target }) => target.id === keyframeId)
      const outgoing = segments.find(({ source }) => source.id === keyframeId)
      if (incoming === undefined || outgoing === undefined) return []
      const [from, removed] = rotationEndpoints(scene, item, incoming)
      const [, to] = rotationEndpoints(scene, item, outgoing)
      const total = travelled(from, removed, segmentTurns(scene, incoming.target)) + travelled(removed, to, segmentTurns(scene, outgoing.target))
      const turns = wholeTurns(total, from, to)
      return turns === segmentTurns(scene, outgoing.target) ? [] : [{ keyframeId: outgoing.target.id, patch: { offset: { turns } } }]
    },
  },
]

/** The rotation segments of an item: between the keyframes that define its rotation. */
function rotationSegments(scene: EditorScene, item: Item): PropertySegment[] {
  return SegmentChain.poses(scene, item)
    .propertySegments((keyframe) => definedPoseProperties(scene.decors[keyframe.decorId]))
    .filter(({ properties }) => properties.includes('rotate'))
}

/** The authored angles at both ends of a rotation segment. */
function rotationEndpoints(scene: EditorScene, item: Item, segment: PropertySegment): readonly [number, number] {
  const angle = (keyframe: PropertySegment['source']) => {
    const rotate = resolveKeyframePoseStyle(scene, item, keyframe).rotate
    return typeof rotate === 'number' ? rotate : 0
  }
  return [angle(segment.source), angle(segment.target)]
}

/** The angle a rotation travels from one angle to another with whole turns added to its shortest arc. */
function travelled(from: number, to: number, turns: number): number {
  return normalizeAngleDegrees(to - from) + 360 * turns
}

/** The whole turns that make the shortest arc from one angle to another travel a given angle. */
function wholeTurns(angle: number, from: number, to: number): number {
  return Math.round((angle - normalizeAngleDegrees(to - from)) / 360)
}

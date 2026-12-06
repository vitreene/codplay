import type { EditorScene, Item } from '../app/commands/types'
import { setDecor } from '../app/commands/base-commands'
import { setItemDecor } from '../app/commands/item-decor/item-decor-commands'
import type { DecorPatch } from '../decor-editor/types'
import { mergePatch } from '../decor-editor/merge'
import { patchToDecorArgs } from '../decor-editor/patch-to-decor-args'
import { createNamedKeyframe, referencedDecorIds, setKeyframeChannel } from '../sequence-editor/commands'
import { SEGMENT_VALUES, type CutCapture, type MergeCapture, type SegmentWrite } from './segment-values'

/**
 * The keyframe that cuts a pose segment: a new one, with the ids its caller reserved (stable during
 * a gesture), or an existing keyframe that becomes a waypoint.
 */
export type CuttingKeyframe =
  | Readonly<{ kind: 'new'; keyframeId: string; decorId: string; timeMs: number; bound?: 'intro' | 'outro' }>
  | Readonly<{ kind: 'promoted'; keyframeId: string; forkDecorId: string }>

/** Arguments of the `deleteKeyframe` command: one merge, one history state. */
export type SegmentMergeArgs = Readonly<{
  itemId: string
  keyframeId: string
  /** Captured by a caller that presents the trajectory; without it the path of the target stays. */
  captured?: MergeCapture
}>

/**
 * The result of a segment operation: the scene, or the refusal that leaves the document as it was
 * (`defined-inside-loop`: the cutting keyframe defines a looped property inside its segment).
 */
export type SegmentResult =
  | Readonly<{ ok: true; scene: EditorScene }>
  | Readonly<{ ok: false; reason: 'defined-inside-loop'; property: string }>

/** Arguments of the `insertKeyframe` command: one cut, one history state. */
export type SegmentCutArgs = Readonly<{
  itemId: string
  keyframe: CuttingKeyframe
  captured: CutCapture
  /** Edits waiting at the cut, or made by the gesture, sparse: they take precedence over the capture. */
  edits?: DecorPatch
}>

/**
 * The operations that change the segments of an item's chain
 * (`plan/2026-12-02-modele-de-segments-plan.md`). Each is a pure document command; what each segment
 * value does on a cut or a merge belongs to its entry in `SEGMENT_VALUES`.
 */
export class SegmentOperations {
  /**
   * A keyframe cuts the segments it lies in: it defines the captured position, when the caller captures
   * one (a placement drop or a palette commit captures none), and the edits waiting there or made by
   * the gesture; every other property keeps running through it. Each segment value splits between it
   * and the other keyframes of its segment.
   */
  static cut(scene: EditorScene, args: SegmentCutArgs): SegmentResult {
    const item = requireItem(scene, args.itemId)
    const { keyframe } = args
    const timeMs = keyframe.kind === 'new' ? keyframe.timeMs : item.keyframes.find(({ id }) => id === keyframe.keyframeId)!.timeMs
    const { translate } = args.captured.pose
    const defines = mergePatch(translate === undefined ? {} : { offset: { translate } }, args.edits ?? {})
    const cuts = SEGMENT_VALUES.map((entry) => entry.onCut({ scene, item, timeMs, captured: args.captured, defines }))
    const refusedBy = cuts.find((cut) => cut.refusedBy !== undefined)?.refusedBy
    if (refusedBy !== undefined) return { ok: false, reason: 'defined-inside-loop', property: refusedBy }
    const cuttingArgs = patchToDecorArgs(cuts.reduce((patch, cut) => withSegmentValues(patch, cut.cutting ?? {}), defines)) ?? {}
    const withKeyframe = keyframe.kind === 'new'
      ? setDecor(createNamedKeyframe(scene, {
        itemId: args.itemId,
        keyframeId: keyframe.keyframeId,
        timeMs: keyframe.timeMs,
        decorId: keyframe.decorId,
        channel: 'pose',
        ...(keyframe.bound === undefined ? {} : { autoBound: keyframe.bound }),
      }), { decorId: keyframe.decorId, patch: cuttingArgs })
      : setItemDecor(
        setKeyframeChannel(scene, { itemId: args.itemId, keyframeId: keyframe.keyframeId, channel: 'pose' }),
        { itemId: args.itemId, keyframeId: keyframe.keyframeId, patch: cuttingArgs, forkDecorId: keyframe.forkDecorId },
      )
    return { ok: true, scene: writeSegmentValues(withKeyframe, args.itemId, `cut-${keyframe.keyframeId}`, cuts.flatMap((cut) => cut.writes ?? [])) }
  }

  /**
   * Removing a keyframe merges the segments around it: each segment value gives the keyframes of the
   * merged segment what its `onMerge` decides, and the decor that only the removed keyframe used goes
   * with it.
   */
  static merge(scene: EditorScene, args: SegmentMergeArgs): SegmentResult {
    const item = requireItem(scene, args.itemId)
    const writes = SEGMENT_VALUES.flatMap((entry) => entry.onMerge({ scene, item, keyframeId: args.keyframeId, captured: args.captured ?? {} }))
    const removed = item.keyframes.find((keyframe) => keyframe.id === args.keyframeId)
    const merged = {
      ...scene,
      items: scene.items.map((candidate) => candidate.id !== item.id ? candidate : {
        ...candidate,
        keyframes: candidate.keyframes.filter((keyframe) => keyframe.id !== args.keyframeId),
      }),
    }
    const pruned = removed === undefined || referencedDecorIds(merged).has(removed.decorId)
      ? merged
      : { ...merged, decors: Object.fromEntries(Object.entries(merged.decors).filter(([id]) => id !== removed.decorId)) }
    return { ok: true, scene: writeSegmentValues(pruned, args.itemId, `merge-${args.keyframeId}`, writes) }
  }
}

/** Returns one item, or fails the command. */
function requireItem(scene: EditorScene, itemId: string): Item {
  const item = scene.items.find((candidate) => candidate.id === itemId)
  if (item === undefined) throw new Error(`no item '${itemId}' in scene`)
  return item
}

/** Adds segment values to a decor patch; `mergePatch` leaves the segment-local path out, so it is carried over. */
function withSegmentValues(patch: DecorPatch, addition: DecorPatch): DecorPatch {
  return {
    ...mergePatch(patch, addition),
    ...('path' in patch ? { path: patch.path } : {}),
    ...('path' in addition ? { path: addition.path } : {}),
  }
}

/**
 * Writes the segment values of an operation on the other keyframes, one write per keyframe. A shared
 * decor is copied first; the copy's id derives from the operation, so the command stays pure.
 */
function writeSegmentValues(scene: EditorScene, itemId: string, operation: string, writes: readonly SegmentWrite[]): EditorScene {
  const byKeyframe = writes.reduce((patches, { keyframeId, patch }) =>
    patches.set(keyframeId, withSegmentValues(patches.get(keyframeId) ?? {}, patch)), new Map<string, DecorPatch>())
  return [...byKeyframe].reduce((current, [keyframeId, patch]) => {
    const decorArgs = patchToDecorArgs(patch)
    return decorArgs === null
      ? current
      : setItemDecor(current, { itemId, keyframeId, patch: decorArgs, forkDecorId: `decor-${operation}-${keyframeId}` })
  }, scene)
}

import type { Decor, EditorScene, Item } from '../app/commands/types'
import type { DecorPatch } from '../decor-editor/types'
import { definedDecorationProperties } from '../builder-v2/decor-resolution'
import { definedPoseProperties, loopKey, SegmentChain, segmentLoop, type PropertySegment } from './segment-chain'

/**
 * What the repetition of a segment's property (`Decor.loop`, `plan/2026-12-02-boucle-de-tween-plan.md`)
 * asks of the keyframes: the cut it refuses.
 */

/** Every property segment of an item: its pose properties, then its decoration properties. */
function segmentsOf(scene: EditorScene, item: Item): PropertySegment[] {
  return [
    ...SegmentChain.poses(scene, item).propertySegments((keyframe) => definedPoseProperties(scene.decors[keyframe.decorId])),
    ...SegmentChain.decorations(scene, item).propertySegments((keyframe) => definedDecorationProperties(scene.decors[keyframe.decorId])),
  ]
}

/**
 * The looped property a cutting keyframe would define inside its segment (L-9, refused in v1): the
 * amplitude of a loop cannot come from the values of the two pieces. Undefined when none.
 */
export function propertyDefinedInsideLoop(scene: EditorScene, item: Item, timeMs: number, defines: DecorPatch): string | undefined {
  const decor = { ...defines, id: '' } as Decor
  const defined = new Set([...definedPoseProperties(decor), ...definedDecorationProperties(decor)])
  return segmentsOf(scene, item)
    .flatMap(({ source, target, properties }) => source.timeMs < timeMs && timeMs < target.timeMs
      ? properties.filter((property) => defined.has(property) && segmentLoop(scene, target, property) !== undefined)
      : [])
    .map(loopKey)[0]
}

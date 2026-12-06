import type { EditorScene, Item } from '../app/commands/types'
import { ITEM_ANIMATIONS } from '../app/config/item-animations'
import { SegmentChain } from '../segment-model/segment-chain'
import type { BuilderDiagnostic } from './types'

/** The transform channels an animation adds to the item's pose (a CodPlay layer). */
const LAYER_CHANNELS: ReadonlySet<string> = new Set(['x', 'y', 'rotate', 'scale', 'scaleX', 'scaleY'])

/** One action of a pre-designed animation: a layer over the pose, or a tween of other properties. */
export type AnimationAction = Readonly<{
  name: string
  style: Record<string, unknown>
  composition?: 'add'
  startAt: number
}>

/**
 * The actions of the pre-designed animations an item's keyframes carry
 * (`plan/2026-12-05-animations-preconcues-plan.md`): from the keyframe to the next pose keyframe (or
 * the end of the scene), its repetitions, each cycle as long as the author asks or stretched over the
 * interval. A cycle there and back is two passes of the tween, so the item returns to its value. The
 * transforms form a layer added to the pose, which leaves the state and the trajectory untouched;
 * the other properties tween from their current value.
 */
export function buildAnimationActions(
  scene: EditorScene,
  item: Item,
  preRollMs: number,
  diagnostics: BuilderDiagnostic[],
): AnimationAction[] {
  const poseTimes = SegmentChain.poseKeyframes(item).map(({ timeMs }) => timeMs)
  return item.keyframes.flatMap((keyframe) => {
    const animation = scene.decors[keyframe.decorId]?.animation
    if (animation === undefined) return []
    const report = (code: string, message: string) => diagnostics.push({
      level: 'warning', code, message, context: { itemId: item.id, keyframeId: keyframe.id, animation: animation.name },
    })
    const definition = ITEM_ANIMATIONS[animation.name]
    if (definition === undefined) {
      report('EDITOR_V2_ANIMATION_UNKNOWN', 'The animation is not in the catalogue.')
      return []
    }
    const endMs = poseTimes.find((timeMs) => timeMs > keyframe.timeMs) ?? scene.meta.durationMs
    const intervalMs = endMs - keyframe.timeMs
    const asked = Math.max(1, Math.round(animation.repetitions))
    // A cycle of a given length plays only as many times as the interval holds.
    const repetitions = animation.cycleMs === undefined ? asked : Math.min(asked, Math.floor(intervalMs / animation.cycleMs))
    if (intervalMs <= 0 || repetitions < 1) {
      report('EDITOR_V2_ANIMATION_NO_ROOM', 'The animation has no room before the next pose keyframe.')
      return []
    }
    if (repetitions < asked) report('EDITOR_V2_ANIMATION_TRUNCATED', 'The repetitions past the next pose keyframe are not played.')
    const cycleMs = animation.cycleMs ?? intervalMs / repetitions
    const passes = definition.alternate ? 2 : 1
    const tween = (to: number) => ({
      to,
      duration: cycleMs / passes,
      ease: definition.ease,
      ...(repetitions * passes > 1 ? { loop: repetitions * passes - 1 } : {}),
      ...(definition.alternate ? { alternate: true } : {}),
    })
    const entries = Object.entries(definition.style)
    const layer = Object.fromEntries(entries.filter(([property]) => LAYER_CHANNELS.has(property)).map(([property, { to }]) => [property, tween(to)]))
    const style = Object.fromEntries(entries.filter(([property]) => !LAYER_CHANNELS.has(property)).map(([property, { to }]) => [property, tween(to)]))
    const name = `${item.id}-anim-${keyframe.id}`
    const startAt = keyframe.timeMs + preRollMs
    return [
      ...(Object.keys(layer).length === 0 ? [] : [{ name, style: layer, composition: 'add' as const, startAt }]),
      ...(Object.keys(style).length === 0 ? [] : [{ name: `${name}-style`, style, startAt }]),
    ]
  })
}

import type { EditorScene, Item, Keyframe, Transition, TransitionKey } from '../../app/commands/types'
import { boundKeyframesOf } from '../../scene-bounds/scene-bounds'
import type { MotionGeometryPose } from '../geometry'
import type { MotionOverlayGhost } from '../overlay'

/** One control: where it sits (a trajectory end, in scene pixels) and the transition the item has there. */
export type TransitionControlState = Readonly<{ anchor: Readonly<{ x: number; y: number }>; value: TransitionKey | null }>

/** The entry and exit controls of the selected item; a role the item cannot carry is null. */
export type TransitionControlsState = Readonly<{ intro: TransitionControlState | null; outro: TransitionControlState | null }>

type TransitionControlsInput = Readonly<{
  scene: EditorScene
  item: Item
  /** Ghosts drawn for the pose keyframes of the item: none when its capsule places it. */
  ghosts: readonly MotionOverlayGhost[]
  selectionGeometry: MotionGeometryPose | null
}>

/** Reads a named transition; an easing between two keyframes is not an entry or an exit. */
function namedTransition(transition: Transition | undefined): TransitionKey | null {
  return transition?.kind === 'named' ? transition.name : null
}

/**
 * The controls of an item's entry and exit. The entry is the `transitionIn` of its intro keyframe
 * and the exit the `transitionOut` of its outro keyframe. Each sits at the end of the trajectory its
 * keyframe draws; without a trajectory, at the frame of the item. Null when nothing can be placed.
 */
export function resolveTransitionControlsState({ item, ghosts, selectionGeometry }: TransitionControlsInput): TransitionControlsState | null {
  if (selectionGeometry === null && ghosts.length === 0) return null
  const bound = boundKeyframesOf(item)
  const control = (keyframe: Keyframe | undefined, transition: Transition | undefined): TransitionControlState | null => {
    if (keyframe === undefined) return null
    const anchor = ghosts.find((ghost) => ghost.keyframeId === keyframe.id)?.geometry.pathAnchor ?? selectionGeometry?.pathAnchor
    return anchor === undefined ? null : { anchor, value: namedTransition(transition) }
  }
  return { intro: control(bound.intro, bound.intro?.transitionIn), outro: control(bound.outro, bound.outro?.transitionOut) }
}

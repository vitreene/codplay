import type { SnapshotFrom } from 'xstate'
import type { controllerMachine } from './controller-machine'

/**
 * The rule of the tools of the scene, read from the controller and nowhere else: which of them work in the state the
 * controller is in. A state says it with a tag (`toolsOff`, `sceneHidden`, `tracing`, set on the states in
 * `controller-machine.ts`); the tool in use (`authoringMode`) is the controller's own context. The bridges, the regions
 * and the selection read these functions: none of them recomputes the rule.
 */
type ControllerSnapshot = SnapshotFrom<typeof controllerMachine>

/**
 * The editing tools of the scene (selection frame, palette, capsule editor, zone overlay, block move, image framing)
 * are off: the controller plays the scene, or shows the graph of the stories in its place.
 */
export function sceneToolsOff(snapshot: ControllerSnapshot): boolean {
  return snapshot.hasTag('toolsOff')
}

/** An item is being traced on the scene: the frame is the drawing surface, the other tools wait. */
export function sceneTracing(snapshot: ControllerSnapshot): boolean {
  return snapshot.hasTag('tracing')
}

/** The trajectory overlay is hidden: the tools are off, an item is being traced, or the zone tool is in use. */
export function motionOverlaySuspended(snapshot: ControllerSnapshot): boolean {
  return sceneToolsOff(snapshot) || sceneTracing(snapshot) || snapshot.context.authoringMode === 'zone'
}

/** A press on the scene selects nothing: the graph is shown in its place, an item is being traced, or the zone tool is in use. */
export function pointerSelectionSuspended(snapshot: ControllerSnapshot): boolean {
  return snapshot.hasTag('sceneHidden') || sceneTracing(snapshot) || snapshot.context.authoringMode === 'zone'
}

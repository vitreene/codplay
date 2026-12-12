import type { Actor } from 'xstate'
import type { ItemMediaFile } from '../../decor-editor/types'
import type { controllerMachine } from '../controller/controller-machine'
import type { BridgeHandle } from './types'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import { DecorBridgeContext } from './decor-edit/bridge-context'
import { editedSceneOf } from '../controller/edited-scene'

export type DecorEditorBridgeHandle = BridgeHandle & Readonly<{
  /** Panel shown by the inspector region; the capsule settings reveal their zone grid. */
}>

/**
 * Wires the Decor palette (mounted in `container`), the capsule definition editor (mounted in
 * `options.capsuleDefinitionHost` when given) and the Selection Frame overlays to the controller.
 */
export function createDecorEditorBridge(
  container: HTMLElement,
  machine: Actor<typeof controllerMachine>,
  coordination: import('./editor-coordination-bridge').EditorCoordinationBridge,
  actions: EditorActionsFacade,
  options: Readonly<{
    capsuleDefinitionHost?: HTMLElement
    /** The imported media a media item shows, by its id: its name and size, for the panel. */
    mediaOf?: (mediaId: string) => ItemMediaFile | undefined
  }> = {},
): DecorEditorBridgeHandle {
  const ctx = new DecorBridgeContext({ container, machine, coordination, actions, options })
  const { controller, session, overlays, edit, paletteMount, selectionSync, palette, signals, gestures } = ctx
  const stops = [signals, palette, edit, gestures, overlays].flatMap((listener) => listener.subscribe())

  paletteMount.ensureMounted()
  const initial = machine.getSnapshot().context
  const initialScene = editedSceneOf(initial)
  if (initialScene) selectionSync.syncSelection(initialScene, initial.selection)

  return {
    destroy(): void {
      stops.forEach((stop) => stop())
      // One teardown path for everything mounted on the scene host, zone editor and tool state included.
      overlays.unmountSelectionFrame()
      paletteMount.mountHandle?.destroy()
      paletteMount.capsuleDefinitionEditor?.destroy()
      container.replaceChildren()
      // A gesture cut short by the teardown still ends the controller's `editing` phase. The
      // session itself belongs to the coordination.
      session.send({ type: 'GESTURE_END' })
      controller.destroy()
    },
  }
}

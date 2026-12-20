import type { Handle } from 'remix/component'
import type { Actor } from 'xstate'
import { createSequenceEditorBridge } from '../bridges/sequence-editor-bridge'
import type { BridgeHandle } from '../bridges/types'
import type { EditorCoordinationBridge } from '../bridges/editor-coordination-bridge'
import type { controllerMachine } from '../controller/controller-machine'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import type { MediaCatalogue } from '../media/media-catalogue'

type SequenceEditorRegionProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  coordination: EditorCoordinationBridge
  actions: EditorActionsFacade
  media: MediaCatalogue
}>

/** Mounts and releases the existing sequence-editor bridge in one stable host. */
export function SequenceEditorRegion(handle: Handle<SequenceEditorRegionProps>) {
  let bridge: BridgeHandle | null = null
  handle.queueTask(() => {
    if (bridge !== null) return
    const container = document.getElementById(handle.id)
    if (container instanceof HTMLElement) {
      bridge = createSequenceEditorBridge(container, handle.props.controller, handle.props.coordination, handle.props.actions, handle.props.media)
    }
  })
  handle.signal.addEventListener('abort', () => bridge?.destroy(), { once: true })

  return () => <div
    id={handle.id}
    className="app-region-content app-region-content--sequence-editor"
    data-rmx-preserve-dom
  />
}

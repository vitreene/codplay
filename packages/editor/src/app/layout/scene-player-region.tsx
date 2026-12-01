import type { Handle } from 'remix/component'
import type { Actor } from 'xstate'
import type { controllerMachine } from '../controller/controller-machine'
import { createScenePlayerBridge } from '../bridges/scene-player-bridge'
import type { BridgeHandle } from '../bridges/types'
import type { EditorCoordinationBridge } from '../bridges/editor-coordination-bridge'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import type { MediaCatalogue } from '../media/media-catalogue'
import { createSceneDrop } from '../media/scene-drop/scene-drop'

type ScenePlayerRegionProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  coordination: EditorCoordinationBridge
  actions: EditorActionsFacade
  media: MediaCatalogue
}>

/** Mounts and releases the V2 player bridge inside its Remix-preserved host. */
export function ScenePlayerRegion(handle: Handle<ScenePlayerRegionProps>) {
  let bridge: BridgeHandle | null = null
  let sceneDrop: BridgeHandle | null = null
  handle.queueTask(() => {
    if (bridge !== null) return
    const container = document.getElementById(handle.id)
    if (container instanceof HTMLElement) {
      bridge = createScenePlayerBridge(container, handle.props.controller, handle.props.coordination, {
        onMissingResources: (urls) => handle.props.media.setMissing(urls),
      })
      sceneDrop = createSceneDrop({
        host: container,
        controller: handle.props.controller,
        actions: handle.props.actions,
        catalogue: handle.props.media,
        getAuthorTimeMs: () => handle.props.coordination.getAuthorTimeMs(),
      })
    }
  })
  handle.signal.addEventListener('abort', () => {
    sceneDrop?.destroy()
    bridge?.destroy()
  }, { once: true })

  return () => <div
    id={handle.id}
    className="app-region-content app-region-content--scene-player"
    data-rmx-preserve-dom
  />
}

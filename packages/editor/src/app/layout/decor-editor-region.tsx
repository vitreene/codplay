import { on, type Handle } from 'remix/component'
import type { Actor } from 'xstate'
import { createDecorEditorBridge, type DecorEditorBridgeHandle } from '../bridges/decor-editor-bridge'
import type { EditorCoordinationBridge } from '../bridges/editor-coordination-bridge'
import type { controllerMachine } from '../controller/controller-machine'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import type { MediaCatalogue } from '../media/media-catalogue'
import { AuthoringTools } from './decor-inspector/authoring-tools'
import { RootSettings } from './decor-inspector/root-settings'
import { InspectorHeader } from './decor-inspector/inspector-header'
import { editedSceneOf } from '../controller/edited-scene'
import {
  authoringToolsState,
  defaultInspectorPanel,
  inspectorHeader,
  rootSettingsState,
  scenePanelTarget,
  type InspectorPanel,
} from './decor-inspector/decor-inspector-state'

type DecorEditorRegionProps = Readonly<{
  controller: Actor<typeof controllerMachine>
  coordination: EditorCoordinationBridge
  actions: EditorActionsFacade
  media: MediaCatalogue
}>

/** Host ids where the Decor bridge mounts the palette and the capsule definition editor. */
const DECOR_PALETTE_HOST_ID = 'editor-decor-palette-host'
const CAPSULE_DEFINITION_HOST_ID = 'editor-capsule-definition-host'

/**
 * Decor inspector region: the Zone/Block toolbar, the Decor / scene-panel tabs, the root settings,
 * and the hosts where the Decor bridge mounts the palette and the capsule definition editor.
 */
export function DecorEditorRegion(handle: Handle<DecorEditorRegionProps>) {
  const { controller, coordination, actions, media } = handle.props
  let bridge: DecorEditorBridgeHandle | null = null
  const initial = controller.getSnapshot().context
  let panelTarget = scenePanelTarget(editedSceneOf(initial), initial.selection)
  let panel: InspectorPanel = defaultInspectorPanel(panelTarget)

  /** Panel actually shown: the palette whenever the selection has no scene panel. */
  const shownPanel = (): InspectorPanel => panelTarget === null ? 'decor' : panel

  /** Shows one panel and tells the bridge, which adapts the zone overlay to the capsule settings. */
  const selectPanel = (next: InspectorPanel): void => {
    panel = next
    bridge?.setInspectorPanel(shownPanel())
    void handle.update()
  }

  /** Opens the default panel of a new scene-panel target; keeps the author's choice otherwise. */
  const followPanelTarget = (): void => {
    const current = controller.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    const target = scenePanelTarget(scene, selection)
    if (target === panelTarget) {
      void handle.update()
      return
    }
    panelTarget = target
    selectPanel(defaultInspectorPanel(target))
  }

  const controllerSubscription = controller.subscribe(followPanelTarget)
  // The offset tool depends on the author time, which a seek changes without a document change.
  const seekSubscription = controller.on('seekApplied', () => void handle.update())

  handle.queueTask(() => {
    if (bridge !== null) return
    const paletteHost = document.getElementById(DECOR_PALETTE_HOST_ID)
    const capsuleDefinitionHost = document.getElementById(CAPSULE_DEFINITION_HOST_ID)
    if (!(paletteHost instanceof HTMLElement) || !(capsuleDefinitionHost instanceof HTMLElement)) return
    bridge = createDecorEditorBridge(paletteHost, controller, coordination, actions, {
      capsuleDefinitionHost,
      mediaOf: (mediaId) => {
        const file = media.getState().media.find((candidate) => candidate.id === mediaId)
        return file === undefined ? undefined : { name: file.name, width: file.width, height: file.height }
      },
    })
    bridge.setInspectorPanel(shownPanel())
  })
  handle.signal.addEventListener('abort', () => {
    controllerSubscription.unsubscribe()
    seekSubscription.unsubscribe()
    bridge?.destroy()
  }, { once: true })

  return () => {
    const snapshot = controller.getSnapshot()
    const { context } = snapshot
    const scene = editedSceneOf(context)
    const locked = snapshot.matches('playing') || snapshot.matches('creating') || snapshot.matches('graph')
    const shown = shownPanel()
    const rootSelected = panelTarget === 'root'
    return <div id={handle.id} className="app-region-content app-region-content--decor-editor">
      <div id="editor-decor-tabs-host" className="editor-decor-tabs">
        <AuthoringTools state={authoringToolsState(context, locked, coordination.getAuthorTimeMs())} actions={actions} />
        <InspectorHeader header={inspectorHeader(scene, context.selection)} actions={actions} />
        <div id="editor-decor-tabs" className="editor-inspector-switch" hidden={panelTarget === null || rootSelected}>
          <div className="ui-choice" role="tablist" aria-label="Panneau">
            <button
              id="editor-decor-tab"
              type="button"
              role="tab"
              aria-selected={shown === 'decor'}
              className="ui-choice__option"
              hidden={rootSelected}
              mix={on('click', () => selectPanel('decor'))}
            >Décor</button>
            <button
              id="editor-scene-panel-tab"
              type="button"
              role="tab"
              aria-selected={shown === 'capsule'}
              className="ui-choice__option"
              mix={on('click', () => selectPanel('capsule'))}
            >{rootSelected ? 'Scène' : 'Capsule'}</button>
          </div>
        </div>
        <div id="editor-decor-content" hidden={shown !== 'decor'}>
          <div id={DECOR_PALETTE_HOST_ID} data-rmx-preserve-dom />
        </div>
        <div id="editor-capsule-content" hidden={shown !== 'capsule'}>
          {rootSelected && scene !== null && <RootSettings
            state={rootSettingsState(scene, context.zonesVisible, locked)}
            actions={actions}
          />}
          <div id="editor-capsule-definition-content" hidden={rootSelected || panelTarget === null}>
            <div id={CAPSULE_DEFINITION_HOST_ID} data-rmx-preserve-dom />
          </div>
        </div>
      </div>
    </div>
  }
}

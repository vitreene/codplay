import { createActor } from 'xstate'
import { EditorCoordinationBridge } from '../../src/app/bridges/editor-coordination-bridge'
import { createDecorEditorBridge } from '../../src/app/bridges/decor-editor-bridge'
import { createScenePlayerBridge } from '../../src/app/bridges/scene-player-bridge'
import { EditorPlayerCommandFacade } from '../../src/app/commands/editor-player-command-facade'
import { createSceneSelectionHandler } from '../../src/app/bridges/scene-selection'
import { creationDisabledReason } from '../../src/app/commands/item-creation/creation-availability'
import type { EditorScene } from '../../src/app/commands/types'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'

/** Lets the asynchronous V2 scene bridge finish binding and acknowledging one seek. */
export async function waitTurns(count = 24): Promise<void> {
  for (let index = 0; index < count; index += 1) await Promise.resolve()
}

/** What an author can do with one tool of the scene: it works (`active`) or it does not (`suspended`). */
export type ToolReading = Readonly<{
  selectionFrame: 'active' | 'suspended'
  motionOverlay: 'active' | 'suspended'
  zoneOverlay: 'active' | 'suspended'
  palette: 'active' | 'suspended'
  capsuleEditor: 'active' | 'suspended' | 'absent'
  creationCommands: 'active' | 'suspended'
  pointerSelection: 'active' | 'suspended'
}>

/** The real controller, façade and bridges on a scene, with one item selected, in jsdom. */
export type ToolWorld = Readonly<{
  actor: ReturnType<typeof createActor<typeof controllerMachine>>
  actions: EditorActionsFacade
  sceneRoot: HTMLElement
  /** Reads, in the DOM, which tools work now. */
  read: () => ToolReading
  destroy: () => void
}>

/**
 * Builds the world the suspension of the tools is observed in: the real machine, the real scene and decor bridges, one
 * item selected. A tool is read from what it does to the DOM: a hidden frame, an inert overlay, a disabled fieldset.
 */
export async function createToolWorld(scene: EditorScene, selectedItemId: string): Promise<ToolWorld> {
  const originalResizeObserver = globalThis.ResizeObserver
  const actor = createActor(controllerMachine)
  actor.start()
  const actions = new EditorActionsFacade(actor)
  actions.loadScene(scene)
  const coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
  const sceneRoot = document.createElement('div')
  sceneRoot.id = 'editor-scene-region'
  sceneRoot.style.width = '800px'
  Object.defineProperty(sceneRoot, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
  const panel = document.createElement('div')
  const capsuleDefinitionHost = document.createElement('div')
  document.body.append(sceneRoot, panel, capsuleDefinitionHost)
  const sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
  const decorBridge = createDecorEditorBridge(panel, actor, coordination, actions, { capsuleDefinitionHost })
  await waitTurns()
  actions.selectItem([selectedItemId])
  actor.send({ type: 'SEEK', timelineMs: 0 })
  await waitTurns()

  const onScenePointerDown = createSceneSelectionHandler(actor, actions, coordination)
  document.addEventListener('pointerdown', onScenePointerDown, true)

  /** Presses the item on the scene with nothing selected: does the scene answer with a selection? */
  const pointerSelects = (): 'active' | 'suspended' => {
    actions.clearSelection()
    const node = sceneRoot.querySelector<HTMLElement>(`[data-item-id$=":${selectedItemId}"]`)
    const press = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: 100, clientY: 100 })
    Object.defineProperties(press, { isPrimary: { value: true }, pointerId: { value: 1 }, buttons: { value: 1 } })
    node?.dispatchEvent(press)
    const answered = actor.getSnapshot().context.selection.itemIds.length > 0
    actions.selectItem([selectedItemId])
    return answered ? 'active' : 'suspended'
  }

  const read = (): ToolReading => {
    const frame = sceneRoot.querySelector<HTMLElement>('[data-selection-frame="v2"]')
    const overlay = sceneRoot.querySelector<HTMLElement>('[data-editor-overlay="motion"]')
    const zones = sceneRoot.querySelector<HTMLElement & { inert: boolean }>('[data-zone-editor]')
    const palette = panel.firstElementChild as HTMLElement | null
    const fieldset = capsuleDefinitionHost.querySelector<HTMLFieldSetElement>('fieldset')
    return {
      selectionFrame: frame === null || frame.style.display === 'none' ? 'suspended' : 'active',
      motionOverlay: overlay === null || overlay.style.display === 'none' ? 'suspended' : 'active',
      zoneOverlay: zones === null || zones.inert ? 'suspended' : 'active',
      palette: palette !== null && palette.style.visibility === 'hidden' ? 'suspended' : 'active',
      capsuleEditor: fieldset === null ? 'absent' : fieldset.disabled ? 'suspended' : 'active',
      creationCommands: creationDisabledReason(actor.getSnapshot()) === null ? 'active' : 'suspended',
      pointerSelection: pointerSelects(),
    }
  }

  return {
    actor,
    actions,
    sceneRoot,
    read,
    destroy: () => {
      document.removeEventListener('pointerdown', onScenePointerDown, true)
      decorBridge.destroy()
      actions.destroy()
      sceneBridge.destroy()
      coordination.destroy()
      actor.stop()
      if (originalResizeObserver !== undefined) globalThis.ResizeObserver = originalResizeObserver
      document.body.replaceChildren()
    },
  }
}

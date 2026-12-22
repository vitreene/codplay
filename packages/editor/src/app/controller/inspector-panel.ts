import type { EditorScene } from '../commands/types'
import type { ControllerContext } from './types'

/** Panel shown in the inspector: the Decor palette, or the capsule / scene settings. */
export type InspectorPanel = 'decor' | 'capsule'

/**
 * The panel of the inspector, a state of the controller. `target` is the object the scene panel edits (see
 * `scenePanelTarget`), `panel` the one the author chose for it: a new target brings back its default panel, the
 * author's choice holds while the target does not change.
 */
export type InspectorState = Readonly<{ target: string | null; panel: InspectorPanel }>

/**
 * Object edited by the scene panel: the selected capsule's id, `'root'` when nothing is selected,
 * or `null` when the selection has no capsule or scene settings.
 */
export function scenePanelTarget(scene: EditorScene | null, selection: ControllerContext['selection']): string | null {
  if (scene === null) return null
  if (selection.itemIds.length === 0) return 'root'
  if (selection.itemIds.length !== 1) return null
  const item = scene.items.find((candidate) => candidate.id === selection.itemIds[0])
  return item?.type === 'capsule' && item.capsule !== undefined ? item.id : null
}

/** Panel opened when the scene-panel target changes: its settings when it has some, the palette otherwise. */
export function defaultInspectorPanel(target: string | null): InspectorPanel {
  return target === null ? 'decor' : 'capsule'
}

/** The panel actually shown: the palette whenever the selection has no scene panel. */
export function shownInspectorPanel(inspector: InspectorState): InspectorPanel {
  return inspector.target === null ? 'decor' : inspector.panel
}

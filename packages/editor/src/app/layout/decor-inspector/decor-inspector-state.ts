import type { EditorScene, RootPlacementMode } from '../../commands/types'
import type { ControllerContext } from '../../controller/types'
import { canSetRootPlacementMode, rootPlacementModeForScene } from '../../commands/root-placement-commands'
import { resolveTarget } from '../../bridges/decor-edit/decor-target'
import { itemPlacedByCapsule } from '../../bridges/decor-edit/decor-patches'
import { editsItems } from '../../controller/authoring-mode'
import { itemDisplayLabel } from '../../commands/item-label'
import { childrenOf } from '../../../scene-bounds/scene-bounds'
import { CAPSULE_KIND_LABELS } from '../../../capsule-editor/capsule-kinds'
import { effectiveCapsuleGrid } from '../../../capsule-editor/capsule-grid'
import { ITEM_TYPE_PRESENTATION } from '../../../decor-editor/identity-view'
import type { IconName } from '../../../ui/icons'

/**
 * Display rules of the Decor inspector region: which panel shows, which tools are available and
 * pressed. Pure functions of the controller state; the components only render their result.
 */

/** Panel shown in the inspector: the Decor palette, or the capsule / scene settings. */
export type InspectorPanel = 'decor' | 'capsule'

/** Root placement choices, with their button label and the grid they apply. */
const ROOT_PLACEMENT_OPTIONS: ReadonlyArray<Readonly<{ value: RootPlacementMode; label: string; title: string }>> = [
  { value: 'transform', label: 'Libre', title: 'Grille 1 × 1' },
  { value: 'fine-grid', label: 'Grille', title: 'Grille 90 × 160' },
]

/** Title of a root placement choice refused because root zones still use the fine grid. */
const ROOT_PLACEMENT_REFUSED_TITLE = 'Retirer les zones racine avant de passer en grille 1 × 1'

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

/**
 * Zone/Block toolbar. `locked` is true during playback or item creation. The offset tool exists, out
 * of Zone mode, for an item its capsule places at the author time.
 */
export function authoringToolsState(context: ControllerContext, locked: boolean, authorTimeMs: number) {
  const { scene, selection } = context
  const target = scene === null ? null : resolveTarget(scene, selection, authorTimeMs)
  const item = target === null ? undefined : scene?.items.find((candidate) => candidate.id === target.itemId)
  const usesZone = scene !== null && item !== undefined
    && itemPlacedByCapsule(scene, item, authorTimeMs, target?.keyframeId)
  return {
    visible: scene !== null,
    disabled: locked,
    mode: context.authoringMode,
    offsetTool: editsItems(context.authoringMode) && usesZone ? { pressed: context.editGesture === 'offset' } : null,
    zonesHiddenInBlockMode: context.authoringMode === 'block' ? context.hideZonesInBlockMode : null,
  }
}

/**
 * What the head of the inspector says: the picto or glyph of what is edited (its type), and its name.
 * An item's name is edited there (`rename`); the scene and a selection are only told.
 */
export type InspectorHeader = Readonly<{
  icon?: IconName
  glyph?: string
  title: string
  subtitle?: string
  /** The item whose name the title edits: its label (empty when derived) and the name shown then. */
  rename?: Readonly<{ itemId: string; label: string; placeholder: string }>
}>

/**
 * The head of the inspector: one item by its glyph and its editable name (a capsule also by its
 * children and grid), a selection by its count, the scene itself when nothing is selected.
 */
export function inspectorHeader(scene: EditorScene | null, selection: ControllerContext['selection']): InspectorHeader | null {
  if (scene === null) return null
  const [first, ...others] = selection.itemIds
  if (first === undefined) return { icon: 'capsule', title: 'Scène', subtitle: scene.meta.title }
  if (others.length > 0) return { icon: 'block', title: 'Sélection', subtitle: `${selection.itemIds.length} éléments` }
  const item = scene.items.find((candidate) => candidate.id === first)
  if (item === undefined) return null
  const presentation = ITEM_TYPE_PRESENTATION[item.type]
  const glyph = presentation.glyph === undefined ? { icon: presentation.icon } : { glyph: presentation.glyph }
  const name = itemDisplayLabel(item, scene.contents)
  const rename = { itemId: item.id, label: item.label ?? '', placeholder: name }
  if (item.capsule === undefined) return { ...glyph, title: name, rename }
  const grid = effectiveCapsuleGrid(item.capsule.kind, item.capsule.grid)
  const count = childrenOf(scene.items, item.id).length
  return { ...glyph, title: name, rename, subtitle: `${count} élément${count > 1 ? 's' : ''} · ${CAPSULE_KIND_LABELS[item.capsule.kind]} ${grid.rows} × ${grid.cols}` }
}

/** Root placement buttons and the zone visibility toggle of the scene settings. */
export function rootSettingsState(scene: EditorScene, zonesVisible: boolean, locked: boolean) {
  const mode = rootPlacementModeForScene(scene)
  return {
    modes: ROOT_PLACEMENT_OPTIONS.map((option) => {
      const allowed = canSetRootPlacementMode(scene, option.value)
      return {
        ...option,
        title: allowed ? option.title : ROOT_PLACEMENT_REFUSED_TITLE,
        pressed: mode === option.value,
        disabled: locked || !allowed,
      }
    }),
    zones: {
      label: zonesVisible ? 'Masquer les zones' : 'Afficher les zones',
      pressed: zonesVisible,
      disabled: mode !== 'fine-grid' || locked,
    },
  }
}

import type { SnapshotFrom } from 'xstate'
import type { EditorScene } from '../commands/types'
import type { controllerMachine } from '../controller/controller-machine'
import { creationDisabledReason } from '../commands/item-creation/creation-availability'
import { creationPlace } from '../commands/item-creation/creation-place'
import { rootPlacementModeForScene } from '../commands/root-placement-commands'
import type { EditorScenePersistence } from '../persistence/editor-scene-persistence'
import type { DocumentHistoryState } from '../history/document-history'
import type { IconName } from '../../ui/icons'
import { matchesSearch } from '../../ui/text-search'

/**
 * Display rules of the top bar and of the left menu: which scenes are listed, which operations are
 * available. Pure functions of the controller and persistence state; the components only render
 * their result.
 */

type ControllerSnapshot = SnapshotFrom<typeof controllerMachine>

/** The scene catalogue as the author sees it: its list, its save status, and what may change. */
export function sceneMenuState(scene: EditorScene | null, snapshot: ControllerSnapshot, persistence: EditorScenePersistence) {
  const scenes = persistence.getScenes()
  const status = persistence.getStatus()
  const switching = snapshot.context.sceneSwitch !== null
  const deleting = scene !== null && persistence.isDeletingScene(scene.id)
  return {
    scenes,
    status,
    switching,
    listDisabled: scenes.length === 0 || switching || deleting,
    canDelete: scene !== null
      && !switching
      && scenes.some((savedScene) => savedScene.id === scene.id)
      && scenes.length > 1
      && !deleting
      && status.kind !== 'error',
  }
}

/** The scenes whose title contains the typed text, ignoring case and accents; all of them when nothing is typed. */
export function filterScenes<Scene extends Readonly<{ title: string }>>(scenes: readonly Scene[], query: string): readonly Scene[] {
  return scenes.filter((scene) => matchesSearch(scene.title, query))
}

/** What the creation tiles may do now, and the reason of each refusal. */
export function creationMenuState(scene: EditorScene | null, snapshot: ControllerSnapshot) {
  const placementMode = scene === null ? null : rootPlacementModeForScene(scene)
  const selectedZone = scene === null || snapshot.context.selectedZoneId === null
    ? undefined
    : scene.zones[snapshot.context.selectedZoneId]
  const selectedRootZone = selectedZone?.capsuleId === null ? selectedZone : undefined
  const disabledReason = creationDisabledReason(snapshot)
  // On the fine root grid, only a text created at the root needs a root zone.
  const createsInCapsule = scene !== null
    && (creationPlace(scene, snapshot.context.selection.itemIds)?.parentId ?? null) !== null
  const missesRootZone = placementMode === 'fine-grid' && selectedRootZone === undefined && !createsInCapsule
  return {
    placementMode,
    selectedRootZone,
    createsInCapsule,
    canCreate: disabledReason === null,
    createDisabledReason: disabledReason,
    canCreateText: disabledReason === null && !missesRootZone,
    createTextDisabledReason: disabledReason
      ?? (missesRootZone ? 'Sélectionner une zone racine pour créer un texte' : null),
  }
}

/** What a menu entry does; the top bar maps each to one existing circuit. */
export type MenuCommand = 'new-scene' | 'import-media' | 'delete-scene' | 'undo' | 'redo'

export type MenuEntry = Readonly<{
  command: MenuCommand
  label: string
  icon: IconName
  /** Keystroke shown at the right, only when the shortcut works. */
  keys?: string
  disabled: boolean
  danger?: boolean
}>

export type MenuSpec = Readonly<{ id: 'file' | 'edit'; label: string; groups: readonly (readonly MenuEntry[])[] }>

/**
 * The menus of the top bar, their groups (a separator between two) and the state of each entry.
 * Only the entries that have a function are listed.
 */
export function topBarMenus(
  catalogue: ReturnType<typeof sceneMenuState>,
  history: DocumentHistoryState,
  hasScene: boolean,
): readonly MenuSpec[] {
  return [
    {
      id: 'file',
      label: 'Fichier',
      groups: [
        [{ command: 'new-scene', label: 'Nouvelle scène', icon: 'plus', disabled: catalogue.switching }],
        [{ command: 'import-media', label: 'Importer des médias…', icon: 'upload', disabled: !hasScene }],
        [{ command: 'delete-scene', label: 'Supprimer la scène', icon: 'trash', disabled: !catalogue.canDelete, danger: true }],
      ],
    },
    {
      id: 'edit',
      label: 'Édition',
      groups: [[
        { command: 'undo', label: 'Annuler', icon: 'undo', keys: '⌘Z', disabled: !history.canUndo },
        { command: 'redo', label: 'Rétablir', icon: 'redo', keys: '⇧⌘Z', disabled: !history.canRedo },
      ]],
    },
  ]
}

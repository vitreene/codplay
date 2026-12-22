import type { ItemHold } from '../../builder-v2/types'
import type { InspectorPanel, InspectorState } from './inspector-panel'
/**
 * Contexte et événements du contrôleur central — `specs/editor-v2-integration-spec.md`.
 */

import type { CapsuleDef, Content, Decor, EditorScene, FreePose, ItemType, MasterRange, OffsetData, Orientation, RootPlacementMode, ZoneRect } from '../commands/types'
import type { SequenceEditorCommand } from '../../sequence-editor/commands'

// ─── Sélection ──────────────────────────────────────────────────────────────

/** Sélection indexée par id stable (jamais par référence DOM), survit à un rebuild/seek qui détruit le node. */
export interface Selection {
  itemIds: string[]
  keyframeId?: string
}

export type AuthoringMode = 'zone' | 'block'

export const EMPTY_SELECTION: Selection = { itemIds: [] }

/** Whether two selections designate the same items and the same keyframe. */
export function sameSelection(first: Selection, second: Selection): boolean {
  return first.keyframeId === second.keyframeId
    && first.itemIds.length === second.itemIds.length
    && first.itemIds.every((itemId, index) => itemId === second.itemIds[index])
}

// ─── Métadonnées de scène — cycle de vie multi-documents ──────────────

export interface EditorSceneMeta {
  id: string
  title: string
}

// ─── Changement de scène ────────────────────────────────────────────────────

/**
 * One catalogue change: the scene to load, or the scene to delete (the database then activates another).
 * The controller announces it (`sceneSwitchRequested`) and waits for the persistence to answer with
 * `SCENE_LOADED`, `SCENE_SWITCH_ABANDONED` and `SCENE_SWITCH_ACTIVATED`.
 */
export type SceneSwitch = Readonly<{ kind: 'select' | 'delete'; sceneId: string }>

/** Player command that stops a playback and hands its time back to the author. */
export type PlaybackHandoffCommand = 'pause' | 'rewind'

// ─── Contexte ───────────────────────────────────────────────────────────────

export interface ControllerContext {
  documents: Record<string, EditorSceneMeta>
  currentSceneId: string | null
  scene: EditorScene | null
  /**
   * The story the author edits (`scene-layout` for the layout), null for a document without stories,
   * edited whole. Every editing circuit reads the view of this story (`edited-scene.ts`); the player,
   * the history and the persistence read the whole document. UI state, never persisted.
   */
  editedStoryId: string | null

  selection: Selection
  /**
   * The document and the selection the last `sceneCommitted` or `sceneLoaded` presented: what the next
   * `sceneCommitted` is compared with to say what changed. Null before the first one.
   */
  observed: { scene: EditorScene; selection: Selection } | null
  /** Selected zone id for the active zone-editing surface; UI state only, never persisted. */
  selectedZoneId: string | null
  /** Active target for the selection tool; null retains the existing unscoped editor behavior. */
  authoringMode: AuthoringMode | null
  /** Whether the zone overlay is hidden while the selection tool edits blocks. */
  hideZonesInBlockMode: boolean
  /** The panel of the inspector (`inspector-panel.ts`); UI state only, never persisted. */
  inspector: InspectorState
  editGesture: 'zone' | 'offset' | null
  /** Whether the selected image is being framed (its icon is the handle); never persisted. */
  imageFraming: boolean
  zonesVisible: boolean
  /** Le type en cours de création pendant l'état `creating` — `null` en dehors de ce mode. */
  creatingType: ItemType | null
  /** Placement racine sélectionné pour le tracé courant — `null` en dehors de ce mode. */
  creatingPlacementMode: RootPlacementMode | null
  /** Refused document command that stopped the editor; null while the editor runs. */
  failure: CommandFailure | null
  /** Catalogue change in progress, from the author's request to the activation; null otherwise. */
  sceneSwitch: SceneSwitch | null
}

/** What the failure display tells the author about the command that stopped the editor. */
export type CommandFailure = Readonly<{ commandName: string; message: string }>

// ─── Commandes de la façade — vocabulaire fermé, jamais une mutation arbitraire ─────────

/**
 * Une entrée par commande de `commands/facade.ts` — union discriminée sur `name` pour que la
 * machine ne sache dispatcher QUE vers le vocabulaire de la façade, voie d'écriture unique,
 * jamais vers une fonction de mutation arbitraire fournie par l'appelant.
 *
 * Composée de deux bibliothèques de commandes pures (jamais deux voies d'écriture — la façade
 * centrale reste l'unique possesseur de `scene` qui les invoque, `specs/editor-v2-integration-spec.md) : les commandes de structure du document ci-dessous (`base-commands.ts`),
 * et `SequenceEditorCommand` (`sequence-editor/commands.ts`) — le vocabulaire spécifique à la
 * mécanique timeline (keyframes, marqueurs, visibilité de piste, durée de scène), possédé par le
 * module sequence-editor plutôt que d'engorger ce vocabulaire central déjà documenté comme fermé.
 */
export type Command =
  | { name: 'createItem'; args: { geometry: OffsetData; parentId?: string | null; zoneId?: string; itemId?: string; introTimeMs?: number; outroTimeMs?: number } }
  | { name: 'setRootPlacementMode'; args: { mode: RootPlacementMode } }
  | { name: 'createRootZone'; args: { zoneId: string; area: ZoneRect } }
  | { name: 'setZonesSurface'; args: { capsuleId: string | null; orientation: Orientation; zones: readonly { id: string; name: string; area: ZoneRect }[] } }
  | { name: 'assignType'; args: { itemId: string; type: ItemType } }
  | { name: 'setItemRotationMode'; args: { itemId: string; mode: 'manual' | 'tangent' } }
  | { name: 'setItemLabel'; args: { itemId: string; label: string } }
  | { name: 'assignContent'; args: { itemId: string; content: Omit<Content, 'id'> } }
  | { name: 'attachItem'; args: { itemId: string; parentId: string | null; order?: string; beforeItemId?: string; afterItemId?: string; freePoses?: FreePose[] } }
  | { name: 'setDecor'; args: { decorId: string; patch: Partial<Omit<Decor, 'id'>> } }
  | { name: 'setItemDecor'; args: { itemId: string; keyframeId: string | null; patch: Partial<Omit<Decor, 'id'>>; forkDecorId: string } }
  | { name: 'registerDecor'; args: { decorId: string } }
  | { name: 'createCapsule'; args: { geometry: OffsetData; capsuleDef: CapsuleDef; parentId?: string | null; zoneId?: string; itemId?: string; introTimeMs?: number; outroTimeMs?: number } }
  | { name: 'placeChildrenAutomatically'; args: { itemId: string } }
  | { name: 'setCapsuleDef'; args: { itemId: string; patch: Partial<CapsuleDef> } }
  | { name: 'deleteItem'; args: { itemId: string } }
  | { name: 'createStory'; args: { storyId: string; label: string; rootCapsule?: CapsuleDef } }
  | { name: 'attachStory'; args: { blockId: string; storyId: string } }
  | { name: 'detachStory'; args: { blockId: string } }
  | { name: 'duplicateStory'; args: { storyId: string; newStoryId: string; label: string } }
  | { name: 'moveItemsToStory'; args: { itemIds: string[]; storyId: string; deltaMs: number } }
  | { name: 'placeMaster'; args: Pick<MasterRange, 'id' | 'mediaId' | 'source' | 'durationMs'> }
  | { name: 'clearMaster'; args: { rangeId: string } }
  | { name: 'setSceneDuration'; args: { durationMs: number } }
  | SequenceEditorCommand

// ─── Événements ─────────────────────────────────────────────────────────────

export type ControllerEvent =
  | { type: 'CREATE_MODE_ENTER'; itemType: ItemType; placementMode: RootPlacementMode }
  | { type: 'CREATE_COMMIT' }
  | { type: 'CREATE_CANCEL' }
  | { type: 'SELECT_ITEM'; itemIds: string[]; keyframeId?: string }
  | { type: 'SELECT_ZONE'; zoneId: string | null }
  | { type: 'SET_AUTHORING_MODE'; mode: AuthoringMode }
  | { type: 'SET_HIDE_ZONES_IN_BLOCK_MODE'; hidden: boolean }
  | { type: 'CLEAR_SELECTION' }
  | { type: 'TOGGLE_ZONES_VISIBLE' }
  /** The pointer is down on the move control of a block, then released: the zones show as drop targets meanwhile. */
  | { type: 'BLOCK_MOVE_PRESSED' }
  | { type: 'BLOCK_MOVE_RELEASED' }
  /** Opens the graph of the stories in place of the scene (from `idle`), or goes back to the scene (from `graph`). */
  | { type: 'STORY_GRAPH_SET'; open: boolean }
  | { type: 'SET_EDIT_GESTURE'; gesture: 'zone' | 'offset' | null }
  | { type: 'SET_IMAGE_FRAMING'; active: boolean }
  /** The author shows another panel of the inspector. */
  | { type: 'INSPECTOR_PANEL_SET'; panel: InspectorPanel }
  /** Changes the edited story; the selection of the previous one is cleared. */
  | { type: 'EDITED_STORY_SET'; storyId: string }
  | { type: 'LOAD_SCENE'; sceneId: string }
  | { type: 'SCENE_LOADED'; scene: EditorScene }
  /** Restores a history endpoint through the document owner's existing commit path. */
  | { type: 'RESTORE_DOCUMENT'; scene: EditorScene; selection: Selection }
  /** Flushes application modules' current phases before Undo or Redo is applied. */
  | { type: 'HISTORY_BOUNDARY' }
  | { type: 'RUN_COMMAND'; command: Command }
  | { type: 'RUN_TRANSACTION'; commands: Command[] }
  /** Relais pur, `playheadMs` reste possédé par `sequence-editor` (seul écrivain, jamais stocké ici). */
  | { type: 'SEEK'; timelineMs: number }
  /**
   * Fin explicite d'un scrub auteur (`pointerup`). Le seek continu reste un simple relais ; cette
   * frontière permet au contrôleur de dériver la sélection du keyframe sans la faire varier pendant
   * le geste.
   */
  | { type: 'SEEK_RELEASED'; timelineMs: number }
  /**
   * Envoyé par `scenePlayer` une fois que `telco.seek()` (asynchrone) a réellement fini d'appliquer
   * la position au DOM — jamais au moment de la demande (`SEEK`/`'seek'`, synchrone, émis AVANT que
   * le seek asynchrone n'ait eu lieu). `decor-editor-bridge.ts` en a besoin pour re-résoudre la
   * palette après coup : lue au moment de `'seek'`, elle capturait systématiquement l'état
   * D'AVANT le seek (bug constaté en direct — la couleur d'un décor temporaire restait figée sur
   * le keyframe précédent alors que la position progressait normalement). Le CS lit sa pose depuis
   * la `PresentationFrame` runtime à ce même rendez-vous ; il ne relit pas le path côté éditeur et
   * ne déclenche pas un second appel `telco.seek()`.
   */
  | { type: 'SEEK_APPLIED' }
  /**
   * Envoyé par tout point d'entrée `telco` (`onPlayClick` aujourd'hui — même besoin pour un futur
   * stop/rewind/setRate direct, `2026-07-17` remarque utilisateur : « patron commun, pas besoin de
   * dupliquer le flush ») juste AVANT l'appel `telco.*`, jamais après. Une édition dedit tout juste
   * faite peut encore être dans `pendingCommands` (commit de fin de phase) : sans ce signal, le
   * document et l'instance conservés pour cette action ne verraient pas la mutation, contrairement
   * à un `SEEK` qui flush déjà via l'event `'seek'` (changement de sélection/lecture de tête). Si la
   * scène change réellement, `sceneCommitted` déclenche ensuite le rebuild unique nécessaire ; un
   * simple Play n'en déclenche aucun.
   */
  | { type: 'TELCO_ACTION_REQUEST' }
  /**
   * Intention de pause — geste explicite (clic Play/Pause) ou pause automatique en fin de scène.
   * En lecture, le contrôleur passe en `playing.pausing` et demande l'arrêt du player
   * (`playbackHandoffRequested`) ; il ne quitte `playing` qu'à `PLAYBACK_HANDED_OFF`. Entrée ET
   * sortie au niveau du GESTE éditeur, jamais du statut brut du transport. `SEEK` (déjà un event
   * racine) est l'autre sortie — Stop (`onStopClick` → seek 0) et scrub pendant la lecture.
   */
  | { type: 'TELCO_PAUSE_REQUEST' }
  /** Intention de retour au début ; même passage de main que la pause. */
  | { type: 'TELCO_REWIND_REQUEST' }
  /**
   * Le player est arrêté et l'auteur a adopté son temps. `timelineMs` est absent quand aucune
   * instance n'était liée : il n'y avait alors rien à arrêter.
   */
  | { type: 'PLAYBACK_HANDED_OFF'; timelineMs?: number }
  /** Changement de scène demandé par la façade : met la lecture en pause, puis remplace le document. */
  | { type: 'SCENE_SWITCH_REQUEST'; sceneSwitch: SceneSwitch }
  /** The persistence could not save or load: the current scene stays. */
  | { type: 'SCENE_SWITCH_ABANDONED' }
  /** The persistence stored the loaded document as the active one. */
  | { type: 'SCENE_SWITCH_ACTIVATED' }
  /**
   * Abandon de phase (Échap) — envoyé par le pont `decorEditor` quand une édition en attente
   * (`pendingCommands`) est jetée sans commit (voir la spécification d'intégration Editor V2).
   * Ne mute jamais `context.scene` (rien n'a été committé) — sert uniquement à
   * déclencher `sceneReverted`, qui force le pont `scenePlayer` à rejouer le document inchangé et
   * ainsi effacer toute preview live désormais périmée.
   */
  | { type: 'PHASE_ABORT' }
  /** Raised by the controller itself when a document command is refused. */
  | { type: 'COMMAND_FAILED'; failure: CommandFailure }
  /**
   * An author editing gesture begins (Selection Frame, block move): the scene leaves reading until
   * `AUTHOR_GESTURE_END`. Seek, Play, scene change, creation and Undo/Redo have no transition there.
   */
  | { type: 'AUTHOR_GESTURE_START'; hold: ItemHold | null }
  /** The editing gesture is over (released, cancelled or abandoned). */
  | { type: 'AUTHOR_GESTURE_END' }
  /**
   * The pending edit of the author, written into a copy of the document: the player presents it before the write, as
   * the snapshot presents a style (which cannot carry a content). The document and the history do not change; the
   * commit or the abandon of the edit presents the real one again.
   */
  | { type: 'SCENE_SIMULATED'; scene: EditorScene }

// ─── Événements émis — les ponts utilisent machine.on aux frontières utiles, pas subscribe sur chaque snapshot. ───

export type ControllerEmitted =
  /** The scene change reached its turn (playback stopped): the persistence saves, then answers. */
  | { type: 'sceneSwitchRequested'; sceneSwitch: SceneSwitch }
  | {
      type: 'sceneCommitted'
      scene: EditorScene
      selection: Selection
      /** The document is not the one the previous `sceneCommitted` or `sceneLoaded` presented. */
      sceneChanged: boolean
      /** The selection is not the one the previous `sceneCommitted` or `sceneLoaded` presented. */
      selectionChanged: boolean
    }
  | { type: 'sceneLoaded'; scene: EditorScene }
  | {
      type: 'documentCommitted'
      beforeScene: EditorScene
      afterScene: EditorScene
      beforeSelection: Selection
      afterSelection: Selection
    }
  | { type: 'historyBoundary' }
  | { type: 'seek'; timelineMs: number }
  /** Réponse à `SEEK_APPLIED` — `decor-editor-bridge.ts` s'y abonne pour re-résoudre la palette une fois le seek réellement appliqué au DOM (jamais au moment de la demande, cf. `SEEK_APPLIED`). */
  | { type: 'seekApplied' }
  /** Émis en réponse à `TELCO_ACTION_REQUEST` — `decor-editor-bridge.ts` s'y abonne comme sur `'seek'` (même `flushNow`). */
  | { type: 'flushPending' }
  /** Réponse à `PHASE_ABORT` — `scene` est le document INCHANGÉ (rien n'a été committé). */
  | { type: 'sceneReverted'; scene: EditorScene }
  /**
   * Émis à l'entrée ET à la sortie de l'état `playing` (`specs/editor-v2-integration-spec.md`) — `decorEditor` suspend/réactive sa preview live ; `scenePlayer` ne
   * remplace l'instance que lorsqu'un `sceneCommitted` l'exige et la conserve pour un simple
   * Play/Seek.
   */
  | { type: 'playbackActiveChanged'; active: boolean }
  /** Emitted when the editing tools of the scene go off or come back: entry and exit of `playing` and of `graph` (`scene-tools.ts`). */
  | { type: 'toolsOffChanged'; off: boolean }
  /** La coordination arrête le player et répond par `PLAYBACK_HANDED_OFF`. */
  | { type: 'playbackHandoffRequested'; command: PlaybackHandoffCommand }
  /**
   * Entry and exit of the `editing` state. `hold` names the item a `move` places at the presented
   * time: the player bridge neutralizes its reading (it shows it still, at that pose) while active.
   */
  | { type: 'authorGestureChanged'; active: boolean; hold: ItemHold | null }
  /** A document that the author's pending edit would write, to present before the write (a text typed in the palette). */
  | { type: 'sceneSimulated'; scene: EditorScene }
  | { type: 'creationModeChanged'; mode: { itemType: ItemType; placementMode: RootPlacementMode } | null }

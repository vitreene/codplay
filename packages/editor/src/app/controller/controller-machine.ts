/**
 * Le contrôleur central — `specs/editor-v2-integration-spec.md`. Possède le document
 * (`EditorScene`), la sélection, et l'état d'édition partagé de l'app. Toute mutation du document
 * passe par `runCommand`/`transaction` (voie d'écriture unique) ; rien d'autre n'écrit
 * `context.scene`.
 *
 * Les états macro (`idle`/`creating`/`editing`/`playing`/`switchingScene`) portent le cycle de
 * geste, de lecture et de changement de scène. La cible d'édition Zone/Bloc reste une valeur de contexte
 * possédée par cet acteur ; elle conditionne les transitions de sélection sans remplacer le cycle
 * de vie.
 */

import { syncLinkedBoundTimes } from '../../scene-bounds/scene-bounds'
import { defaultEditedStoryId, editedScene, hasStory, mergeEditedScene } from '../../story-model/edited-story'
import { isDocumentCommand } from '../../story-model/story-commands'
import { defaultInspectorPanel, scenePanelTarget } from './inspector-panel'
import { validateStories } from '../../story-model/story-validation'
import { keepStoriesInResizedFrames } from '../../story-model/story-frame'
import { followTimeReferences } from '../../story-model/time-references'
import { assign, emit, enqueueActions, setup } from 'xstate'
import { CommandError, runCommand, transaction } from '../commands/facade'
import { EMPTY_SELECTION, sameSelection } from './types'
import { editedSceneOf } from './edited-scene'
import { editsItems } from './authoring-mode'
import type { EditorScene } from '../commands/types'
import type { Command, CommandFailure, ControllerContext, ControllerEmitted, ControllerEvent, Selection } from './types'

/**
 * Runs one document mutation at the controller boundary. A refused command becomes the failure
 * shown to the author (and reported to the developer console) instead of an unexplained halt.
 */
function attemptMutation(mutate: () => EditorScene): Readonly<{ scene: EditorScene }> | Readonly<{ failure: CommandFailure }> {
  try {
    return { scene: mutate() }
  } catch (error) {
    console.error('[controller] document command refused', error)
    return {
      failure: error instanceof CommandError
        ? { commandName: error.commandName, message: error.message }
        : { commandName: 'inconnue', message: error instanceof Error ? error.message : String(error) },
    }
  }
}

/**
 * Applies one document mutation to the story the author edits: the mutation reads and writes the view of
 * that story, a document with a single root, and its result is folded back into the whole document.
 * A document without stories is mutated whole. The keyframes that apply the end of a story instance then follow it
 * over the whole document (`followTimeReferences`).
 */
function mutateEditedStory(scene: EditorScene, storyId: string | null, mutate: (edited: EditorScene) => EditorScene): EditorScene {
  const edited = editedScene(scene, storyId)
  const result = mutate(edited)
  if (edited === scene || storyId === null) return followTimeReferences(result)
  // A story stays where it is when its frame is resized: its offset takes up what the center of the frame loses.
  return followTimeReferences(keepStoriesInResizedFrames(scene, mergeEditedScene(scene, storyId, edited, result)))
}

/**
 * The ids the author may select: with stories, only the items of the edited story (the others are
 * edited in their own story); without, every id, as the selection is UI state that needs no document.
 */
function editableItemIds(context: ControllerContext, itemIds: readonly string[]): string[] {
  const edited = context.editedStoryId === null ? null : editedSceneOf(context)
  if (edited === null) return [...itemIds]
  const editable = new Set(edited.items.map((item) => item.id))
  return itemIds.filter((id) => editable.has(id))
}

/** The story a command works on: the edited one, or none (the whole document) for a command that acts on the list of stories. */
function storyOfCommand(context: ControllerContext, command: Command): string | null {
  return isDocumentCommand(command.name) ? null : context.editedStoryId
}

/**
 * Applies a transaction one run of commands after the other: the commands that act on the whole document in a run of
 * their own, the others on the view of the edited story. A sequence such as « create a story, a block that holds it,
 * move items into it » is thus one commit, one step of history.
 */
function mutateTransaction(scene: EditorScene, editedStoryId: string | null, commands: readonly Command[]): EditorScene {
  const runs = commands.reduce<Array<{ document: boolean; commands: Command[] }>>((found, command) => {
    const document = isDocumentCommand(command.name)
    const last = found.at(-1)
    if (last?.document === document) last.commands.push(command)
    else found.push({ document, commands: [command] })
    return found
  }, [])
  return runs.reduce((current, run) => mutateEditedStory(current, run.document ? null : editedStoryId, (edited) => transaction(edited, run.commands)), scene)
}

/**
 * Refuses a result that breaks a rule of stories, as the author sees a command refused. A command runs on the
 * view of one story, which cannot see the others: only the whole document tells that a story is missing, that a
 * block holds the layout, or that a story would hold itself.
 */
function withStoryRules(scene: EditorScene, commandName: string): EditorScene {
  const issue = validateStories(scene)[0]
  if (issue !== undefined) throw new CommandError(commandName, new Error(issue))
  return scene
}

/** The edited story to keep after a document change: the same while it exists, else the default one. */
function keptEditedStoryId(scene: EditorScene, current: string | null): string | null {
  return current !== null && scene.stories !== undefined && hasStory(scene, current) ? current : defaultEditedStoryId(scene)
}

/** Maximum author-time distance for deriving a keyframe selection at a phase boundary. */
export const KEYFRAME_SELECTION_TOLERANCE_MS = 50

/**
 * Resolves the selected item's nearest real keyframe for a released seek or pause. A keyframe is
 * selected only for a single selected item and only inside the explicit tolerance; otherwise the
 * item remains selected without a sticky keyframe id.
 */
export function resolveSelectionAtTimeline(
  scene: ControllerContext['scene'],
  selection: Selection,
  timelineMs: number,
): Selection {
  if (!scene || selection.itemIds.length === 0 || !Number.isFinite(timelineMs)) return selection
  if (selection.itemIds.length !== 1) return { itemIds: selection.itemIds }

  const item = scene.items.find((candidate) => candidate.id === selection.itemIds[0])
  if (!item) return { itemIds: selection.itemIds }

  const keyframes = [...item.keyframes].sort((left, right) => left.timeMs - right.timeMs)
  let nearestId: string | undefined
  let nearestDistance = Number.POSITIVE_INFINITY
  for (const keyframe of keyframes) {
    if (!Number.isFinite(keyframe.timeMs)) continue
    const distance = Math.abs(keyframe.timeMs - timelineMs)
    if (distance < nearestDistance) {
      nearestId = keyframe.id
      nearestDistance = distance
    }
  }

  if (nearestId !== undefined && nearestDistance <= KEYFRAME_SELECTION_TOLERANCE_MS) {
    return { itemIds: selection.itemIds, keyframeId: nearestId }
  }
  return { itemIds: selection.itemIds }
}

export const controllerMachine = setup({
  types: {} as {
    context: ControllerContext
    events: ControllerEvent
    emitted: ControllerEmitted
  },
  actions: {
    /** Les émetteurs de sélection convergent ici, un seul point de vérité. */
    selectItem: assign({
      selection: ({ context, event }) => {
        if (context.authoringMode === 'zone') return context.selection
        if (event.type !== 'SELECT_ITEM') return EMPTY_SELECTION
        const itemIds = editableItemIds(context, event.itemIds)
        return { itemIds, keyframeId: itemIds.length === event.itemIds.length ? event.keyframeId : undefined }
      },
      // A new selection starts on repositioning: Décalage is chosen again for each item.
      editGesture: ({ context, event }) => event.type !== 'SELECT_ITEM'
        ? context.editGesture
        : context.authoringMode === 'block' ? 'zone' : null,
      // The framing of an image belongs to the item it was started on.
      imageFraming: ({ context, event }) => event.type !== 'SELECT_ITEM' && context.imageFraming,
    }),
    /** Re-derives the keyframe only when an author seek or pause reaches its boundary. */
    normalizeSelectionAtTimeline: assign({
      selection: ({ context, event }) => {
        if (event.type !== 'SEEK_RELEASED' && event.type !== 'PLAYBACK_HANDED_OFF') return context.selection
        if (event.timelineMs === undefined) return context.selection
        return resolveSelectionAtTimeline(context.scene, context.selection, event.timelineMs)
      },
    }),
    clearSelection: assign({
      selection: () => EMPTY_SELECTION,
      editGesture: ({ context }) => context.authoringMode === 'block' ? 'zone' : context.editGesture,
      imageFraming: () => false,
    }),

    /** Keeps the selected zone id as transient app state, independent of document history. */
    selectZone: assign({
      selectedZoneId: ({ context, event }) => {
        if (context.authoringMode === 'block') return context.selectedZoneId
        if (event.type !== 'SELECT_ZONE' || event.zoneId === null) return null
        return context.scene?.zones[event.zoneId] === undefined ? null : event.zoneId
      },
    }),

    /** Edits another story: the selection of the previous one does not carry over. Unknown stories are ignored. */
    setEditedStory: assign({
      editedStoryId: ({ context, event }) => event.type === 'EDITED_STORY_SET' && context.scene !== null && hasStory(context.scene, event.storyId)
        ? event.storyId
        : context.editedStoryId,
      selection: ({ context, event }) => event.type === 'EDITED_STORY_SET' && event.storyId !== context.editedStoryId ? EMPTY_SELECTION : context.selection,
      selectedZoneId: () => null,
    }),

    /** Changes the active selection target without mutating the document. */
    setAuthoringMode: assign({
      authoringMode: ({ context, event }) => event.type === 'SET_AUTHORING_MODE' ? event.mode : context.authoringMode,
      editGesture: ({ event }) => event.type === 'SET_AUTHORING_MODE' && event.mode === 'block' ? 'zone' : null,
      selectedZoneId: ({ context, event }) => event.type === 'SET_AUTHORING_MODE' && event.mode === 'block'
        ? null
        : context.selectedZoneId,
    }),

    /** Stores the optional presentation preference for the Zone overlay in Bloc mode. */
    setHideZonesInBlockMode: assign({
      hideZonesInBlockMode: ({ event }) => event.type === 'SET_HIDE_ZONES_IN_BLOCK_MODE'
        ? event.hidden
        : false,
    }),

    toggleZonesVisible: assign({
      zonesVisible: ({ context }) => !context.zonesVisible,
    }),

    setEditGesture: assign({
      editGesture: ({ context, event }) => event.type === 'SET_EDIT_GESTURE'
        && editsItems(context.authoringMode)
        ? event.gesture
        : context.editGesture,
    }),

    /** Starts or ends the framing of the selected image; it needs exactly one selected item. */
    setImageFraming: assign({
      imageFraming: ({ context, event }) => event.type === 'SET_IMAGE_FRAMING'
        && event.active
        && editsItems(context.authoringMode)
        && context.selection.itemIds.length === 1,
    }),

    enterCreateMode: assign({
      creatingType: ({ event }) => (event.type === 'CREATE_MODE_ENTER' ? event.itemType : null),
      creatingPlacementMode: ({ event }) => (event.type === 'CREATE_MODE_ENTER' ? event.placementMode : null),
    }),
    exitCreateMode: assign({ creatingType: () => null, creatingPlacementMode: () => null }),
    emitCreationModeChanged: emit(({ context }) => ({
      type: 'creationModeChanged' as const,
      mode: context.creatingType === null || context.creatingPlacementMode === null
        ? null
        : { itemType: context.creatingType, placementMode: context.creatingPlacementMode },
    })),

    setInspectorPanel: assign({
      inspector: ({ context, event }) => event.type === 'INSPECTOR_PANEL_SET' ? { ...context.inspector, panel: event.panel } : context.inspector,
    }),
    /** A new target of the scene panel brings back its default panel; the same target keeps the author's choice. */
    followInspectorTarget: assign({
      inspector: ({ context }) => {
        const target = scenePanelTarget(editedSceneOf(context), context.selection)
        return { target, panel: defaultInspectorPanel(target) }
      },
    }),

    /** La seule action qui écrit le document : dispatch vers la façade, jamais une mutation directe. */
    runCommand: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== 'RUN_COMMAND' || !context.scene) return
      const beforeScene = context.scene
      const result = attemptMutation(() => withStoryRules(mutateEditedStory(beforeScene, storyOfCommand(context, event.command), (edited) => runCommand(edited, event.command)), event.command.name))
      if ('failure' in result) {
        enqueue.raise({ type: 'COMMAND_FAILED', failure: result.failure })
        return
      }
      const afterScene = result.scene
      enqueue.assign({
        scene: afterScene,
        selectedZoneId: context.selectedZoneId !== null && afterScene.zones[context.selectedZoneId] !== undefined
          ? context.selectedZoneId
          : null,
      })
      if (afterScene !== beforeScene) {
        enqueue.emit({
          type: 'documentCommitted',
          beforeScene,
          afterScene,
          beforeSelection: context.selection,
          afterSelection: context.selection,
        })
      }
    }),
    runTransaction: enqueueActions(({ context, event, enqueue }) => {
      if (event.type !== 'RUN_TRANSACTION' || !context.scene) return
      const beforeScene = context.scene
      const result = attemptMutation(() => withStoryRules(mutateTransaction(beforeScene, context.editedStoryId, event.commands), 'transaction'))
      if ('failure' in result) {
        enqueue.raise({ type: 'COMMAND_FAILED', failure: result.failure })
        return
      }
      const afterScene = result.scene
      enqueue.assign({
        scene: afterScene,
        selectedZoneId: context.selectedZoneId !== null && afterScene.zones[context.selectedZoneId] !== undefined
          ? context.selectedZoneId
          : null,
      })
      if (afterScene !== beforeScene) {
        enqueue.emit({
          type: 'documentCommitted',
          beforeScene,
          afterScene,
          beforeSelection: context.selection,
          afterSelection: context.selection,
        })
      }
    }),

    /** Chargement d'un document (une seule scène chargée à la fois à cette étape). */
    sceneLoaded: assign({
      // A stored linked instant is only a projection: it is resolved again on load (B-15).
      scene: ({ event }) => (event.type === 'SCENE_LOADED' ? syncLinkedBoundTimes(event.scene) : null),
      selection: ({ context, event }) => event.type === 'SCENE_LOADED' && event.scene.id === context.currentSceneId
        ? context.selection
        : EMPTY_SELECTION,
      selectedZoneId: () => null,
      editGesture: ({ context }) => context.authoringMode === 'block' ? 'zone' : null,
      currentSceneId: ({ event }) => (event.type === 'SCENE_LOADED' ? event.scene.id : null),
      editedStoryId: ({ context, event }) => event.type !== 'SCENE_LOADED'
        ? null
        : keptEditedStoryId(event.scene, event.scene.id === context.currentSceneId ? context.editedStoryId : null),
      documents: ({ context, event }) => event.type === 'SCENE_LOADED'
        ? { ...context.documents, [event.scene.id]: { id: event.scene.id, title: event.scene.meta.title } }
        : context.documents,
    }),
    restoreDocument: assign({
      scene: ({ event }) => (event.type === 'RESTORE_DOCUMENT' ? event.scene : null),
      editedStoryId: ({ context, event }) => event.type === 'RESTORE_DOCUMENT' ? keptEditedStoryId(event.scene, context.editedStoryId) : null,
      selection: ({ event }) => (event.type === 'RESTORE_DOCUMENT' ? event.selection : EMPTY_SELECTION),
      selectedZoneId: ({ context, event }) => event.type === 'RESTORE_DOCUMENT'
        && context.selectedZoneId !== null
        && event.scene.zones[context.selectedZoneId] !== undefined
        ? context.selectedZoneId
        : null,
    }),

    /**
     * `specs/editor-v2-integration-spec.md` — les ponts se resynchronisent via ces deux events émis, jamais via un
     * `subscribe()` sur chaque snapshot. Placées APRÈS `runCommand`/`runTransaction`/`selectItem`/
     * `clearSelection` dans chaque liste `actions` : XState v5 exécute un tableau d'actions dans
     * l'ordre, un `assign` antérieur est donc déjà visible ici. `enqueueActions` (pas un simple
     * `emit`) : ces transitions (`SELECT_ITEM` notamment) restent valides sans document chargé
     * (sélection = état d'UI, pas dépendant du document) — rien à émettre dans ce cas, sans pour
     * autant bloquer toute la transition derrière un `guard`.
     */
    emitSceneCommitted: enqueueActions(({ context, enqueue }) => {
      const { scene, selection, observed } = context
      if (!scene) return
      enqueue.emit({
        type: 'sceneCommitted',
        scene,
        selection,
        sceneChanged: observed?.scene !== scene,
        selectionChanged: observed === null || !sameSelection(observed.selection, selection),
      })
      enqueue.assign({ observed: { scene, selection } })
    }),
    emitSceneLoaded: enqueueActions(({ context, enqueue }) => {
      const { scene, selection } = context
      enqueue.emit({ type: 'sceneLoaded', scene: scene! })
      enqueue.assign({ observed: { scene: scene!, selection } })
    }),

    /** Relais pur — `playheadMs` n'est jamais stocké ici, `sequence-editor` en reste l'unique possesseur. */
    emitSeek: emit(({ event }) => ({ type: 'seek' as const, timelineMs: event.type === 'SEEK' ? event.timelineMs : 0 })),

    /** Relais pur — voir `SEEK_APPLIED`/`seekApplied` (`types.ts`) : signal de fin, jamais de demande. */
    emitSeekApplied: emit(() => ({ type: 'seekApplied' as const })),

    /** Réponse à `TELCO_ACTION_REQUEST` — même flush que `'seek'`, déclenché AVANT tout appel `telco.*` (voir `types.ts`). */
    emitFlushPending: emit(() => ({ type: 'flushPending' as const })),
    /** Notifies deferred editor captures that an Undo/Redo boundary is being applied. */
    emitHistoryBoundary: emit(() => ({ type: 'historyBoundary' as const })),

    /** Pure broadcast, ne mute jamais `context.scene` (rien n'a été committé pour cette phase). */
    emitSceneReverted: enqueueActions(({ context, enqueue }) => {
      if (!context.scene) return
      enqueue.emit({ type: 'sceneReverted', scene: context.scene })
    }),

    /** Entrée/sortie de l'état `playing` (spécification d'intégration Editor V2). */
    emitPlaybackActive: emit(() => ({ type: 'playbackActiveChanged' as const, active: true })),
    emitPlaybackInactive: emit(() => ({ type: 'playbackActiveChanged' as const, active: false })),
    emitToolsOff: emit(() => ({ type: 'toolsOffChanged' as const, off: true })),
    emitToolsOn: emit(() => ({ type: 'toolsOffChanged' as const, off: false })),

    /** Asks the coordination to stop the player for the pause, rewind or scene change underway. */
    requestPlaybackHandoff: emit(({ event }) => ({
      type: 'playbackHandoffRequested' as const,
      command: event.type === 'TELCO_REWIND_REQUEST' ? 'rewind' as const : 'pause' as const,
    })),
    /** Entry and exit of `editing`: the player bridge neutralizes, then restores, reading. */
    emitAuthorGestureActive: emit(({ event }) => ({
      type: 'authorGestureChanged' as const,
      active: true,
      hold: event.type === 'AUTHOR_GESTURE_START' ? event.hold : null,
    })),
    emitAuthorGestureInactive: emit(() => ({ type: 'authorGestureChanged' as const, active: false, hold: null })),
    /** Announces the document that a pending edit would write, for the player to present. */
    emitSceneSimulated: emit(({ event }) => ({ type: 'sceneSimulated' as const, scene: (event as Extract<ControllerEvent, { type: 'SCENE_SIMULATED' }>).scene })),
    keepSceneSwitch: assign({
      sceneSwitch: ({ context, event }) => event.type === 'SCENE_SWITCH_REQUEST' ? event.sceneSwitch : context.sceneSwitch,
    }),
    clearSceneSwitch: assign({ sceneSwitch: () => null }),
    emitSceneSwitchRequested: emit(({ context }) => ({ type: 'sceneSwitchRequested' as const, sceneSwitch: context.sceneSwitch! })),
  },
}).createMachine({
  id: 'controller',
  initial: 'idle',
  context: {
    documents: {},
    currentSceneId: null,
    scene: null,
    editedStoryId: null,

    selection: EMPTY_SELECTION,
    observed: null,
    selectedZoneId: null,
    authoringMode: null,
    hideZonesInBlockMode: false,
    inspector: { target: null, panel: 'decor' },
    editGesture: null,
    imageFraming: false,
    zonesVisible: false,
    creatingType: null,
    creatingPlacementMode: null,
    failure: null,
    sceneSwitch: null,
  },
  /** Whatever the event, the panel of the inspector follows the object the scene panel edits. */
  always: {
    guard: ({ context }) => scenePanelTarget(editedSceneOf(context), context.selection) !== context.inspector.target,
    actions: 'followInspectorTarget',
  },
  on: {
    /** Ces événements sont valides quel que soit le mode courant — ni la sélection ni les panneaux ne dépendent du mode de geste. */
    /**
     * La sélection émet aussi `sceneCommitted` (scène inchangée, `selection` à jour) — sans ça, le
     * round-trip d'un pont qui a lui-même émis `selectionRequested` (§4) ne se referme jamais : sa
     * propre projection locale de `selection.trackId`/`.keyframeId` resterait périmée.
     */
    SELECT_ITEM: { actions: ['selectItem', 'emitSceneCommitted'] },
    SELECT_ZONE: { actions: 'selectZone' },
    EDITED_STORY_SET: { actions: ['setEditedStory', 'emitSceneCommitted'] },
    SCENE_SIMULATED: { actions: 'emitSceneSimulated' },
    SET_AUTHORING_MODE: { actions: 'setAuthoringMode' },
    SET_HIDE_ZONES_IN_BLOCK_MODE: { actions: 'setHideZonesInBlockMode' },
    CLEAR_SELECTION: { actions: ['clearSelection', 'emitSceneCommitted'] },
    TOGGLE_ZONES_VISIBLE: { actions: 'toggleZonesVisible' },
    SET_EDIT_GESTURE: { actions: 'setEditGesture' },
    SET_IMAGE_FRAMING: { actions: 'setImageFraming' },
    INSPECTOR_PANEL_SET: { actions: 'setInspectorPanel' },
    RUN_COMMAND: { actions: ['runCommand', 'emitSceneCommitted'] },
    RUN_TRANSACTION: { actions: ['runTransaction', 'emitSceneCommitted'] },
    RESTORE_DOCUMENT: { actions: ['restoreDocument', 'emitSceneCommitted'] },
    LOAD_SCENE: {},
    SCENE_LOADED: { target: '.idle', actions: ['sceneLoaded', 'emitSceneLoaded'] },
    HISTORY_BOUNDARY: { actions: ['emitFlushPending', 'emitHistoryBoundary'] },
    SEEK: { actions: 'emitSeek' },
    SEEK_RELEASED: { actions: ['normalizeSelectionAtTimeline', 'emitSceneCommitted'] },
    SEEK_APPLIED: { actions: 'emitSeekApplied' },
    /**
     * Émis une seule fois, juste avant `telco.play()`, jamais pour pause (`mount.ts::onPlayClick`)
     * — point d'entrée de l'état `playing` (voir la spécification d'intégration Editor V2).
     * `emitFlushPending` reste une action de TRANSITION, donc exécutée avant les actions
     * `entry` de `playing` (ordre XState : sortie → actions de transition → entrée) — une édition
     * dedit tout juste faite est déjà committée avant que `playing` ne désactive dedit.
     */
    TELCO_ACTION_REQUEST: { target: '.playing', actions: 'emitFlushPending' },
    /** Hors lecture, la commande atteint le player sans changer d'état. */
    TELCO_PAUSE_REQUEST: { actions: 'requestPlaybackHandoff' },
    TELCO_REWIND_REQUEST: { actions: 'requestPlaybackHandoff' },
    SCENE_SWITCH_REQUEST: { target: '.switchingScene', actions: 'keepSceneSwitch' },
    PHASE_ABORT: { actions: 'emitSceneReverted' },
    /** A refused command stops the editor explicitly: the final state is shown by the layout. */
    COMMAND_FAILED: {
      target: '.failed',
      actions: assign({ failure: ({ event }) => (event.type === 'COMMAND_FAILED' ? event.failure : null) }),
    },
  },
  states: {
    /** Terminal: the actor stops processing events until the page is reloaded. */
    failed: { type: 'final' },
    idle: {
      entry: 'clearSceneSwitch',
      on: {
        CREATE_MODE_ENTER: { target: 'creating', actions: ['enterCreateMode', 'emitCreationModeChanged'] },
        AUTHOR_GESTURE_START: { target: 'editing' },
        BLOCK_MOVE_PRESSED: { target: 'blockMovePressed' },
        STORY_GRAPH_SET: { guard: ({ event }) => event.open, target: 'graph' },
      },
    },
    /**
     * The pointer is down on the move control of a block and nothing moved yet: the zones already show as drop targets.
     * A press without a move ends here; the first preview of the gesture goes on in `editing.blockMove`.
     */
    blockMovePressed: {
      tags: ['blockMove'],
      on: {
        AUTHOR_GESTURE_START: { target: 'editing.blockMove' },
        BLOCK_MOVE_RELEASED: { target: 'idle' },
      },
    },
    /**
     * The graph of the stories replaces the scene in the central region: the scene is neither shown nor reachable. A
     * sibling of `idle`, `creating` and `playing`, never nested. Only `idle` opens it; creation and editing gestures
     * have no transition here, so nothing writes to a scene that is not shown; playing, a change of scene and the
     * loading of a scene leave it by their own root transitions.
     */
    graph: {
      tags: ['toolsOff', 'sceneHidden'],
      entry: 'emitToolsOff',
      exit: 'emitToolsOn',
      on: {
        STORY_GRAPH_SET: { guard: ({ event }) => !event.open, target: 'idle' },
      },
    },
    /**
     * An author editing gesture is underway: the scene is not in reading. Nothing moves; the gesture
     * modifies the selected items, then the scene is rebuilt from the committed document. Reading,
     * scene change, creation and history have no transition here (the single cursor protects this in
     * practice; the machine makes it certain). Document commands stay root events: the gesture
     * commits before it ends.
     */
    editing: {
      entry: 'emitAuthorGestureActive',
      exit: 'emitAuthorGestureInactive',
      initial: 'free',
      /** `blockMove`: the gesture moves a block, begun by a press on its move control (`blockMovePressed`). */
      states: { free: {}, blockMove: { tags: ['blockMove'] } },
      on: {
        AUTHOR_GESTURE_END: { target: 'idle' },
        SEEK: {},
        SEEK_RELEASED: {},
        TELCO_ACTION_REQUEST: {},
        TELCO_PAUSE_REQUEST: {},
        TELCO_REWIND_REQUEST: {},
        SCENE_SWITCH_REQUEST: {},
        HISTORY_BOUNDARY: {},
        RESTORE_DOCUMENT: {},
        CREATE_MODE_ENTER: {},
      },
    },
    creating: {
      tags: ['tracing'],
      exit: ['exitCreateMode', 'emitCreationModeChanged'],
      on: {
        CREATE_COMMIT: { target: 'idle' },
        CREATE_CANCEL: { target: 'idle' },
      },
    },
    /**
     * Spécification d'intégration Editor V2 — aucune situation où dedit est actif
     * pendant qu'on joue. Sibling d'`idle`/`creating`, jamais imbriqué : jouer coupe court à un
     * geste de création en cours exactement comme il coupe court à une édition dedit en cours (même
     * règle, un seul état macro plutôt que deux gestes indépendants à synchroniser).
     *
     * Entrée ET sortie au niveau du GESTE éditeur (`TELCO_ACTION_REQUEST`/`TELCO_PAUSE_REQUEST`/
     * `SEEK`), jamais du statut brut du transport (`isPlaying`) — le statut du transport et le geste
     * éditeur ne jouent pas au même niveau. Le pont joueur conserve l'instance pour cette entrée et
     * réapplique la pose courante par le même seek de présentation avant de jouer. `SEEK` reste aussi
     * un event racine (`emitSeek`, inchangé pour `idle`/`creating`) — sa présence ici ne fait
     * qu'AJOUTER la sortie vers `idle` pour cet état précis.
     */
    playing: {
      tags: ['toolsOff'],
      entry: ['emitPlaybackActive', 'emitToolsOff'],
      exit: ['emitPlaybackInactive', 'emitToolsOn'],
      initial: 'running',
      on: {
        TELCO_PAUSE_REQUEST: { target: '.pausing', actions: 'requestPlaybackHandoff' },
        TELCO_REWIND_REQUEST: { target: '.pausing', actions: 'requestPlaybackHandoff' },
        /** Le changement de scène met d'abord la lecture en pause. */
        SCENE_SWITCH_REQUEST: { target: '.pausing', actions: ['keepSceneSwitch', 'requestPlaybackHandoff'] },
        SEEK: { target: 'idle', actions: 'emitSeek' },
      },
      states: {
        running: { entry: 'clearSceneSwitch' },
        /** La demande d'arrêt est partie ; un Play lancé ici l'emporte sur la réponse à venir. */
        pausing: {
          on: {
            // Play does not target a keyframe. Pause is the phase boundary that derives one from the
            // final author time, when it is close enough; otherwise only the item remains selected.
            PLAYBACK_HANDED_OFF: [
              {
                guard: ({ context }) => context.sceneSwitch !== null,
                target: '#controller.switchingScene',
                actions: ['normalizeSelectionAtTimeline', 'emitSceneCommitted'],
              },
              { target: '#controller.idle', actions: ['normalizeSelectionAtTimeline', 'emitSceneCommitted'] },
            ],
          },
        },
      },
    },
    /** La scène est à l'arrêt : enregistrement, chargement, puis activation de la scène choisie. */
    switchingScene: {
      initial: 'preparing',
      /** Play et un second choix de scène attendent la fin de ce parcours. */
      on: {
        TELCO_ACTION_REQUEST: {},
        SCENE_SWITCH_REQUEST: {},
      },
      states: {
        /** The persistence saves the pending writes, then loads the target: `SCENE_LOADED`, or `SCENE_SWITCH_ABANDONED`. */
        preparing: {
          entry: 'emitSceneSwitchRequested',
          on: {
            SCENE_LOADED: { target: 'activating', actions: ['sceneLoaded', 'emitSceneLoaded'] },
            SCENE_SWITCH_ABANDONED: '#controller.idle',
          },
        },
        /** The loaded document becomes the active one once the persistence says so. */
        activating: {
          on: { SCENE_SWITCH_ACTIVATED: '#controller.idle' },
        },
      },
    },
  },
})

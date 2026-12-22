import type { Actor } from 'xstate'
import { DocumentHistory, type DocumentHistoryState } from '../history/document-history'
import { withSceneDefaults } from '../commands/default-decor-presets'
import { itemTransitionDurationMs, type ChoosableTransitionKey } from '../config/item-transitions'
import { boundKeyframesOf, childrenOf } from '../../scene-bounds/scene-bounds'
import { STORY_BLOCK_GEOMETRY } from '../../story-model/constants'
import { itemsWindow } from '../../story-model/items-window'
import { canAttachReference } from '../../story-model/story-commands'
import { endReferenceOf, introKeyframeIdOf, soleInstanceBlock } from '../../story-model/time-references'
import type { Easing, EditorScene, OffsetData, RootPlacementMode, ZoneRect } from '../commands/types'
import type { StoredMedia } from '../media/media-types'
import { createId } from '../commands/ids'
import { createEmptyEditorScene } from '../scenes/editor-scene'
import { removeTrajectoryCommands } from '../commands/item-trajectory'
import { creationPlace } from '../commands/item-creation/creation-place'
import type { controllerMachine } from '../controller/controller-machine'
import type { AuthoringMode, Command, SceneSwitch } from '../controller/types'
import type { ItemHold } from '../../builder-v2/types'
import { SegmentChain } from '../../segment-model/segment-chain'
import { editedSceneOf } from '../controller/edited-scene'
import type { InspectorPanel } from '../controller/inspector-panel'

/** Arguments of one named document command. */
type CommandArgs<Name extends Command['name']> = Extract<Command, { name: Name }>['args']

/** Placeholder content of a newly created text item. */
const DEFAULT_TEXT_CONTENT = 'Nouveau texte'

/** What a new item is made of: a block, a story block, a text, or an image or a video that shows an imported media. */
type NewItemKind =
  | Readonly<{ type: 'bloc' }>
  | Readonly<{ type: 'story' }>
  | Readonly<{ type: 'text' }>
  | Readonly<{ type: 'image' | 'video'; media: Pick<StoredMedia, 'id' | 'url'> }>

/** Where and when a new item is born; `area` traces a root zone for it on the fine root grid. */
type NewItemPlace = Readonly<{ geometry: OffsetData; introTimeMs: number; zoneId?: string; area?: ZoneRect }>

/** Routes editor UI intentions through the document-owning XState actor. */
export class EditorActionsFacade {
  private readonly history = new DocumentHistory()
  private readonly stopSubscriptions: Array<() => void> = []
  private readonly controller: Actor<typeof controllerMachine>

  constructor(controller: Actor<typeof controllerMachine>) {
    this.controller = controller
    const documentSubscription = controller.on('documentCommitted', (change) => this.history.record(change))
    const sceneSubscription = controller.on('sceneLoaded', () => this.history.clear())
    this.stopSubscriptions.push(
      () => documentSubscription.unsubscribe(),
      () => sceneSubscription.unsubscribe(),
    )
  }

  /** Loads a document through the central controller and its existing module bridges. */
  loadScene(scene: EditorScene): void {
    this.controller.send({ type: 'SCENE_LOADED', scene: withSceneDefaults(scene) })
  }

  /** Starts a new, empty scene: the single entry of « Nouvelle scène », whichever place offers it. */
  createScene(): void {
    this.loadScene(createEmptyEditorScene())
  }

  /** Replaces the current scene with a saved one, once pending writes have reached SQLite. */
  selectScene(sceneId: string): void {
    if (sceneId === this.controller.getSnapshot().context.currentSceneId) return
    this.switchScene({ kind: 'select', sceneId })
  }

  /** Deletes a saved scene and replaces it with the one the database activates instead. */
  deleteScene(sceneId: string): void {
    this.switchScene({ kind: 'delete', sceneId })
  }

  /** Creates an empty story, held by no block, and returns its id. */
  createStory(label: string): string {
    const storyId = createId('story')
    this.runCommand({ name: 'createStory', args: { storyId, label } })
    return storyId
  }

  /** Copies a story into a new distinct one, named after it, and returns the id of the copy. */
  duplicateStory(storyId: string): string | null {
    const source = this.controller.getSnapshot().context.scene?.stories?.[storyId]
    if (source === undefined) return null
    const newStoryId = createId('story')
    this.runCommand({ name: 'duplicateStory', args: { storyId, newStoryId, label: `${source.label} (copie)` } })
    return newStoryId
  }

  /**
   * Moves first-level items of the edited story into a new story, held by a new block of the edited story that lasts as
   * long as they do: each item stays where it is in the scene. One transaction, one step of history. Returns the id of
   * the new story, or null when the items cannot move.
   */
  createStoryFromItems(itemIds: readonly string[], label: string): string | null {
    const context = this.controller.getSnapshot().context
    const edited = editedSceneOf(context)
    const items = edited === null ? [] : itemIds.map((itemId) => edited.items.find((item) => item.id === itemId))
    if (edited === null || context.scene?.stories === undefined || items.length === 0 || items.some((item) => item === undefined || item.parentId !== null)) return null
    const { startMs, endMs } = itemsWindow(edited, itemIds)
    const storyId = createId('story')
    const blockId = createId('item')
    const top = childrenOf(edited.items, null).filter((item) => itemIds.includes(item.id)).at(-1)!
    this.runTransaction([
      { name: 'createStory', args: { storyId, label, ...(edited.rootCapsule === undefined ? {} : { rootCapsule: edited.rootCapsule }) } },
      // The block lasts as long as the items; when they last to the end of the story, its outro stays linked to it.
      { name: 'createItem', args: { itemId: blockId, geometry: STORY_BLOCK_GEOMETRY, introTimeMs: startMs, ...(endMs >= edited.meta.durationMs ? {} : { outroTimeMs: endMs }) } },
      { name: 'assignType', args: { itemId: blockId, type: 'story' } },
      { name: 'attachStory', args: { blockId, storyId } },
      // The block takes the place of the highest of the items in the stack, so that what lay above them stays above.
      { name: 'attachItem', args: { itemId: blockId, parentId: null, afterItemId: top.id } },
      { name: 'moveItemsToStory', args: { itemIds: [...itemIds], storyId, deltaMs: startMs } },
    ])
    if (this.controller.getSnapshot().context.scene?.stories?.[storyId] === undefined) return null
    this.selectItem([blockId])
    return storyId
  }

  /** Makes a story block hold a story; the block may belong to any story of the document. */
  attachStory(blockId: string, storyId: string): void {
    this.runCommand({ name: 'attachStory', args: { blockId, storyId } })
  }

  /** Empties a story block of any story of the document; the story stays in the document. */
  detachStory(blockId: string): void {
    this.runCommand({ name: 'detachStory', args: { blockId } })
  }

  /**
   * Makes the instance of a story start when the instance of another ends: the intro of its block applies the end of
   * the other (a time reference). A link the document would refuse is not sent: a refused command stops the editor.
   */
  startStoryAtEndOf(toStoryId: string, fromStoryId: string): void {
    const scene = this.controller.getSnapshot().context.scene
    const target = scene === null ? undefined : soleInstanceBlock(scene, toStoryId)
    const source = scene === null ? undefined : soleInstanceBlock(scene, fromStoryId)
    const keyframeId = target === undefined ? undefined : introKeyframeIdOf(target)
    if (scene === null || target === undefined || source === undefined || keyframeId === undefined) return
    const args = { itemId: target.id, keyframeId, referenceId: endReferenceOf(source.id) }
    if (canAttachReference(scene, args)) this.runCommand({ name: 'attachReferenceToKeyframe', args })
  }

  /** Frees the instance of a story from the end it waited for: its intro stays at its instant. */
  releaseStoryStart(toStoryId: string): void {
    const scene = this.controller.getSnapshot().context.scene
    const target = scene === null ? undefined : soleInstanceBlock(scene, toStoryId)
    const keyframeId = target === undefined ? undefined : introKeyframeIdOf(target)
    if (target === undefined || keyframeId === undefined) return
    this.runCommand({ name: 'detachReferenceFromKeyframe', args: { itemId: target.id, keyframeId } })
  }

  /** Replaces the scene by the graph of the stories in the central region, or gives the scene back. */
  showStoryGraph(open: boolean): void {
    this.controller.send({ type: 'STORY_GRAPH_SET', open })
  }

  /** The pointer is down on the move control of a block: the zones show as drop targets until the gesture ends. */
  pressBlockMove(): void {
    this.controller.send({ type: 'BLOCK_MOVE_PRESSED' })
  }

  /** The pointer is released, or the gesture aborted: a press that moved nothing ends here. */
  releaseBlockMove(): void {
    this.controller.send({ type: 'BLOCK_MOVE_RELEASED' })
  }

  /** Shows another panel of the inspector: the palette of the Decor, or the settings of the capsule or of the scene. */
  setInspectorPanel(panel: InspectorPanel): void {
    this.controller.send({ type: 'INSPECTOR_PANEL_SET', panel })
  }

  /** Edits another story: the editing circuits read it from now on. */
  setEditedStory(storyId: string): void {
    this.controller.send({ type: 'EDITED_STORY_SET', storyId })
  }

  /**
   * Lays an analyzed sound on the master track, which gives its duration to the scene. A track that holds a sound is
   * not sent a second: the first state has one master, to clear before laying another.
   */
  placeMaster(media: Pick<StoredMedia, 'id' | 'url'>, durationMs: number): void {
    const scene = this.controller.getSnapshot().context.scene
    if (scene === null || scene.masterTrack !== undefined) return
    this.runCommand({ name: 'placeMaster', args: { id: createId('master-range'), mediaId: media.id, source: media.url, durationMs } })
  }

  /** Clears the master sound; the scene goes back to the duration of the author. */
  clearMaster(): void {
    const range = this.controller.getSnapshot().context.scene?.masterTrack?.ranges[0]
    if (range === undefined) return
    this.runCommand({ name: 'clearMaster', args: { rangeId: range.id } })
  }

  /** Sends one typed document command through the central facade. */
  runCommand(command: Command): void {
    this.controller.send({ type: 'RUN_COMMAND', command })
  }

  /** Enters the existing Selection Frame creation gesture for one authoring item type. */
  beginItemCreation(itemType: 'bloc' | 'capsule', placementMode: RootPlacementMode): void {
    this.controller.send({ type: 'CREATE_MODE_ENTER', itemType, placementMode })
  }

  /**
   * Commits one traced item created under `itemId`, at its place (`creationPlace`), selects it, and
   * closes the creation gesture.
   */
  commitItemCreation(itemId: string, commands: Command[]): void {
    this.runTransaction([...commands, ...this.creationPlaceCommands(itemId)])
    if (!editedSceneOf(this.controller.getSnapshot().context)?.items.some((item) => item.id === itemId)) {
      this.cancelCreation()
      return
    }
    this.selectItem([itemId])
    this.controller.send({ type: 'CREATE_COMMIT' })
  }

  /**
   * Creates a block, a text, an image or a video in one document transaction (one Undo step), at its
   * place (`creationPlace`), then selects it. The item is born at `introTimeMs` (the author
   * playhead), unless its capsule controls its time. A text or a media receives its type, default
   * preset and content in the same transaction.
   */
  createItem(args: NewItemKind & NewItemPlace): void {
    const itemId = createId('item')
    this.runTransaction(this.creationCommands(itemId, args))
    this.selectItem([itemId])
  }

  /** Commands that create one item with its type, content and place, ready to run in a transaction. */
  private creationCommands(itemId: string, args: NewItemKind & NewItemPlace): Command[] {
    const rootZoneId = args.area === undefined ? undefined : createId('zone')
    const zoneId = rootZoneId ?? args.zoneId
    return [
      ...(rootZoneId === undefined || args.area === undefined ? [] : [{ name: 'createRootZone' as const, args: { zoneId: rootZoneId, area: args.area } }]),
      {
        name: 'createItem',
        args: { itemId, geometry: args.geometry, introTimeMs: args.introTimeMs, ...(zoneId === undefined ? {} : { zoneId }) },
      },
      // A story block is born empty: its type is all it takes, it has no content.
      ...(args.type === 'story' ? [{ name: 'assignType' as const, args: { itemId, type: 'story' as const } }] : []),
      ...(args.type === 'bloc' || args.type === 'story' ? [] : [
        { name: 'assignType' as const, args: { itemId, type: args.type } },
        {
          name: 'assignContent' as const,
          args: {
            itemId,
            content: args.type === 'text'
              ? { type: args.type, text: DEFAULT_TEXT_CONTENT }
              : { type: args.type, source: args.media.url, mediaId: args.media.id },
          },
        },
      ]),
      ...this.creationPlaceCommands(itemId),
    ]
  }

  /** Moves the item being created to its place, like a drop: last, once it has its own decor. */
  private creationPlaceCommands(itemId: string): Command[] {
    const current = this.controller.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    const place = scene === null ? null : creationPlace(scene, selection.itemIds)
    return place === null ? [] : [{ name: 'attachItem', args: { itemId, ...place } }]
  }

  /** Leaves the current creation gesture without changing the document. */
  cancelCreation(): void {
    this.controller.send({ type: 'CREATE_CANCEL' })
  }

  /** Sends a grouped command batch as one document gesture. */
  runTransaction(commands: Command[]): void {
    this.controller.send({ type: 'RUN_TRANSACTION', commands })
  }

  /** Sends a structural selection intention to the controller. */
  selectItem(itemIds: string[], keyframeId?: string): void {
    this.controller.send({ type: 'SELECT_ITEM', itemIds, keyframeId })
  }

  /** Clears the central selection without entering document history. */
  clearSelection(): void {
    this.controller.send({ type: 'CLEAR_SELECTION' })
  }

  /**
   * An author editing gesture begins: the scene leaves reading until `endAuthorGesture`. `hold` is
   * the item a `move` places at the presented time, to be shown still at its displayed pose.
   */
  beginAuthorGesture(hold: ItemHold | null = null): void {
    this.controller.send({ type: 'AUTHOR_GESTURE_START', hold })
  }

  /** The author editing gesture is over. */
  endAuthorGesture(): void {
    this.controller.send({ type: 'AUTHOR_GESTURE_END' })
  }

  /** Whether an author editing gesture is underway: history has no transition then. */
  private editing(): boolean {
    return this.controller.getSnapshot().matches('editing')
  }

  /** Flushes the current module phase, then restores the latest valid before snapshot. */
  undo(): void {
    if (this.editing()) return
    this.controller.send({ type: 'HISTORY_BOUNDARY' })
    const snapshot = this.history.undo()
    if (snapshot !== null) this.controller.send({ type: 'RESTORE_DOCUMENT', ...snapshot })
  }

  /** Flushes the current module phase, then restores the latest valid after snapshot. */
  redo(): void {
    if (this.editing()) return
    this.controller.send({ type: 'HISTORY_BOUNDARY' })
    const snapshot = this.history.redo()
    if (snapshot !== null) this.controller.send({ type: 'RESTORE_DOCUMENT', ...snapshot })
  }

  /** Commits one Decor edit (palette, Selection Frame gesture, motion path, zone placement) as one Undo step. */
  commitDecorEdit(commands: Command[]): void {
    this.runTransaction(commands)
  }

  /** Stops an item moving: its later positions take the first one and its curves go, as one Undo step. */
  removeTrajectory(itemId: string): void {
    const scene = editedSceneOf(this.controller.getSnapshot().context)
    if (scene === null) return
    const commands = removeTrajectoryCommands(scene, itemId)
    if (commands.length > 0) this.runTransaction(commands)
  }

  /** Abandons the current Decor edit phase without committing it. */
  abortDecorEdit(): void {
    this.controller.send({ type: 'PHASE_ABORT' })
  }

  /** Changes the definition (type, grid, distribution) of one capsule. */
  setCapsuleDef(args: CommandArgs<'setCapsuleDef'>): void {
    this.runCommand({ name: 'setCapsuleDef', args })
  }

  /** Gives the children of one capsule back their automatic places, as one Undo step. */
  placeChildrenAutomatically(itemId: string): void {
    this.runCommand({ name: 'placeChildrenAutomatically', args: { itemId } })
  }

  /**
   * Gives an item its own entry (`intro`) or exit (`outro`) transition, or `null` to give the choice
   * back to its capsule. The entry belongs to the intro keyframe and the exit to the outro one; an
   * item without that keyframe is left as it is.
   */
  setItemTransition(itemId: string, role: 'intro' | 'outro', name: ChoosableTransitionKey | null): void {
    const item = editedSceneOf(this.controller.getSnapshot().context)?.items.find((candidate) => candidate.id === itemId)
    const keyframe = item === undefined ? undefined : boundKeyframesOf(item)[role]
    if (keyframe === undefined) return
    const transition = name === null ? null : { kind: 'named' as const, name, durationMs: itemTransitionDurationMs(name) }
    this.runCommand(role === 'intro'
      ? { name: 'setKeyframeTransitionIn', args: { itemId, keyframeId: keyframe.id, transition } }
      : { name: 'setKeyframeTransitionOut', args: { itemId, keyframeId: keyframe.id, transition } })
  }

  /**
   * Sets the curve of the segment that ends at `keyframeId`, given as the ACE string the easing cursor
   * stands for. It is the `transitionIn` of that keyframe: an existing interpolated transition keeps its
   * duration and direction; otherwise the curve lasts the whole segment. A keyframe that ends no
   * segment is left as it is.
   */
  setSegmentEasing(itemId: string, keyframeId: string, easing: Easing): void {
    const item = editedSceneOf(this.controller.getSnapshot().context)?.items.find((candidate) => candidate.id === itemId)
    const poses = item === undefined ? [] : SegmentChain.poseKeyframes(item)
    const index = poses.findIndex((keyframe) => keyframe.id === keyframeId)
    const target = poses[index]
    const source = poses[index - 1]
    if (target === undefined || source === undefined) return
    const current = target.transitionIn?.kind === 'interpolated' ? target.transitionIn : undefined
    this.runCommand({
      name: 'setKeyframeTransitionIn',
      args: {
        itemId,
        keyframeId,
        transition: { ...current, kind: 'interpolated', durationMs: current?.durationMs ?? target.timeMs - source.timeMs, easing },
      },
    })
  }

  /** Sets whether an item keeps its own rotation or follows its trajectory. */
  setItemRotationMode(args: CommandArgs<'setItemRotationMode'>): void {
    this.runCommand({ name: 'setItemRotationMode', args })
  }

  /** Names an item, as the timeline and the inspector show it; blank returns to the derived name. */
  setItemLabel(args: CommandArgs<'setItemLabel'>): void {
    this.runCommand({ name: 'setItemLabel', args })
  }

  /** Replaces the zones of one surface (a capsule's or the root's) as one Undo step. */
  setZonesSurface(args: CommandArgs<'setZonesSurface'>): void {
    this.runTransaction([{ name: 'setZonesSurface', args }])
  }

  /** Selects one zone of the active surface, or none. */
  selectZone(zoneId: string | null): void {
    this.controller.send({ type: 'SELECT_ZONE', zoneId })
  }

  /** Switches the scene interaction between zone tracing and block editing. */
  setAuthoringMode(mode: AuthoringMode): void {
    this.controller.send({ type: 'SET_AUTHORING_MODE', mode })
  }

  /** Switches a zone-placed block between its zone assignment and a free offset from that zone. */
  toggleOffsetGesture(): void {
    const gesture = this.controller.getSnapshot().context.editGesture === 'offset' ? 'zone' : 'offset'
    this.controller.send({ type: 'SET_EDIT_GESTURE', gesture })
  }

  /** Starts or ends the framing of the selected image (the position of the image in its frame). */
  toggleImageFraming(): void {
    this.controller.send({ type: 'SET_IMAGE_FRAMING', active: !this.controller.getSnapshot().context.imageFraming })
  }

  /** Shows or hides the zones while blocks are edited. */
  toggleZonesInBlockMode(): void {
    this.controller.send({ type: 'SET_HIDE_ZONES_IN_BLOCK_MODE', hidden: !this.controller.getSnapshot().context.hideZonesInBlockMode })
  }

  /** Shows or hides the root zones outside zone authoring. */
  toggleZonesVisible(): void {
    this.controller.send({ type: 'TOGGLE_ZONES_VISIBLE' })
  }

  /** Changes the root placement grid of the scene. */
  setRootPlacementMode(mode: RootPlacementMode): void {
    this.runCommand({ name: 'setRootPlacementMode', args: { mode } })
  }

  /** Returns the current session history availability for the menu controls. */
  getHistoryState(): DocumentHistoryState {
    return this.history.getState()
  }

  /** Subscribes to Undo/Redo availability changes. */
  subscribeHistory(listener: (state: DocumentHistoryState) => void): () => void {
    return this.history.subscribe(listener)
  }

  /** Releases the local history listeners when the application composition ends. */
  destroy(): void {
    this.stopSubscriptions.splice(0).forEach((stop) => stop())
    this.history.clear()
  }

  /**
   * Commits the pending author edit, then hands the change to the controller: it pauses a running
   * playback and announces the change, which the persistence answers by loading the next document.
   */
  private switchScene(sceneSwitch: SceneSwitch): void {
    this.controller.send({ type: 'HISTORY_BOUNDARY' })
    this.controller.send({ type: 'SCENE_SWITCH_REQUEST', sceneSwitch })
  }
}

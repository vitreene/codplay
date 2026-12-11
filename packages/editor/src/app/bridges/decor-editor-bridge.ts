import type { Actor } from 'xstate'
import type { CodPlayPresentationItem, CodPlayPresentationPose, CodPlaySnapshot, CodPlaySnapshotPatch } from 'codplay'
import { createRotationModifier, createSelectionFrameV2 } from '@codplay/selection-frame/v2'
import type { SelectionFrameDelta, SelectionFrameV2CreationResult, SelectionFrameV2Handle } from '@codplay/selection-frame/v2'
import { DecorEditorController } from '../../decor-editor/controller'
import { mountDecorEditor } from '../../decor-editor/mount'
import { DEFAULT_PALETTE, DEFAULT_PRESETS } from '../../decor-editor/default-palette'
import { resolveCutTangentJoin } from '../../builder-v2/item-rotation/tangent-reference'
import type { DecorEditorCatalogs } from '../../decor-editor/controller'
import type { DecorEditorMountHandle } from '../../decor-editor/mount'
import { mountCapsuleDefinitionEditor } from '../../capsule-editor/mount'
import type { CapsuleDefinitionEditorHandle, CapsuleEditorSelection } from '../../capsule-editor/mount'
import type { DecorPatch, ItemMediaFile, SelectionFrameValue } from '../../decor-editor/types'
import {
  applyDecorModifications,
  collectDecorModifications,
  modificationsFromDecorPatch,
  modificationsToDecorPatch,
} from '../../decor-editor/modified-properties'
import type { DecorModificationMap } from '../../decor-editor/modified-properties'
import { resolveKeyframeChannel } from '../commands/types'
import { createId } from '../commands/ids'
import { creationPlace } from '../commands/item-creation/creation-place'
import { isItemVisible } from '../commands/item-visibility/item-visibility'
import type { CapsuleDef, EditorScene, Item, ItemType, OffsetData, RootPlacementMode } from '../commands/types'
import { ROOT_PLACEMENT_GRID, rootPlacementModeForScene } from '../commands/root-placement-commands'
import { editsItems } from '../controller/authoring-mode'
import type { Command, Selection } from '../controller/types'
import type { controllerMachine } from '../controller/controller-machine'
import type { BridgeHandle } from './types'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import { mergePatch } from '../../decor-editor/merge'
import { offsetValuesPxToPatch, pxToCqw, } from '../../decor-editor/units'
import { clearOffsetPlacementGeometry, hasExplicitPlacementGeometry, missingZoneFillStyle } from '../commands/offset-placement'
// Read the stable identifier without importing the builder barrel, which loads the whole compiler.
import { EDITOR_V2_STORY_ID, type ItemHold } from '../../builder-v2/types'
import { storyDocIdOfItem } from '../../builder-v2/story-docs'
import { createMotionOverlay } from '../../motion-editor/overlay'
import { resolveTransitionControlsState } from '../../motion-editor/item-transitions/transition-controls-state'
import type { MotionOverlayGhost, MotionOverlayHandle, MotionOverlayRole, MotionOverlaySegment } from '../../motion-editor/overlay'
import { createMotionGeometryStore } from '../../motion-editor/geometry-store'
import { createBlockMoveControl } from './block-move-control'
import { createImageFramingControl, type ImageFramingControlHandle } from '../../image-framing/framing-control'
import { createFramingDrag, type FramingDrag } from '../../image-framing/framing-drag'
import { IMAGE_FRAMING_DECOR_PATH } from '../config/image-framing'
import { DEFAULT_MEDIA_FIT } from '../config/media-defaults'
import {
  editRegistryKey,
  type DecorEditState,
  type FrameGesture,
  type PendingTemporaryEdit,
} from './decor-edit/decor-edit-session-machine'
import { hasZoneSurface, ZoneSurfaceBinding } from './decor-edit/zone-surface-binding'
import {
  captureParentTransform,
  composeRenderedItem,
  itemFrameNode,
  presentedItemAt,
  readLogicalNumber,
  readRotationOrigin,
  runtimeItemId,
  snapshotItemStyle,
} from './presentation-reading'
import { isSameAuthorTime } from '../config/author-time'
import { NEW_CAPSULE_DEFAULT_DISTRIBUTION, NEW_CAPSULE_DEFAULT_KIND } from '../config/capsule-defaults'
import type { BlockMoveControlHandle } from './block-move-control'
import {
  frameVisualCenter,
  resolveMotionGeometryPose,
  normalizeAngleDegrees,
  presentationItemPoseToContentFrame,
  presentationPoseToSelectionFrame,
  type MotionGeometryPose,
} from '../../motion-editor/geometry'
import { OVERLAY_LAYERS } from '../config/overlay-layers'

import type { Target } from './decor-edit/decor-target'
import { itemIdentity } from './decor-edit/item-identity'
import { poseEditState } from './decor-edit/pose-edit-state'
import { autoTextItems, autoTextStyleAt } from '../../builder-v2/auto-text/with-auto-text-styles'
import { inheritedBoundAt } from '../../scene-bounds/scene-bounds'
import { resolveDecorationKeyframeAlignment, resolveTarget, temporaryInsertionTimeMs } from './decor-edit/decor-target'
import {
  itemPlacedByCapsule,
  resolveDocumentDecorBase,
  resolveEffectivePosePatch,
  resolveTemporaryOffset,
  resolveTemporaryPatch,
} from './decor-edit/decor-patches'
import { buildDecorCommands, keyframeCreationAt, materializeZoneFillStyle, patchToContentArgs } from './decor-edit/decor-commands'
import type { CutCapture } from '../../segment-model/segment-values'
import type { CuttingKeyframe } from '../../segment-model/segment-operations'
import { patchToDecorArgs } from '../../decor-editor/patch-to-decor-args'
import {
  capsulePlacesItem,
  placementReferenceAt,
  placementReferenceAtTime,
  samePlacement,
  type PlacementReference,
} from '../../capsule-editor/capsule-placement'
import {
  authorFrameForGesture,
  frameGesturePatch,
  frameToOffsetPatch,
  logicalFrameToPx,
  previewStyle,
  readLogicalFrame,
  resolveGestureCandidate,
} from './decor-edit/frame-projection'
import { deltaRelativeToParent, frameRelativeToParent, type ParentTransform } from './decor-edit/parent-transform'
import {
  activeMotionFromSegment,
  buildMotionPathCommands,
  resolveMotionOverlayGhosts,
  resolveMotionOverlaySegments,
  resolveWaypointSplit,
  authoredRotationAtGestureStart,
  displayFrameForAuthorFrame,
  targetUsesTangent,
  type ActiveMotion,
  type GestureMotionContext,
  type MotionProjectionView,
} from './decor-edit/motion-projection'
import { applyFrameDelta, zoneOffsetGesturePatch } from './decor-edit/frame-delta'
import { SegmentChain } from '../../segment-model/segment-chain'
import { editedSceneOf } from '../controller/edited-scene'
import { LAYOUT_STORY_ID } from '../../story-model/constants'
import { previewedCanvasFit } from '../../story-model/story-frame'
import { canvasTransform, storyCanvasId } from '../../builder-v2/story-blocks'

/**
 * Pont `decorEditor` — `specs/editor-v2-integration-spec.md`. `defaults`/`chain`
 * restent vides : aucune chaîne d'héritage (capsule/zone) n'est modélisée côté document
 * aujourd'hui — `patch` porte donc, à lui seul, le décor résolu.
 */

/** Bridge handle owned by the Decor inspector region. */
/** Target of a repositioning drop: a declared zone or a cell (implicit zone) of the parent capsule. */
type DropPlacement = Exclude<PlacementReference, Readonly<{ kind: 'auto' }>>

export type DecorEditorBridgeHandle = BridgeHandle & Readonly<{
  /** Panel shown by the inspector region; the capsule settings reveal their zone grid. */
  setInspectorPanel(panel: 'decor' | 'capsule'): void
}>

/**
 * Wires the Decor palette (mounted in `container`), the capsule definition editor (mounted in
 * `options.capsuleDefinitionHost` when given) and the Selection Frame overlays to the controller.
 */
export function createDecorEditorBridge(
  container: HTMLElement,
  machine: Actor<typeof controllerMachine>,
  coordination: import('./editor-coordination-bridge').EditorCoordinationBridge,
  actions: EditorActionsFacade,
  options: Readonly<{
    capsuleDefinitionHost?: HTMLElement
    /** The imported media a media item shows, by its id: its name and size, for the panel. */
    mediaOf?: (mediaId: string) => ItemMediaFile | undefined
  }> = {},
): DecorEditorBridgeHandle {
  const catalogs: DecorEditorCatalogs = { presets: DEFAULT_PRESETS, palette: DEFAULT_PALETTE }
  const controller = new DecorEditorController(catalogs)
  const motionGeometry = createMotionGeometryStore()
  let mountHandle: DecorEditorMountHandle | null = null
  let capsuleDefinitionEditor: CapsuleDefinitionEditorHandle | null = null
  /** Panel shown by the inspector region (`setInspectorPanel`). */
  let inspectorPanel: 'decor' | 'capsule' = 'decor'
  let selectionFrame: SelectionFrameV2Handle | null = null
  let blockMoveControl: BlockMoveControlHandle | null = null
  let imageFramingControl: ImageFramingControlHandle | null = null
  let unsubscribeSceneToolState: (() => void) | null = null
  let unsubscribeSelectionGeometry: (() => void) | null = null
  let motionOverlay: MotionOverlayHandle | null = null
  let sceneHost: HTMLElement | null = null
  let resizeObserver: ResizeObserver | null = null
  let sceneRootContentWidthPx: number | null = null
  let frameTarget: Target | null = null
  /** Logical author frame kept for snapshot/document writes. */
  let authorFramePx: SelectionFrameValue | null = null
  let displayFramePx: SelectionFrameValue | null = null
  let frameLogicalValue: SelectionFrameValue | null = null
  /** Phases of the current Decor edit (étape 3d) ; read synchronously after each `send`. */
  const session = coordination.editSession
  // The session keeps the gesture data; the controller its phase (`editing`), where reading is neutralized.
  const unsubscribeGestureStarted = session.on('gestureStarted', ({ gesture: started }) => actions.beginAuthorGesture(gestureHold(started)))
  const unsubscribeGestureEnded = session.on('gestureEnded', () => actions.endAuthorGesture())
  /** Current frame gesture, kept while a cancelled gesture waits for its release. */
  const gesture = (): FrameGesture | null => session.getSnapshot().context.gesture
  /** Whether Escape cancelled the gesture whose pointer is still down. */
  const gestureCancelled = (): boolean => session.getSnapshot().matches({ gesture: 'cancelled' })
  /** Sparse edit registry, by item and author time. */
  const editRegistry = (): ReadonlyMap<string, DecorEditState> => session.getSnapshot().context.registry
  /** Edit between two keyframes waiting for the next boundary. */
  const pendingTemporaryEdit = (): PendingTemporaryEdit | null => session.getSnapshot().context.pendingTemporary
  /** Whether the pending temporary edit belongs to this item at the current author time. */
  const temporaryEditPendingAt = (itemId: string | undefined): boolean => {
    const pending = pendingTemporaryEdit()
    return pending !== null && pending.itemId === itemId && isSameAuthorTime(pending.timeMs, lastKnownTimelineMs)
  }
  /** Whether a preview patch is applied to the runtime snapshot. */
  const previewActive = (): boolean => session.getSnapshot().context.previewActive
  /** Whether a committed preview waits for the rebuilt player to present it. */
  const awaitingPresentation = (): boolean => session.getSnapshot().matches({ presentation: 'awaitingPresentation' })
  /** Displayed frame kept authoritative after a commit, until the player presents it. */
  const commitCandidate = (): SelectionFrameValue | null => session.getSnapshot().context.commitCandidate
  /** Keeps (or drops, with `null`) the frame shown after a commit. */
  const setCommitCandidate = (candidate: SelectionFrameValue | null): void => {
    session.send({ type: 'COMMIT_CANDIDATE', candidate })
  }
  /** Segment of the selected item that the Selection Frame and the overlay currently edit. */
  let activeMotion: ActiveMotion | null = null
  /** Coalesced root-resize projection; runs after the runtime's own resize observer. */
  let resizeFrameRequest: number | null = null
  let resizeProjectionQueued = false

  // ── Commit de fin d'interaction —
  // dedit émet la preview pendant `input` ; ce pont committe au signal explicite de fin d'interaction.
  // Sélection, seek et mutation externe gardent leurs frontières immédiates ; Échap abandonne.
  // Aucun délai d'inactivité ne décide du commit. ───────────────────────────────────────────────

  /** Dernière scène/sélection observées — distingue une vraie mutation externe (signal 5) et un simple écho de notre propre flush (qui vide `pendingCommands` avant d'émettre). */
  let lastObservedScene: EditorScene | null = null
  let lastSelectionKey: string | null = null
  /**
   * Référentiel AUTEUR (sans `preRollMs`, même convention que `Keyframe.timeMs`) — mis à jour
   * uniquement par un vrai `SEEK` explicite (scrub/Stop), jamais par la progression naturelle de
   * la lecture (`telco.onProgress`, local à `sequence-editor`, ne redescend jamais vers ce
   * contrôleur — sans conséquence : dedit est de toute façon suspendu pendant `playing`, §Signal
   * `playbackActiveChanged`). Sert à `resolveKeyframeAlignment` pour situer la sélection courante
   * par rapport aux keyframes de l'item (`specs/editor-v2-integration-spec.md`).
   */
  let lastKnownTimelineMs = 0

  /** Whether the controller plays the scene (read on its state, never copied). */
  const playbackActive = (): boolean => machine.getSnapshot().matches('playing')
  /** Item creation in progress on the controller, if any. */
  const activeCreationMode = (): { itemType: ItemType; placementMode: RootPlacementMode } | null => {
    const { creatingType, creatingPlacementMode } = machine.getSnapshot().context
    return creatingType === null || creatingPlacementMode === null ? null : { itemType: creatingType, placementMode: creatingPlacementMode }
  }

  /** Zone Editor overlay of the selected capsule or of the scene root. */
  const zones = new ZoneSurfaceBinding({
    machine,
    actions,
    presentation: () => coordination.presentation.get(),
    isPlaybackActive: playbackActive,
    isCreating: () => activeCreationMode() !== null,
    inspectorPanel: () => inspectorPanel,
  })

  /** Returns the snapshot only when it belongs to the author time currently being projected. */
  function presentedSnapshotAt(timeMs: number): CodPlaySnapshot | null {
    const snapshot = coordination.snapshot.get()
    if (snapshot === null) return null
    const progress = coordination.transport.getProgress()
    if (progress !== null && !isSameAuthorTime(progress.timelineMs, timeMs)) return null
    if (progress !== null && !isSameAuthorTime(snapshot.timeMs, progress.playerTimeMs)) return null
    return snapshot
  }

  /**
   * Immutable base of one current Decor edit: the persisted cascade, overlaid with the state the
   * player presents at `timeMs`; a temporary target also takes its interpolated pose from it.
   */
  function resolveDecorEditBase(scene: EditorScene, target: Target, timeMs: number): DecorPatch {
    const documentBase = resolveDocumentDecorBase(scene, target, timeMs)
    const snapshot = presentedSnapshotAt(timeMs)
    const presented = mergePatch(documentBase, resolveTemporaryPatch(snapshot, target.itemId))
    return target.isTemporary
      ? mergePatch(presented, resolveTemporaryOffset(snapshot, target.itemId, documentBase))
      : presented
  }

  /**
   * Updates the rendering projection and the sparse registry for the active Decor target; a temporary
   * entry is also the Decor candidate of its time for the timeline (M6b).
   */
  function setDecorEditState(itemId: string, timeMs: number, base: DecorPatch, current: DecorPatch, temporary: boolean): DecorModificationMap {
    const modifications = collectDecorModifications(base, current)
    session.send({ type: 'REGISTRY_SET', key: editRegistryKey(itemId, timeMs), state: modifications.size === 0 ? null : { base, modifications, temporary } })
    controller.setModifiedProperties(itemId, [...modifications.keys()])
    return modifications
  }

  /** Removes one temporary edit state, and so its candidate, after a commit or cancellation. */
  function clearDecorEditState(itemId: string, timeMs: number): void {
    session.send({ type: 'TEMPORARY_CLEARED', itemId, timeMs })
  }

  /** Builds the sparse document transaction for a Decor edit made between two real keyframes. */
  function buildTemporaryDecorCommit(
    scene: EditorScene,
    itemId: string,
    timeMs: number,
    state: DecorEditState | undefined,
  ): { commands: Command[]; keyframeId: string } | null {
    const item = scene.items.find(candidate => candidate.id === itemId)
    if (item === undefined) return null
    const alignment = resolveDecorationKeyframeAlignment(item, timeMs)
    const bound = inheritedBoundAt(scene, itemId, timeMs)
    if (item.keyframes.some(keyframe => keyframe.timeMs === timeMs)) return null
    if (alignment.kind !== 'between' && bound === undefined) return null
    if (state === undefined || state.modifications.size === 0) return null
    const patch = modificationsToDecorPatch(state.modifications)
    const decorArgs = patchToDecorArgs(patch)
    // The content (text, size of the text) is not animated: it goes to the content, and makes no keyframe.
    const contentArgs = patchToContentArgs(patch, item.contentId === null ? undefined : scene.contents[item.contentId], item.type)
    if (decorArgs === null && contentArgs === null) return null
    const created = keyframeCreationAt({ itemId, timeMs, channel: 'decor', bound })
    return {
      keyframeId: created.keyframeId,
      commands: [
        ...(decorArgs === null ? [] : [created.command, { name: 'setDecor' as const, args: { decorId: created.decorId, patch: decorArgs } }]),
        ...(contentArgs === null ? [] : [{ name: 'assignContent' as const, args: { itemId, content: contentArgs } }]),
      ],
    }
  }

  /**
   * Commands of a keyframe inserted into the pose chain by an edit that captures no pose (a placement
   * drop, a palette commit): the cut (`SegmentOperations.cut`) defines only what the edit touched, and
   * the segment values split around it; the content edit goes to the content.
   */
  function keyframeInsertion(scene: EditorScene, item: Item, target: Target, keyframe: CuttingKeyframe, edits: DecorPatch): Command[] {
    const contentArgs = patchToContentArgs(edits, item.contentId === null ? undefined : scene.contents[item.contentId], target.itemType)
    return [
      { name: 'insertKeyframe', args: { itemId: item.id, keyframe, captured: { pose: {} }, edits } },
      ...(contentArgs === null ? [] : [{ name: 'assignContent' as const, args: { itemId: item.id, content: contentArgs } }]),
    ]
  }

  /** Commits a temporary Decor edit as one sparse keyframe, if it still has a target. */
  function commitTemporaryDecor(pending: PendingTemporaryEdit, state: DecorEditState | undefined): void {
    const scene = editedSceneOf(machine.getSnapshot().context)
    if (scene === null) return
    const transaction = buildTemporaryDecorCommit(scene, pending.itemId, pending.timeMs, state)
    if (transaction === null) return
    retainSnapshotPreviewUntilPresentation()
    actions.commitDecorEdit(transaction.commands)
  }

  /** Drops temporary registry entries already consumed by an external timeline keyframe insertion. */
  function reconcileConsumedTemporaryDecor(scene: EditorScene): void {
    const pending = pendingTemporaryEdit()
    if (pending === null) return
    const item = scene.items.find(candidate => candidate.id === pending.itemId)
    if (item?.keyframes.some(keyframe => isSameAuthorTime(keyframe.timeMs, pending.timeMs))) {
      clearDecorEditState(pending.itemId, pending.timeMs)
    }
  }

  function selectionKey(selection: Selection): string {
    return JSON.stringify([selection.itemIds, selection.keyframeId ?? null])
  }

  /**
   * Commits the pending Decor transaction only after an active Selection Frame gesture has ended;
   * the gesture's own completion signal will call this again once its pointer session is released.
   */
  function flushNow(): void {
    if (selectionFrame?.isGestureActive()) return
    const { pendingCommands: commands, pendingTemporary, registry } = session.getSnapshot().context
    const temporaryState = pendingTemporary === null
      ? undefined
      : registry.get(editRegistryKey(pendingTemporary.itemId, pendingTemporary.timeMs))
    // Taken before any commit: each commit re-enters this bridge through `sceneCommitted`.
    session.send({ type: 'FLUSHED' })
    if (commands !== null && commands.length > 0) {
      retainSnapshotPreviewUntilPresentation()
      actions.commitDecorEdit([...commands])
    }
    if (pendingTemporary !== null) commitTemporaryDecor(pendingTemporary, temporaryState)
  }

  /** Clears the live snapshot and its target metadata as one phase operation. */
  function clearSnapshotPreview(clearRuntime = true): void {
    if (clearRuntime && previewActive()) coordination.snapshot.clear()
    session.send({ type: 'PREVIEW_CLEARED' })
  }

  /** Keeps the accepted display pose until the committed scene replaces the old player. */
  function retainSnapshotPreviewUntilPresentation(): void {
    session.send({ type: 'COMMIT_SENT', fallback: displayFramePx })
  }

  /** Échap — abandon de phase (§Étape B.6) : jette l'écart en attente sans committer, puis force le pont `scenePlayer` à rejouer le document inchangé pour effacer la preview live devenue périmée. */
  function abortPhase(): void {
    const { pendingCommands, pendingTemporary, registry } = session.getSnapshot().context
    const hadPendingCommands = pendingCommands !== null
    const hadPreview = previewActive()
    const hadTemporaryEdit = pendingTemporary !== null || registry.size > 0
    session.send({ type: 'ABORTED' })
    if (hadPreview) {
      clearSnapshotPreview()
    }
    if (hadPendingCommands || hadPreview || hadTemporaryEdit) actions.abortDecorEdit()
  }

  /**
   * `AppLayout.tsx::useClearSelectionShortcuts` écoute déjà `Escape` sur `document` (phase de
   * bulles, déjà câblé) et envoie `CLEAR_SELECTION` — ce qui, via le signal 1 ci-dessus, COMMIT le
   * patch en attente. Sans précaution, Échap ferait donc l'inverse du contrat validé (« abandon,
   * jamais de commit »). Capturée en phase de capture sur `document` (jamais `window` en phase de
   * bulles, qui s'exécuterait APRÈS le `CLEAR_SELECTION` de la bulle) : la capture descend
   * `window → document → …` STRICTEMENT avant toute bulle, donc `abortPhase()` vide
   * `pendingCommands` avant que `CLEAR_SELECTION` n'atteigne le signal 1 — son flush devient un
   * no-op. Ne duplique pas la désélection elle-même, seulement l'abandon du patch en attente.
   */
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return
    if (selectionFrame?.isGestureActive()) {
      event.preventDefault()
      event.stopImmediatePropagation()
      session.send({ type: 'GESTURE_ESCAPE' })
      const restoredFrame = gesture()?.basePx ?? displayFramePx
      selectionFrame.setValue(restoredFrame)
    }
    abortPhase()
  }
  document.addEventListener('keydown', onKeyDown, { capture: true })

  /** Returns the selected explicit capsule definition for its existing editor panel. */
  function selectedCapsuleDefinition(): CapsuleEditorSelection | null {
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene === null || selection.itemIds.length !== 1) return null
    const item = scene.items.find((candidate) => candidate.id === selection.itemIds[0])
    if (item?.type !== 'capsule' || item.capsule === undefined) return null
    const pose = sceneHost === null ? undefined : composeRenderedItem(sceneHost, item.id)?.pose
    const rootWidth = sceneRootWidthPx()
    return {
      itemId: item.id,
      capsule: item.capsule,
      ...(pose === undefined || rootWidth === null ? {} : {
        size: { width: pxToCqw(pose.localWidth, rootWidth), height: pxToCqw(pose.localHeight, rootWidth) },
      }),
    }
  }

  /** Mounts the Decor palette and, when its host is given, the capsule definition editor. */
  function ensureMounted(): void {
    if (mountHandle) return
    mountHandle = mountDecorEditor(container, controller)
    if (options.capsuleDefinitionHost === undefined) return
    capsuleDefinitionEditor = mountCapsuleDefinitionEditor(
      options.capsuleDefinitionHost,
      selectedCapsuleDefinition,
      (itemId, patch) => {
        flushNow()
        actions.setCapsuleDef({ itemId, patch })
      },
      (itemId) => {
        flushNow()
        actions.placeChildrenAutomatically(itemId)
      },
    )
  }

  /** Refreshes the capsule definition editor and the zone overlay after a selection or playback change. */
  function syncInspectorPanels(): void {
    capsuleDefinitionEditor?.render()
    capsuleDefinitionEditor?.setDisabled(playbackActive())
    zones.syncVisibility()
  }

  /** Returns the current scene-root width used by the single logical-length conversion boundary. */
  function sceneRootWidthPx(): number | null {
    if (sceneHost === null) return null
    const cssWidth = Number.parseFloat(getComputedStyle(sceneHost).width)
    const width = sceneRootContentWidthPx
      ?? (Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : sceneHost.clientWidth)
    return Number.isFinite(width) && width > 0 ? width : null
  }

  /**
   * Runtime entry of one item: the player publishes the items it moves. A nested item it does not
   * publish is composed from its rendered frame; at the scene root the authored frame is already
   * expressed in scene coordinates.
   */
  function runtimeEntry(itemId: string): CodPlayPresentationItem | undefined {
    const published = coordination.presentation.get()?.items.find((entry) => entry.itemId === runtimeItemId(itemId))
    if (published !== undefined) return published
    return isNestedItem(itemId) && sceneHost !== null ? composeRenderedItem(sceneHost, itemId) ?? undefined : undefined
  }

  /**
   * True for an item that its parent places: one in a capsule, or one of a story that sits in the canvas of its block,
   * whose frame the author may have moved. The first-level items of the layout are in scene coordinates.
   */
  function isNestedItem(itemId: string): boolean {
    const context = machine.getSnapshot().context
    const inContentStory = context.editedStoryId !== null && context.editedStoryId !== LAYOUT_STORY_ID
    return inContentStory || editedSceneOf(context)?.items.some((item) => item.id === itemId && item.parentId !== null) === true
  }

  /** Runtime entry of one item, only when the player shows the current author time. */
  function currentEntry(itemId: string): CodPlayPresentationItem | null {
    const frame = coordination.presentation.get()
    if (frame?.items.some((entry) => entry.itemId === runtimeItemId(itemId))) {
      return presentedItemAt(frame, itemId, lastKnownTimelineMs)
    }
    const progress = coordination.transport.getProgress()
    return progress !== null && isSameAuthorTime(progress.timelineMs, lastKnownTimelineMs)
      ? runtimeEntry(itemId) ?? null
      : null
  }

  /**
   * The item a `move` places at the presented time, to be shown still at its displayed pose while the
   * gesture lasts (P1): reading is neutralized for it, so its preview — logical state — is what it
   * shows. Null when its own node already shows its state (`source`), for a capsule, or without frame.
   */
  function gestureHold(started: FrameGesture | null): ItemHold | null {
    const target = frameTarget
    const rootWidth = sceneRootWidthPx()
    if (started === null || target === null || target.itemType === 'capsule' || rootWidth === null) return null
    const presented = runtimeEntry(target.itemId)
    if (presented === undefined || presented.representation === 'source') return null
    const parent = parentTransform(target.itemId)
    const frame = parent === null ? started.basePx : frameRelativeToParent(started.basePx, parent)
    return { itemId: target.itemId, offset: frameToOffsetPatch(frame, rootWidth) as OffsetData }
  }

  /**
   * The pose CodPlay publishes is the item's own (one item, one element); its pivot is the one the
   * item's logical state declares, never read from the rendered node.
   */
  function presentedItemPose(itemId: string, pose: CodPlayPresentationPose): { pose: CodPlayPresentationPose; rotationOrigin?: SelectionFrameValue['rotationOrigin'] } {
    const rotationOrigin = readRotationOrigin(snapshotItemStyle(coordination.snapshot.get(), itemId)['transform-origin'])
    return rotationOrigin === undefined ? { pose } : { pose, rotationOrigin }
  }

  /** Reads a zone-owned runtime box and converts its author projection back to cqw. */
  function readPresentedLogicalFrame(
    itemId: string,
    rootWidthPx: number,
    rotationOrigin: SelectionFrameValue['rotationOrigin'],
  ): SelectionFrameValue | null {
    const item = currentEntry(itemId)
    if (item === null) return null
    const presented = presentedItemPose(itemId, item.pose)
    const frame = presentationPoseToSelectionFrame(
      presented.pose,
      presented.rotationOrigin ?? rotationOrigin,
    )
    return {
      ...frame,
      x: pxToCqw(frame.x, rootWidthPx),
      y: pxToCqw(frame.y, rootWidthPx),
      width: pxToCqw(frame.width, rootWidthPx),
      height: pxToCqw(frame.height, rootWidthPx),
    }
  }

  /** Gesture state read by the tangent and authored-rotation projections, at the time of the call. */
  function gestureContext(): GestureMotionContext {
    return {
      activeMotion,
      authorTimeMs: lastKnownTimelineMs,
      gestureActive: gesture() !== null,
      projectedSegments: motionGeometry.get().segments,
      authorFrame: authorFramePx,
    }
  }

  /** Transform of the parent of a contained item; null at the scene root, in scene coordinates. */
  function parentTransform(itemId: string): ParentTransform | null {
    return isNestedItem(itemId) && sceneHost !== null ? captureParentTransform(sceneHost, itemId) : null
  }

  /** True when a gesture edits the authored geometry: a contained item, or one in its own node. */
  function editsAuthoredGeometry(itemId: string): boolean {
    return parentTransform(itemId) !== null || runtimeEntry(itemId)?.representation === 'source'
  }

  /** Gesture state read by the motion overlay projection, at the time of the call. */
  function motionView(): MotionProjectionView {
    return {
      parent: frameTarget === null ? null : parentTransform(frameTarget.itemId),
      authorTimeMs: lastKnownTimelineMs,
      frameTarget,
      displayFrame: displayFramePx,
      authorFrame: authorFramePx,
      commitCandidate: commitCandidate(),
      frameOwnsEndpoint: gesture() !== null || awaitingPresentation(),
      gestureActive: gesture() !== null,
    }
  }

  /** Rebuilds the active motion projection from the committed document and selected keyframe. */
  function activateCommittedMotion(item: Item, selectedKeyframeId: string, rootWidthPx: number): MotionOverlaySegment | null {
    const projectedSegments = resolveMotionOverlaySegments(
      editedSceneOf(machine.getSnapshot().context)!,
      item,
      selectedKeyframeId,
      rootWidthPx,
      null,
      lastKnownTimelineMs,
      motionView(),
    )
    const activeSegment = projectedSegments.segments.find((candidate) => candidate.active === true) ?? null
    activeMotion = activeSegment === null
      ? null
      : activeMotionFromSegment(editedSceneOf(machine.getSnapshot().context)!, item, activeSegment)
    return activeSegment
  }

  /** Projects the current runtime pose and its affine content inset into the visible CS. */
  function presentedFrameForItem(
    itemId: string,
    rotationOrigin: SelectionFrameValue['rotationOrigin'],
  ): SelectionFrameValue | null {
    const item = currentEntry(itemId)
    if (item === null) return null
    // Capsules retain their existing native list layout; only leaf items use content composition.
    if (frameTarget?.itemType === 'capsule') {
      return presentationPoseToSelectionFrame(item.pose, rotationOrigin)
    }
    if (authorFramePx === null) return null
    const presented = presentedItemPose(itemId, item.pose)
    return presentationItemPoseToContentFrame(
      presented.pose,
      authorFramePx.width,
      authorFramePx.height,
      presented.rotationOrigin ?? rotationOrigin,
    )
  }

  /** Keeps pixel and responsive projections of the same authored frame together. */
  function setAuthorFrame(value: SelectionFrameValue, rootWidthPx: number): void {
    authorFramePx = value
    frameLogicalValue = {
      ...value,
      x: pxToCqw(value.x, rootWidthPx),
      y: pxToCqw(value.y, rootWidthPx),
      width: pxToCqw(value.width, rootWidthPx),
      height: pxToCqw(value.height, rootWidthPx),
    }
  }

  /** Projects a complete displayed pose while keeping the authored Decor contribution sparse. */
  function toSnapshotPatches(
    itemId: string,
    patch: DecorPatch,
    previewFrame: SelectionFrameValue | null | undefined,
  ): CodPlaySnapshotPatch[] | null {
    const progress = coordination.transport.getProgress()
    if (progress === null) return null
    const document = machine.getSnapshot().context.scene
    const storyId = document === null ? EDITOR_V2_STORY_ID : storyDocIdOfItem(document, itemId)
    const style = previewStyle(
      patch,
      previewFrame === undefined ? displayFramePx : previewFrame,
      sceneRootWidthPx(),
      frameTarget?.itemId === itemId ? frameTarget : null,
    )
    if (Object.keys(style).length === 0) return null
    return [
      { target: { storyId, persoId: itemId }, timeMs: progress.playerTimeMs, state: { style } },
      ...storyCanvasPatches(itemId, patch, progress.playerTimeMs, storyId),
    ]
  }

  /**
   * While the frame of a story block is edited at its initial decor, the story is shown where the commit will leave
   * it: the canvas takes the offset that keeps it in place when the frame is resized, instead of sliding with the
   * center of the frame until the document is rebuilt.
   */
  function storyCanvasPatches(itemId: string, patch: DecorPatch, timeMs: number, storyId: string): CodPlaySnapshotPatch[] {
    const document = machine.getSnapshot().context.scene
    const block = document?.items.find((item) => item.id === itemId)
    const target = frameTarget?.itemId === itemId ? frameTarget : null
    if (document === null || block === undefined || patch.offset === undefined || target === null || !editsInitialDecor(block, target)) return []
    const fit = previewedCanvasFit(document, itemId, patch.offset)
    return fit === null ? [] : [{
      target: { storyId, persoId: storyCanvasId(itemId) },
      timeMs,
      state: { style: { transform: canvasTransform(fit) } },
    }]
  }

  /** True when the edit of this target lands on the initial decor of the block: the one that holds the frame of its story. */
  function editsInitialDecor(block: Item, target: Target): boolean {
    if (target.isTemporary) return false
    const keyframe = target.keyframeId === null ? undefined : block.keyframes.find((candidate) => candidate.id === target.keyframeId)
    return keyframe === undefined || keyframe.decorId === block.initialDecorId
  }

  /**
   * A text typed in the palette is presented before it is written, like a style: the snapshot carries styles only, so
   * the player presents the document that the commit will write (`SCENE_SIMULATED`), which the commit, or the abandon
   * of the edit, replaces by the real one.
   */
  function simulateText(itemId: string, patch: DecorPatch): void {
    if (patch.text === undefined) return
    const document = machine.getSnapshot().context.scene
    const contentId = document?.items.find((candidate) => candidate.id === itemId)?.contentId
    const content = contentId === null || contentId === undefined ? undefined : document?.contents[contentId]
    if (document === null || document === undefined || content === undefined) return
    machine.send({ type: 'SCENE_SIMULATED', scene: { ...document, contents: { ...document.contents, [content.id]: { ...content, text: patch.text } } } })
  }

  /** Presents a patch through snapshot and optionally records its temporary candidate. */
  function previewPatch(
    itemId: string,
    patch: DecorPatch,
    recordCandidate = false,
    previewFrame?: SelectionFrameValue | null,
  ): boolean {
    simulateText(itemId, patch)
    // Snapshot V2 currently carries the live style channel. A temporary edit may nevertheless
    // touch content, classes, custom data, zoneId or a future decor module: its registry entry
    // keeps the complete candidate, so creation of a KF can capture those properties as well.
    const snapshotPatches = toSnapshotPatches(itemId, patch, previewFrame)
    if (snapshotPatches === null) return recordCandidate
    const result = coordination.snapshot.set(snapshotPatches)
    const accepted = result?.ok === true
    session.send({ type: 'PREVIEW_APPLIED', accepted, patches: snapshotPatches })
    return accepted
  }

  /** Allows one tangent orientation setting at the first pose time; manual poses remain editable. */
  function canRotateSelection(): boolean {
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    const item = scene?.items.find((candidate) => candidate.id === selection.itemIds[0])
    if (item?.rotationMode !== 'tangent') return true
    const first = SegmentChain.poseKeyframes(item)[0]
    return first !== undefined && isSameAuthorTime(lastKnownTimelineMs, first.timeMs)
  }

  /** Authored frame a gesture is measured from. */
  function gestureAuthorBase(target: Target, basePx: SelectionFrameValue, authoredRotate: number): SelectionFrameValue | null {
    if (authorFramePx === null) return null
    // An item the player moves inside its parent is edited from the pose it shows, in the parent's
    // coordinates: on a curve, that pose differs from the interpolated authored position.
    const parent = parentTransform(target.itemId)
    if (parent !== null && runtimeEntry(target.itemId)?.representation !== 'source') {
      return frameRelativeToParent(basePx, parent)
    }
    // An item in its own node, or contained in another one, keeps its authored coordinates.
    if (target.isTemporary && !editsAuthoredGeometry(target.itemId)) {
      return authorFrameForGesture(basePx, authoredRotate)
    }
    return { ...authorFramePx, rotationOrigin: authorFramePx.rotationOrigin === undefined ? undefined : { ...authorFramePx.rotationOrigin } }
  }

  /** Captures the start of a frame gesture: displayed base, edit registry entry, authored rotation and frame. */
  function startGesture(scene: EditorScene | null, target: Target, basePx: SelectionFrameValue, kind: SelectionFrameDelta['kind']): FrameGesture {
    const editState = editRegistry().get(editRegistryKey(target.itemId, lastKnownTimelineMs))
    const baseAuthorRotate = scene === null
      ? authorFramePx?.rotate ?? basePx.rotate ?? 0
      : authoredRotationAtGestureStart(scene, target, basePx, gestureContext())
    const started: FrameGesture = {
      basePx,
      kind,
      hasNetDelta: false,
      baseDecorState: editState === undefined ? null : { base: editState.base, modifications: new Map(editState.modifications) },
      baseAuthorRotate,
      baseAuthorFrame: scene === null ? null : gestureAuthorBase(target, basePx, baseAuthorRotate),
    }
    session.send({ type: 'GESTURE_START', gesture: started })
    return started
  }

  /** Converts a frame delta to a controller patch and returns the accepted pixel candidate. */
  function previewFrame(delta: SelectionFrameDelta): SelectionFrameValue | null {
    const context = machine.getSnapshot().context
    if (context.authoringMode === 'zone') return null
    if ((delta.kind === 'rotate' || delta.kind === 'pivot') && !canRotateSelection()) return displayFramePx
    const target = frameTarget
    const base = gesture()?.basePx ?? displayFramePx
    const rootWidth = sceneRootWidthPx()
    if (target === null || base === null || rootWidth === null) return null
    const scene = editedSceneOf(context)
    const item = scene?.items.find((candidate) => candidate.id === target.itemId)
    const zoneOffsetGesture = editsItems(context.authoringMode)
      && context.editGesture === 'offset'
      && scene !== null
      && item !== undefined
      && itemPlacedByCapsule(scene, item, lastKnownTimelineMs, target.keyframeId)
    if (gestureCancelled()) return gesture()?.basePx ?? displayFramePx
    const currentGesture = gesture() ?? startGesture(scene, target, base, delta.kind)
    const displayedBase = currentGesture.basePx
    const hasNetDelta = delta.kind === 'rotate'
      ? delta.dr !== 0
        && normalizeAngleDegrees(Math.round((displayedBase.rotate ?? 0) + delta.dr))
          !== normalizeAngleDegrees(displayedBase.rotate ?? 0)
      : delta.kind === 'pivot'
        ? delta.fx !== (displayedBase.rotationOrigin?.fx ?? 0.5)
          || delta.fy !== (displayedBase.rotationOrigin?.fy ?? 0.5)
        : delta.dx !== 0 || delta.dy !== 0
    session.send({ type: 'GESTURE_DELTA', hasNetDelta })
    const authoredBaseRotate = gesture()?.baseAuthorRotate ?? authorFramePx?.rotate ?? displayedBase.rotate ?? 0
    const tangentMotion = !zoneOffsetGesture && scene !== null && targetUsesTangent(scene, target, gestureContext())
    const represented = runtimeEntry(target.itemId)
    const parent = parentTransform(target.itemId)
    const {
      authorFrame: candidateAuthorFrame,
      displayFrame: displayCandidate,
      patchBaseFrame,
    } = resolveGestureCandidate({
      delta,
      displayedBase,
      authoredBase: gesture()?.baseAuthorFrame
        ?? (tangentMotion ? authorFrameForGesture(displayedBase, authoredBaseRotate) : displayedBase),
      authoredBaseRotate,
      tangentMotion,
      sourceRepresentation: represented?.representation === 'source',
      zoneOffsetGesture,
      parent,
      displayForAuthor: (frame) => scene === null ? frame : displayFrameForAuthorFrame(scene, target, frame, gestureContext()),
    })
    session.send({ type: 'DECOR_PREVIEW_REQUESTED' })
    const framePatch = zoneOffsetGesture && scene !== null
      ? zoneOffsetPatchForFrameGesture(delta, displayedBase, candidateAuthorFrame, rootWidth, scene, target, parent)
      : frameGesturePatch(patchBaseFrame, candidateAuthorFrame, rootWidth, delta.kind)
    if (framePatch === null) return base
    controller.applyPatch(framePatch)
    if (!session.getSnapshot().context.lastPreviewAccepted) return base
    setAuthorFrame(candidateAuthorFrame, rootWidth)
    displayFramePx = displayCandidate
    syncMotionOverlay()
    return displayFramePx
  }

  /** Maps Selection Frame gestures to zone-relative transforms without overriding zone geometry. */
  function zoneOffsetPatchForFrameGesture(
    delta: SelectionFrameDelta,
    base: SelectionFrameValue,
    candidate: SelectionFrameValue,
    rootWidth: number,
    scene: EditorScene,
    target: Target,
    parent: ParentTransform | null,
  ): DecorPatch | null {
    const item = scene.items.find((entry) => entry.id === target.itemId)
    if (item === undefined || !itemPlacedByCapsule(scene, item, lastKnownTimelineMs, target.keyframeId)) return null
    const baseState = gesture()?.baseDecorState ?? null
    const basePatch = baseState === null
      ? resolveDecorEditBase(scene, target, lastKnownTimelineMs)
      : applyDecorModifications(baseState.base, baseState.modifications)
    if (parent === null) return zoneOffsetGesturePatch(delta, base, candidate, rootWidth, basePatch)
    // Zone offsets are authored in the capsule's coordinates.
    const parentBase = frameRelativeToParent(base, parent)
    const parentDelta = deltaRelativeToParent(delta, parent, parentBase)
    return zoneOffsetGesturePatch(parentDelta, parentBase, applyFrameDelta(parentBase, parentDelta), rootWidth, basePatch)
  }

  /** Commits one path control-point edit without touching the source pose or sequence-editor. */
  function commitMotionPath(change: { control: { x: number; y: number }; path?: string }): void {
    const motion = activeMotion
    if (motion === null) return
    const scene = editedSceneOf(machine.getSnapshot().context)
    if (scene === null) return
    const commands = buildMotionPathCommands(scene, motion.itemId, motion.targetKeyframeId, change.path)
    if (commands.length === 0) return
    activeMotion = { ...motion, path: change.path }
    actions.commitDecorEdit(commands)
    syncMotionOverlay()
  }

  /** Changes the orientation policy for the entire selected item in one document transaction. */
  function commitMotionPathOrientation(orientToPath: boolean): void {
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    const target = scene === null ? null : resolveTarget(scene, selection, lastKnownTimelineMs)
    if (target === null) return
    actions.setItemRotationMode({ itemId: target.itemId, mode: orientToPath ? 'tangent' : 'manual' })
    activeMotion = null
    syncMotionOverlay()
  }

  /** Commits one pose gesture to the real KF at the playhead, or creates one between real KFs. */
  function commitMotionDrop(drop: { sourceFrame: SelectionFrameValue; targetFrame: SelectionFrameValue }): MotionOverlaySegment | null {
    const beforeFlush = machine.getSnapshot().context
    const flushScene = editedSceneOf(beforeFlush)
    const gestureTarget = flushScene === null
      ? null
      : resolveTarget(flushScene, beforeFlush.selection, lastKnownTimelineMs)
    const gestureUsesTangent = flushScene !== null
      && gestureTarget !== null
      && targetUsesTangent(flushScene, gestureTarget, gestureContext())
    const dropGesture = gesture()
    const gestureUsesAuthorSource = dropGesture !== null
      && gestureTarget !== null
      && !gestureUsesTangent
      && editsAuthoredGeometry(gestureTarget.itemId)
    const convertDisplayedFrames = gestureUsesTangent
    const gestureAuthorRotate = dropGesture?.baseAuthorRotate
      ?? (flushScene !== null && gestureTarget !== null && convertDisplayedFrames
        ? authoredRotationAtGestureStart(flushScene, gestureTarget, drop.sourceFrame, gestureContext())
        : authorFramePx?.rotate ?? drop.sourceFrame.rotate ?? 0)
    const sourceDocumentFrame = convertDisplayedFrames
      ? dropGesture?.kind === 'rotate' && dropGesture.baseAuthorFrame !== null
        ? dropGesture.baseAuthorFrame
        : authorFrameForGesture(drop.sourceFrame, gestureAuthorRotate)
      : gestureUsesAuthorSource ? dropGesture?.baseAuthorFrame ?? drop.sourceFrame : drop.sourceFrame
    const requestedTargetDocumentFrame = convertDisplayedFrames
      ? dropGesture !== null && authorFramePx !== null
        ? authorFramePx
        : authorFrameForGesture(drop.targetFrame, gestureAuthorRotate)
      : gestureUsesAuthorSource ? authorFramePx ?? drop.targetFrame : drop.targetFrame
    // A previous palette/CS phase may still be waiting for its host-level flush. Finish it before
    // resolving the drop so this gesture cannot be overwritten by an older pending command.
    // The current temporary pose gesture itself is committed below from the same sparse registry;
    // do not let the generic phase flush create an intermediate Decor KF before that transaction.
    const currentTemporaryEdit = temporaryEditPendingAt(frameTarget?.itemId)
    if (currentTemporaryEdit) session.send({ type: 'TEMPORARY_DISCARDED' })
    flushNow()
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene === null || selection.itemIds.length !== 1) return null
    const sourceTarget = resolveTarget(scene, selection, lastKnownTimelineMs)
    if (sourceTarget === null) return null
    const item = scene.items.find((candidate) => candidate.id === sourceTarget.itemId)
    if (item === undefined) return null
    const rootWidth = sceneRootWidthPx()
    if (rootWidth === null) return null

    const selectedKeyframe = item.keyframes.find((keyframe) => keyframe.id === sourceTarget.keyframeId)
    // A keyframe that does not define the position yet (decoration-only, or a pose of another
    // property) becomes a waypoint: moving it cuts the trajectory, like a newly-created one.
    const becomesWaypoint = selectedKeyframe !== undefined
      && !SegmentChain.positions(scene, item).keyframes.includes(selectedKeyframe)
    const insertsPose = sourceTarget.isTemporary || becomesWaypoint
    const originalSegment = insertsPose
      // The split is written in authored coordinates, relative to the parent.
      ? resolveMotionOverlaySegments(scene, item, sourceTarget.keyframeId, rootWidth, null, lastKnownTimelineMs, { ...motionView(), parent: null })
        .segments.find((segment) => segment.active === true)
      : undefined
    const { targetDocumentFrame, path } = resolveWaypointSplit(originalSegment, requestedTargetDocumentFrame)

    // Movement-surface frames are the item's border box, its authored geometry: persisted as they are.
    const targetOffset = frameToOffsetPatch(targetDocumentFrame, rootWidth)
    // What a waypoint cuts (`SegmentOperations.cut`): the frame it presents, its logical scale
    // included (an authored tween too), and the cut of the path. The displayed matrix can include
    // parent and presentation transforms.
    const authoredScale = insertsPose
      ? resolveTemporaryOffset(presentedSnapshotAt(lastKnownTimelineMs), item.id,
        resolveDocumentDecorBase(scene, sourceTarget, lastKnownTimelineMs)).offset?.scale
      : undefined
    // A tangent item keeps the angle it presents: the cut keeps what remains of the segment's join.
    const cutSource = insertsPose ? SegmentChain.positions(scene, item).around(lastKnownTimelineMs)?.source : undefined
    const cutTranslate = targetOffset.translate
    const tangentJoin = cutSource === undefined || typeof cutTranslate?.x !== 'number' || typeof cutTranslate.y !== 'number'
      ? undefined
      : resolveCutTangentJoin(scene, item, cutSource, { x: cutTranslate.x, y: cutTranslate.y }, path?.before,
        readLogicalNumber(snapshotItemStyle(presentedSnapshotAt(lastKnownTimelineMs), item.id).rotate))
    const captured: CutCapture = {
      pose: { ...targetOffset, scale: authoredScale ?? { x: 1, y: 1 } },
      ...(path === undefined ? {} : { path }),
      ...(tangentJoin === undefined ? {} : { tangentJoin }),
    }
    const gestureOffsetPatch = frameGesturePatch(sourceDocumentFrame, targetDocumentFrame, rootWidth, dropGesture?.kind)
    // What the gesture touched besides the position, which a cut takes on the path: measured before the
    // frame is set on the path, which only places it.
    const { translate: _translate, ...touchedOffset } = frameGesturePatch(sourceDocumentFrame, requestedTargetDocumentFrame, rootWidth, dropGesture?.kind).offset ?? {}
    const touchedPatch: DecorPatch = Object.keys(touchedOffset).length === 0 ? {} : { offset: touchedOffset }

    if (!sourceTarget.isTemporary) {
      // An exact real KF is edited at its own time; so is the initial state (no KF selected: before the
      // intro, or an item without KF), which is the intro's own state. `setItemDecor` owns the
      // copy-on-write, so a shared decor cannot move a neighbouring KF by accident.
      const selectedKeyframe = sourceTarget.keyframeId === null
        ? undefined
        : item.keyframes.find((keyframe) => keyframe.id === sourceTarget.keyframeId)
      if (sourceTarget.keyframeId !== null && selectedKeyframe === undefined) return null
      const editState = editRegistry().get(editRegistryKey(sourceTarget.itemId, lastKnownTimelineMs))
      const decorPatch = editState === undefined || editState.modifications.size === 0
        ? {}
        : modificationsToDecorPatch(editState.modifications)
      // A keyframe becoming a waypoint cuts the trajectory like a newly-created middle KF. A keyframe
      // already on it keeps the sparse movement patch: its position endpoint already exists.
      const contentArgs = patchToContentArgs(decorPatch, item.contentId === null ? undefined : scene.contents[item.contentId], sourceTarget.itemType)
      const commands: Command[] = becomesWaypoint
        ? [
          {
            name: 'insertKeyframe',
            args: {
              itemId: item.id,
              keyframe: { kind: 'promoted', keyframeId: sourceTarget.keyframeId!, forkDecorId: createId('decor') },
              captured,
              edits: mergePatch(touchedPatch, decorPatch),
            },
          },
          ...(contentArgs === null ? [] : [{ name: 'assignContent' as const, args: { itemId: item.id, content: contentArgs } }]),
        ]
        : buildDecorCommands(
          scene,
          sourceTarget,
          materializeZoneFillStyle(resolveDocumentDecorBase(scene, sourceTarget, lastKnownTimelineMs), mergePatch(gestureOffsetPatch, decorPatch)),
        )
      if (commands.length === 0) return null
      clearDecorEditState(sourceTarget.itemId, lastKnownTimelineMs)
      retainSnapshotPreviewUntilPresentation()
      actions.commitDecorEdit(commands)
      const committedScene = editedSceneOf(machine.getSnapshot().context)
      const committedItem = committedScene?.items.find((candidate) => candidate.id === item.id)
      if (committedScene === null || committedScene === undefined || committedItem === undefined) return null
      // The initial state has no segment of its own: the overlay is simply reprojected.
      const activeSegment = sourceTarget.keyframeId === null
        ? null
        : activateCommittedMotion(committedItem, sourceTarget.keyframeId, rootWidth)
      syncMotionOverlay()
      return activeSegment
    }

    // A temporary target is valid only in the strict interval between two real KFs. Its document time
    // is the current author playhead; the provisional 500 ms value belongs to a future
    // transition-window resolver and must never shift this keyframe's time.
    const targetTimeMs = temporaryInsertionTimeMs(scene, item, sourceTarget, lastKnownTimelineMs)
    if (targetTimeMs === null) return null

    const editState = editRegistry().get(editRegistryKey(sourceTarget.itemId, lastKnownTimelineMs))
    const targetKeyframeId = createId('kf')
    const commands: Command[] = [{
      name: 'insertKeyframe',
      args: {
        itemId: item.id,
        keyframe: {
          kind: 'new',
          keyframeId: targetKeyframeId,
          decorId: createId('decor'),
          timeMs: targetTimeMs,
          ...(sourceTarget.bound === undefined ? {} : { bound: sourceTarget.bound }),
        },
        captured,
        // The keyframe defines what the gesture touched and the edits waiting there.
        edits: editState === undefined
          ? touchedPatch
          : mergePatch(touchedPatch, modificationsToDecorPatch(editState.modifications)),
      },
    }]
    clearDecorEditState(sourceTarget.itemId, lastKnownTimelineMs)
    retainSnapshotPreviewUntilPresentation()
    actions.commitDecorEdit(commands)
    const committedScene = editedSceneOf(machine.getSnapshot().context)
    const committedItem = committedScene?.items.find((candidate) => candidate.id === item.id)
    if (committedScene === null || committedScene === undefined || committedItem === undefined) return null
    const activeSegment = activateCommittedMotion(committedItem, targetKeyframeId, rootWidth)
    selectKeyframeAt(item.id, targetKeyframeId, targetTimeMs)
    syncMotionOverlay()
    return activeSegment
  }

  /**
   * Resolves a same-capsule drop target from the Selection Frame centre and the shared track
   * hit-test: the declared zone under it, else — in a capsule whose grid defines implicit zones —
   * the cell under it. Overlapping declared zones, without the selected one among them, are ambiguous.
   */
  function placementAtFrameCenter(frame: SelectionFrameValue): DropPlacement | null {
    const context = machine.getSnapshot().context
    const scene = editedSceneOf(context)
    const host = sceneHost
    if (scene === null || host === null || !zones.isMounted()) return null
    const target = resolveTarget(scene, context.selection, lastKnownTimelineMs)
    const item = scene.items.find((candidate) => candidate.id === target?.itemId)
    if (item === undefined || !hasZoneSurface(scene, item.parentId)) return null
    const width = host.clientWidth
    const height = host.clientHeight
    const bounds = host.getBoundingClientRect()
    if (width <= 0 || height <= 0 || bounds.width <= 0 || bounds.height <= 0) return null
    const center = frameVisualCenter(frame)
    const clientX = bounds.left + center.x * bounds.width / width
    const clientY = bounds.top + center.y * bounds.height / height
    const sameCapsuleIds = zones.zoneIdsAtPoint(clientX, clientY)
      .filter((zoneId) => scene.zones[zoneId]?.capsuleId === item.parentId)
    if (context.selectedZoneId !== null && sameCapsuleIds.includes(context.selectedZoneId)) {
      return { kind: 'zone', zoneId: context.selectedZoneId }
    }
    if (sameCapsuleIds.length === 1) return { kind: 'zone', zoneId: sameCapsuleIds[0]! }
    if (sameCapsuleIds.length > 1 || !capsulePlacesItem(scene, item)) return null
    const cell = zones.cellAtPoint(clientX, clientY)
    return cell === null ? null : { kind: 'cell', row: cell.row, col: cell.col }
  }

  /** Reports whether a drop target belongs to the item's parent capsule. */
  function placementBelongsToParent(scene: EditorScene, item: Item, placement: DropPlacement): boolean {
    if (placement.kind === 'cell') return capsulePlacesItem(scene, item)
    return scene.zones[placement.zoneId]?.capsuleId === item.parentId
  }

  /** Restores the decor edit state captured before Selection Frame preview mutations. */
  function restoreFrameGestureDecorEdit(): DecorPatch {
    const target = frameTarget
    if (target === null) return {}
    const editKey = editRegistryKey(target.itemId, lastKnownTimelineMs)
    const baseState = gesture()?.baseDecorState ?? null
    session.send({ type: 'REGISTRY_SET', key: editKey, state: baseState })
    controller.setModifiedProperties(target.itemId, baseState === null ? [] : [...baseState.modifications.keys()])
    return baseState === null ? {} : modificationsToDecorPatch(baseState.modifications)
  }

  /** Cancels a zone-mode preview and restores staged author edits only before the phase flush consumes them. */
  function cancelZoneMovePreview(sourceFrame: SelectionFrameValue, restoreAuthorEdits = true): void {
    if (restoreAuthorEdits) restoreFrameGestureDecorEdit()
    setCommitCandidate(sourceFrame)
    displayFramePx = sourceFrame
    const rootWidth = sceneRootWidthPx()
    if (rootWidth !== null) setAuthorFrame(sourceFrame, rootWidth)
    flushNow()
    abortPhase()
  }

  /**
   * Commits a same-capsule repositioning — to a declared zone or to a cell of the grid — on the pose
   * channel through the document transaction path. A direct position, if any, is cleared: the item
   * is placed by its capsule. An item already in a zone keeps its Décalage, relative to the new zone.
   */
  function commitPlacementAssignment(placement: DropPlacement, sourceFrame: SelectionFrameValue): boolean {
    const before = machine.getSnapshot().context
    const beforeScene = editedSceneOf(before)
    const beforeTarget = beforeScene === null ? null : resolveTarget(beforeScene, before.selection, lastKnownTimelineMs)
    const beforeItem = beforeScene?.items.find((candidate) => candidate.id === beforeTarget?.itemId)
    if (beforeScene === null || beforeTarget === null || beforeItem === undefined
      || !placementBelongsToParent(beforeScene, beforeItem, placement)) {
      cancelZoneMovePreview(sourceFrame)
      return false
    }

    const firstPoseKeyframe = beforeTarget.isTemporary
      ? undefined
      : SegmentChain.poseKeyframes(beforeItem)[0]
    const sourcePlacement = beforeTarget.keyframeId !== null
      ? placementReferenceAt(beforeScene, beforeItem, beforeTarget.keyframeId)
      : firstPoseKeyframe === undefined
        ? placementReferenceAtTime(beforeScene, beforeItem, lastKnownTimelineMs)
        : placementReferenceAt(beforeScene, beforeItem, firstPoseKeyframe.id)
    if (samePlacement(sourcePlacement, placement)) {
      cancelZoneMovePreview(sourceFrame)
      return false
    }

    if (beforeTarget.isTemporary
      && temporaryInsertionTimeMs(beforeScene, beforeItem, beforeTarget, lastKnownTimelineMs, { allowWithoutPoseChain: true }) === null) {
      cancelZoneMovePreview(sourceFrame)
      return false
    }

    const currentTemporaryEdit = beforeTarget.isTemporary && temporaryEditPendingAt(beforeTarget.itemId)
    const gestureDecorPatch = restoreFrameGestureDecorEdit()
    const carriedTemporaryPatch = beforeTarget.isTemporary ? gestureDecorPatch : {}
    if (currentTemporaryEdit) session.send({ type: 'TEMPORARY_DISCARDED' })
    flushNow()

    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene === null) {
      cancelZoneMovePreview(sourceFrame, false)
      return false
    }
    const target = resolveTarget(scene, selection, lastKnownTimelineMs)
    const item = scene.items.find((candidate) => candidate.id === target?.itemId)
    if (target === null || item === undefined || !placementBelongsToParent(scene, item, placement)) {
      cancelZoneMovePreview(sourceFrame, false)
      return false
    }

    const base = resolveDocumentDecorBase(scene, target, lastKnownTimelineMs)
    const placementPatch: DecorPatch = placement.kind === 'zone'
      ? { zoneId: placement.zoneId, cell: null }
      : { cell: { row: placement.row, col: placement.col }, zoneId: null }
    const patch = materializeZoneFillStyle(base, mergePatch(carriedTemporaryPatch, {
      ...placementPatch,
      // A direct position (translate and size) gives way to the zone; rotation and scale are kept.
      ...(hasExplicitPlacementGeometry(base.offset) ? { offset: clearOffsetPlacementGeometry({}) } : {}),
    }))
    const commands: Command[] = []
    let createdKeyframeId: string | null = null
    let targetTimeMs = lastKnownTimelineMs
    if (target.keyframeId !== null) {
      const keyframe = item.keyframes.find((candidate) => candidate.id === target.keyframeId)
      if (keyframe === undefined) {
        cancelZoneMovePreview(sourceFrame, false)
        return false
      }
      targetTimeMs = keyframe.timeMs
      // A decoration keyframe given a placement joins the pose chain: it cuts the segment it lies in.
      commands.push(...(resolveKeyframeChannel(keyframe) === 'decor'
        ? keyframeInsertion(scene, item, target, { kind: 'promoted', keyframeId: keyframe.id, forkDecorId: createId('decor') }, patch)
        : buildDecorCommands(scene, target, patch)))
    } else if (target.isTemporary) {
      const insertionTimeMs = temporaryInsertionTimeMs(scene, item, target, lastKnownTimelineMs, { allowWithoutPoseChain: true })
      if (insertionTimeMs === null) {
        cancelZoneMovePreview(sourceFrame, false)
        return false
      }
      targetTimeMs = insertionTimeMs
      createdKeyframeId = createId('kf')
      commands.push(...keyframeInsertion(scene, item, target, {
        kind: 'new',
        keyframeId: createdKeyframeId,
        decorId: createId('decor'),
        timeMs: targetTimeMs,
        ...(target.bound === undefined ? {} : { bound: target.bound }),
      }, patch))
    } else {
      const firstPoseKeyframe = SegmentChain.poseKeyframes(item)[0]
      if (firstPoseKeyframe === undefined) {
        commands.push(...buildDecorCommands(scene, target, patch))
      } else {
        commands.push(...buildDecorCommands(scene, {
          ...target,
          keyframeId: firstPoseKeyframe.id,
          writeDecorId: firstPoseKeyframe.decorId,
          isTemporary: false,
        }, patch))
        targetTimeMs = firstPoseKeyframe.timeMs
      }
    }
    if (commands.length === 0) {
      cancelZoneMovePreview(sourceFrame, false)
      return false
    }

    clearDecorEditState(target.itemId, lastKnownTimelineMs)
    activeMotion = null
    retainSnapshotPreviewUntilPresentation()
    actions.commitDecorEdit(commands)
    if (createdKeyframeId !== null) {
      selectKeyframeAt(item.id, createdKeyframeId, targetTimeMs)
    }
    syncMotionOverlay()
    return true
  }

  /** Commits the sparse transform produced by the optional zone-offset Selection Frame. */
  function commitZoneOffsetGesture(): void {
    const before = machine.getSnapshot().context
    const beforeScene = editedSceneOf(before)
    if (beforeScene === null) return
    const beforeTarget = resolveTarget(beforeScene, before.selection, lastKnownTimelineMs)
    if (beforeTarget === null) return
    const editKey = editRegistryKey(beforeTarget.itemId, lastKnownTimelineMs)
    const currentState = editRegistry().get(editKey)
    const gestureBaseState = gesture()?.baseDecorState ?? null
    const basePatch = gestureBaseState === null
      ? currentState?.base ?? resolveDecorEditBase(beforeScene, beforeTarget, lastKnownTimelineMs)
      : applyDecorModifications(gestureBaseState.base, gestureBaseState.modifications)
    const currentPatch = currentState === undefined
      ? basePatch
      : applyDecorModifications(currentState.base, currentState.modifications)
    const gesturePatch = modificationsToDecorPatch(modificationsFromDecorPatch(basePatch, currentPatch))
    const previousTemporaryEdit = beforeTarget.isTemporary && temporaryEditPendingAt(beforeTarget.itemId)
    const temporaryPatch = previousTemporaryEdit && currentState !== undefined
      ? modificationsToDecorPatch(currentState.modifications)
      : gesturePatch
    if (previousTemporaryEdit) session.send({ type: 'TEMPORARY_DISCARDED' })
    flushNow()

    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene === null) return
    const target = resolveTarget(scene, selection, lastKnownTimelineMs)
    if (target === null) return
    const commitPatch = target.isTemporary ? temporaryPatch : gesturePatch
    if (Object.keys(commitPatch.offset ?? {}).length === 0) return
    const item = scene.items.find((candidate) => candidate.id === target.itemId)
    if (item === undefined) return

    let commands: Command[] = []
    let createdKeyframeId: string | null = null
    let targetTimeMs = lastKnownTimelineMs
    if (target.keyframeId !== null) {
      const keyframe = item.keyframes.find((candidate) => candidate.id === target.keyframeId)
      if (keyframe === undefined) return
      const keyframePatch = materializeZoneFillStyle(resolveDocumentDecorBase(scene, target, lastKnownTimelineMs), commitPatch)
      // A decoration keyframe given a pose joins the pose chain: it cuts the segment it lies in.
      commands.push(...(resolveKeyframeChannel(keyframe) === 'decor'
        ? keyframeInsertion(scene, item, target, { kind: 'promoted', keyframeId: keyframe.id, forkDecorId: createId('decor') }, keyframePatch)
        : buildDecorCommands(scene, target, keyframePatch)))
    } else if (target.isTemporary) {
      const insertionTimeMs = temporaryInsertionTimeMs(scene, item, target, lastKnownTimelineMs)
      if (insertionTimeMs === null) return
      targetTimeMs = insertionTimeMs
      if (patchToDecorArgs(commitPatch) === null) return
      createdKeyframeId = createId('kf')
      commands = keyframeInsertion(scene, item, target, {
        kind: 'new',
        keyframeId: createdKeyframeId,
        decorId: createId('decor'),
        timeMs: targetTimeMs,
        ...(target.bound === undefined ? {} : { bound: target.bound }),
      }, commitPatch)
    } else {
      commands = buildDecorCommands(
        scene,
        target,
        materializeZoneFillStyle(resolveDocumentDecorBase(scene, target, lastKnownTimelineMs), commitPatch),
      )
    }

    if (commands.length === 0) return
    clearDecorEditState(target.itemId, lastKnownTimelineMs)
    retainSnapshotPreviewUntilPresentation()
    actions.commitDecorEdit(commands)
    if (createdKeyframeId !== null) {
      selectKeyframeAt(item.id, createdKeyframeId, targetTimeMs)
    }
    syncMotionOverlay()
  }

  /** Commits every Selection Frame affine gesture through the pose-KF path immediately. */
  function commitSelectionFrameDrop(targetFrame: SelectionFrameValue): void {
    if (machine.getSnapshot().context.authoringMode === 'zone') {
      if (gesture() !== null) abortPhase()
      session.send({ type: 'GESTURE_END' })
      setCommitCandidate(null)
      controller.notifyInteractionEnd()
      return
    }
    if (gestureCancelled()) {
      session.send({ type: 'GESTURE_END' })
      setCommitCandidate(null)
      controller.notifyInteractionEnd()
      return
    }
    if (gesture()?.hasNetDelta !== true) {
      flushNow()
      setCommitCandidate(null)
      session.send({ type: 'GESTURE_END' })
      controller.notifyInteractionEnd()
      return
    }
    const sourceFrame = gesture()?.basePx ?? displayFramePx
    setCommitCandidate(targetFrame)
    try {
      if (sourceFrame !== null) {
        const current = machine.getSnapshot().context
        const scene = editedSceneOf(current)
        const { selection } = current
        const item = scene?.items.find((candidate) => candidate.id === selection.itemIds[0])
        const context = machine.getSnapshot().context
        const selectedZoneItem = scene !== null
          && item !== undefined
          && itemPlacedByCapsule(scene, item, lastKnownTimelineMs, selection.keyframeId)
        const zoneOffset = editsItems(context.authoringMode)
          && context.editGesture === 'offset'
          && selectedZoneItem
        const zoneMove = gesture()?.kind === 'move'
          && editsItems(context.authoringMode)
          && context.editGesture !== 'offset'
          && selectedZoneItem
        if (zoneOffset) {
          commitZoneOffsetGesture()
        } else if (zoneMove) {
          const placement = placementAtFrameCenter(targetFrame)
          if (placement === null) cancelZoneMovePreview(sourceFrame)
          else commitPlacementAssignment(placement, sourceFrame)
        } else {
          commitMotionDrop({ sourceFrame, targetFrame })
        }
      }
    } finally {
      if (!awaitingPresentation()) setCommitCandidate(null)
      session.send({ type: 'GESTURE_END' })
    }
    controller.notifyInteractionEnd()
  }

  /** Publishes one border-aware projection to the frame, trajectory, and ghost subscribers. */
  function publishMotionGeometrySnapshot(
    selectionGeometry: MotionGeometryPose | null,
    segments: readonly MotionOverlaySegment[],
    ghosts: readonly MotionOverlayGhost[],
    selectionEnabled: boolean,
  ): void {
    motionGeometry.publish({
      selection: selectionGeometry === null ? null : {
        geometry: selectionGeometry,
        enabled: selectionEnabled,
      },
      segments,
      ghosts,
      initialGhost: null,
    })
  }

  /** Synchronizes the artefact layer with the current CS selection without entering the document. */
  function syncMotionOverlay(): void {
    if (motionOverlay === null) return
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    const target = scene === null ? null : resolveTarget(scene, selection, lastKnownTimelineMs)
    if (target === null || displayFramePx === null) {
      publishMotionGeometrySnapshot(null, [], [], false)
      motionOverlay.setTransitions(null)
      return
    }
    const item = scene?.items.find((candidate) => candidate.id === target.itemId)
    // A temporary/interpolated pose is also a valid source for the movement gesture: releasing it
    // materializes a real KF at the current author playhead. Path editing still requires a real
    // target KF because `Decor.path` has no temporary document owner.
    const canDraw = (target.keyframeId !== null || target.isTemporary)
      && !(scene !== null && item !== undefined
        && itemPlacedByCapsule(scene, item, lastKnownTimelineMs, target.keyframeId))
    let motion = activeMotion
    // A motion remains the active projection while the author seeks between its endpoints. When
    // another real KF is selected, however, the active segment must be reconstructed from that
    // KF's own adjacent pair; otherwise the old path would keep claiming the CS and its median.
    const targetIsEndpoint = motion !== null && target.keyframeId !== null
      && (target.keyframeId === motion.sourceKeyframeId || target.keyframeId === motion.targetKeyframeId)
    const targetIsInsideMotion = motion !== null && target.keyframeId === null
      && lastKnownTimelineMs > motion.sourceTimeMs && lastKnownTimelineMs < motion.targetTimeMs
    if (motion !== null && (motion.itemId !== target.itemId || (!targetIsEndpoint && !targetIsInsideMotion))) {
      motion = null
      activeMotion = null
    }
    const rootWidth = sceneRootWidthPx()
    if (scene !== null && item !== undefined && rootWidth !== null) {
      if (motion !== null) {
        const role: MotionOverlayRole = target.keyframeId === motion.sourceKeyframeId ? 'source'
          : target.keyframeId === motion.targetKeyframeId ? 'target'
            : motion.role
        motion = { ...motion, role }
        activeMotion = motion
      }
      const projected = resolveMotionOverlaySegments(
        scene,
        item,
        target.keyframeId,
        rootWidth,
        motion,
        lastKnownTimelineMs,
        motionView(),
      )
      const projectedSegments = projected.segments
      if (motion === null && target.keyframeId !== null) {
        const activeSegment = projectedSegments.find((candidate) => candidate.active === true)
        if (activeSegment !== undefined) activeMotion = activeMotionFromSegment(scene, item, activeSegment)
      }
      const projectedGhosts = resolveMotionOverlayGhosts(
        scene,
        item,
        target.keyframeId,
        rootWidth,
        lastKnownTimelineMs,
        projectedSegments,
        projected.selection,
        motionView(),
      )
      publishMotionGeometrySnapshot(projected.selection, projectedSegments, projectedGhosts, canDraw)
      motionOverlay.setTransitions(resolveTransitionControlsState({
        scene, item, ghosts: projectedGhosts, selectionGeometry: projected.selection,
      }))
      return
    }
    if (motion !== null && motion.itemId !== target.itemId) activeMotion = null
    const frameGeometry = resolveMotionGeometryPose(displayFramePx)
    publishMotionGeometrySnapshot(frameGeometry, [], [], canDraw)
    motionOverlay.setTransitions(scene === null || item === undefined ? null : resolveTransitionControlsState({
      scene, item, ghosts: [], selectionGeometry: frameGeometry,
    }))
  }

  /** Applies one coalesced root-resize projection after CodPlay has refreshed its presentation. */
  function refreshProjectionAfterResize(): void {
    resizeFrameRequest = null
    resizeProjectionQueued = false
    const rootWidth = sceneRootWidthPx()
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (rootWidth === null || scene === null || selectionFrame === null) return

    // A pending CS/palette phase is not in the document yet. Keep its logical candidate, but
    // project it through the same width boundary and let syncMotionOverlay reproject both path
    // endpoints around it. Calling syncSelection here would discard that candidate.
    if (session.getSnapshot().matches({ edit: 'pending' }) && frameLogicalValue !== null) {
      const target = resolveTarget(scene, selection, lastKnownTimelineMs)
      authorFramePx = logicalFrameToPx(frameLogicalValue, rootWidth)
      displayFramePx = target === null ? authorFramePx : displayFrameForAuthorFrame(scene, target, authorFramePx, gestureContext())
      syncMotionOverlay()
      return
    }
    // The runtime observer runs before this deferred callback in the same rendering turn; the
    // presentation port therefore exposes the new scaled item pose when syncSelection reads it.
    syncSelection(scene, selection)
  }

  /** Coalesces root-size notifications so every overlay artefact is refreshed in one pass. */
  function scheduleProjectionAfterResize(): void {
    if (resizeProjectionQueued) return
    resizeProjectionQueued = true
    const win = sceneHost?.ownerDocument.defaultView
    if (win?.requestAnimationFrame !== undefined) {
      resizeFrameRequest = win.requestAnimationFrame(() => refreshProjectionAfterResize())
      return
    }
    queueMicrotask(refreshProjectionAfterResize)
  }

  /** Cancels a queued root-resize projection during host teardown. */
  function cancelProjectionAfterResize(): void {
    if (resizeFrameRequest !== null) {
      const win = sceneHost?.ownerDocument.defaultView
      win?.cancelAnimationFrame(resizeFrameRequest)
    }
    resizeFrameRequest = null
    resizeProjectionQueued = false
  }

  /** Selects one keyframe of an item and brings the author playhead to it. */
  function selectKeyframeAt(itemId: string, keyframeId: string, timeMs: number): void {
    actions.selectItem([itemId], keyframeId)
    coordination.requestAuthorSeek(timeMs)
  }

  /** Selects one real keyframe and routes its author time through the sequence-editor owner. */
  function activateMotionKeyframe(itemId: string, keyframeId: string, role?: MotionOverlayRole): void {
    const scene = editedSceneOf(machine.getSnapshot().context)
    const item = scene?.items.find((candidate) => candidate.id === itemId)
    const keyframe = item?.keyframes.find((candidate) => candidate.id === keyframeId)
    if (item === undefined || keyframe === undefined) return

    const currentMotion = activeMotion
    activeMotion = role !== undefined && currentMotion?.itemId === item.id
      ? { ...currentMotion, role }
      : null
    selectKeyframeAt(item.id, keyframe.id, keyframe.timeMs)
  }

  /** Shows only the control surface owned by the current Block tool and selected placement. */
  function syncControlSurfaces(frame: SelectionFrameValue | null): void {
    const context = machine.getSnapshot().context
    const scene = editedSceneOf(context)
    const target = scene === null ? null : resolveTarget(scene, context.selection, lastKnownTimelineMs)
    const item = scene?.items.find((candidate) => candidate.id === target?.itemId)
    const usesZonePlacement = scene !== null
      && item !== undefined
      && itemPlacedByCapsule(scene, item, lastKnownTimelineMs, target?.keyframeId)
    // The item's tools follow its capsule's definition, whatever the mode: an item its capsule
    // places gets the repositioning control, and the free frame only for Décalage.
    const selectionFrameActive = activeCreationMode() === null
      && editsItems(context.authoringMode)
      && (item === undefined ? context.authoringMode === null : !usesZonePlacement || context.editGesture === 'offset')
      && !context.imageFraming
    // The live frame: the gesture preview when one runs, else the item's frame.
    const liveFrame = displayFramePx ?? frame
    const displayedFrame = selectionFrameActive ? liveFrame : null
    selectionFrame?.setSuspended(playbackActive())
    selectionFrame?.setValue(displayedFrame)
    if (selectionFrame !== null) selectionFrame.element.style.pointerEvents = selectionFrameActive ? 'auto' : 'none'

    const zoneMoveActive = editsItems(context.authoringMode)
      && context.editGesture !== 'offset'
      && activeCreationMode() === null
      && !playbackActive()
      && scene !== null
      && item !== undefined
      && usesZonePlacement
      && !context.imageFraming
    blockMoveControl?.setValue(zoneMoveActive ? liveFrame : null, zoneMoveActive)
    const framingAvailable = item?.type === 'image'
      && liveFrame !== null
      && editsItems(context.authoringMode)
      && activeCreationMode() === null
      && !playbackActive()
    imageFramingControl?.render(framingAvailable ? { frame: liveFrame, active: context.imageFraming } : null)
  }

  /**
   * The drag of a picture inside its frame goes through the decor circuit of the palette: it previews
   * `object-position` as a field being changed, and commits it at the end of the interaction.
   */
  const framingDrag: FramingDrag = createFramingDrag({
    read: () => {
      const current = machine.getSnapshot().context
      const scene = editedSceneOf(current)
      const { selection } = current
      const target = scene === null ? null : resolveTarget(scene, selection, lastKnownTimelineMs)
      const item = scene?.items.find((candidate) => candidate.id === target?.itemId)
      const frame = displayFramePx ?? motionGeometry.get().selection?.geometry.frame ?? null
      const image = item === undefined || sceneHost === null ? null : itemFrameNode(sceneHost, item.id)?.querySelector('img') ?? null
      if (scene === null || item?.type !== 'image' || frame === null || image === null) return null
      const position = controller.resolveField<string | undefined>(IMAGE_FRAMING_DECOR_PATH)
      return {
        frame,
        natural: { width: image.naturalWidth, height: image.naturalHeight },
        fit: (item.contentId === null ? undefined : scene.contents[item.contentId])?.mediaFit ?? DEFAULT_MEDIA_FIT,
        position: position.kind === 'uniform' ? position.value : undefined,
      }
    },
    write: (position) => controller.applyPathPatch(IMAGE_FRAMING_DECOR_PATH, position),
    commit: () => controller.notifyInteractionEnd(),
    abort: abortPhase,
  })

  /** Creates the frame once a scene host exists and binds it to the decor-owned callbacks. */
  function mountSelectionFrame(host: HTMLElement): void {
    if (selectionFrame !== null && sceneHost === host) return
    // A new host replaces every scene overlay; the caller resynchronises the selection afterwards.
    unmountSelectionFrame()
    sceneHost = host
    const rotationModifier = createRotationModifier()
    selectionFrame = createSelectionFrameV2({
      sceneRoot: host,
      // V2 capabilities are composed explicitly. Rotation remains a reusable modifier rather
      // than becoming a branch in the neutral move/resize overlay; future CS modules can be added
      // here without changing the editor bridge contract.
      modifiers: [{
        ...rotationModifier,
        /** Adapts the existing rotation tool to the selected item's authoring policy. */
        mount(context) {
          const modifier = rotationModifier.mount(context)
          return {
            ...modifier,
            /** Presents rotation controls only at positions allowed by the item policy. */
            update(value) { modifier.update(canRotateSelection() ? value : null) },
          }
        },
      }],
      onPreview: previewFrame,
      onCommit: commitSelectionFrameDrop,
      onCancel: () => {
        session.send({ type: 'GESTURE_END' })
        abortPhase()
      },
      creation: { onCreate: commitItemCreation },
    })
    blockMoveControl = createBlockMoveControl({
      sceneRoot: host,
      onPreview: ({ dx, dy }) => previewFrame({ kind: 'move', dx, dy }),
      onCommit: commitSelectionFrameDrop,
      onCancel: cancelZoneMovePreview,
      onGestureStart: () => zones.setBlockMoveGestureActive(true),
      onGestureEnd: () => zones.setBlockMoveGestureActive(false),
    })
    imageFramingControl = createImageFramingControl(host, {
      onToggle: () => actions.toggleImageFraming(),
      onDrag: (delta) => framingDrag.move(delta),
      onDragEnd: (apply) => framingDrag.end(apply),
    })
    unsubscribeSelectionGeometry = motionGeometry.subscribe(({ selection }) => {
      syncControlSurfaces(selection?.geometry.frame ?? null)
    })
    selectionFrame.element.style.cursor = 'move'
    // The general Selection Frame sits above zone hit surfaces; Block mode uses its own
    // move-only control at the same layer.
    selectionFrame.element.style.zIndex = OVERLAY_LAYERS.selectionFrame
    selectionFrame.element.style.pointerEvents = 'auto'
    const currentScene = editedSceneOf(machine.getSnapshot().context)
    const currentSelection = machine.getSnapshot().context.selection
    zones.mount(host)
    let toolState = machine.getSnapshot().context
    const syncToolState = (): void => {
      const context = machine.getSnapshot().context
      syncControlSurfaces(motionGeometry.get().selection?.geometry.frame ?? null)
      zones.syncVisibility()
      motionOverlay?.setSuspended(playbackActive() || activeCreationMode() !== null || context.authoringMode === 'zone')
    }
    syncToolState()
    const toolStateSubscription = machine.subscribe((snapshot) => {
      const next = snapshot.context
      if (next.authoringMode === toolState.authoringMode
        && next.editGesture === toolState.editGesture
        && next.imageFraming === toolState.imageFraming
        && next.zonesVisible === toolState.zonesVisible
        && next.hideZonesInBlockMode === toolState.hideZonesInBlockMode) return
      const authoringModeChanged = next.authoringMode !== toolState.authoringMode
      toolState = next
      syncToolState()
      if (authoringModeChanged) {
        const context = machine.getSnapshot().context
        const scene = editedSceneOf(context)
        if (scene !== null) zones.sync(scene, context.selection)
        zones.syncSelection()
      }
    })
    unsubscribeSceneToolState = () => toolStateSubscription.unsubscribe()
    if (currentScene !== null) zones.sync(currentScene, currentSelection)
    motionOverlay = createMotionOverlay(host, {
      onActivateRole: (role) => {
        const motion = activeMotion
        if (motion === null) return
        const keyframeId = role === 'source' ? motion.sourceKeyframeId : motion.targetKeyframeId
        activateMotionKeyframe(motion.itemId, keyframeId, role)
      },
      onActivateKeyframe: (keyframeId) => {
        const current = machine.getSnapshot().context
        const scene = editedSceneOf(current)
        const { selection } = current
        const itemId = activeMotion?.itemId ?? selection.itemIds[0]
        const item = scene && itemId
          ? scene.items.find((candidate) => candidate.id === itemId)
          : undefined
        const keyframe = item?.keyframes.find((candidate) => candidate.id === keyframeId)
        if (item === undefined || keyframe === undefined) return
        // A non-active ghost changes the active segment. Let the ordinary selection/rebuild path
        // reconstruct it from this keyframe instead of retaining the previous pair.
        activateMotionKeyframe(item.id, keyframe.id)
      },
      onActivateInitial: () => {
        const current = machine.getSnapshot().context
        const scene = editedSceneOf(current)
        const { selection } = current
        const itemId = selection.itemIds[0]
        const item = scene && itemId ? scene.items.find((candidate) => candidate.id === itemId) : undefined
        const firstKeyframe = item === undefined ? undefined : SegmentChain.poseKeyframes(item)[0]
        if (item === undefined || firstKeyframe === undefined) return
        // Selecting the route start reconstructs the first outgoing segment through the normal
        // bridge path; no separate player or timeline circuit is created for this artefact click.
        activateMotionKeyframe(item.id, firstKeyframe.id)
      },
      onPathActivate: () => {
        // The first path tranche has one control point and no secondary panel; clicking the path
        // only claims the segment so the control point is ready for the next gesture.
      },
      onPathChange: commitMotionPath,
      onPathOrientationChange: commitMotionPathOrientation,
      onEasingChange: (keyframeId, easing) => {
        const itemId = machine.getSnapshot().context.selection.itemIds[0]
        if (itemId !== undefined) actions.setSegmentEasing(itemId, keyframeId, easing)
      },
      onTransitionChange: (role, name) => {
        const itemId = machine.getSnapshot().context.selection.itemIds[0]
        if (itemId !== undefined) actions.setItemTransition(itemId, role, name)
      },
    }, motionGeometry)
    syncToolState()
    if (activeCreationMode() !== null) {
      selectionFrame.setCreationMode(selectionModeFor())
      motionOverlay.setSuspended(playbackActive() || machine.getSnapshot().context.authoringMode === 'zone')
    }
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(([entry]) => {
        if (entry !== undefined) {
          sceneRootContentWidthPx = entry.contentBoxSize[0]?.inlineSize ?? entry.contentRect.width
        }
        scheduleProjectionAfterResize()
      })
      resizeObserver.observe(host)
    }
  }

  /** Converts one traced block or capsule into the existing command/facade document path. */
  function commitItemCreation(result: SelectionFrameV2CreationResult): void {
    const { scene, selection, creatingType, creatingPlacementMode } = machine.getSnapshot().context
    if (
      scene === null
      || creatingType !== 'bloc' && creatingType !== 'capsule'
      || creatingPlacementMode === null
      || creatingPlacementMode !== rootPlacementModeForScene(scene)
      || sceneHost === null
    ) return

    const commands: Command[] = []
    const capsuleDef: CapsuleDef = {
      kind: NEW_CAPSULE_DEFAULT_KIND,
      distribution: NEW_CAPSULE_DEFAULT_DISTRIBUTION,
    }
    const itemId = createId('item')
    const introTimeMs = coordination.getAuthorTimeMs()
    /** Builds the document command matching the active item type and trace result. */
    const createItemCommand = (geometry: OffsetData, zoneId?: string): Command => creatingType === 'capsule'
      ? { name: 'createCapsule', args: { itemId, introTimeMs, geometry, capsuleDef, ...(zoneId === undefined ? {} : { zoneId }) } }
      : { name: 'createItem', args: { itemId, introTimeMs, geometry, ...(zoneId === undefined ? {} : { zoneId }) } }
    if (creatingPlacementMode === 'transform' && result.kind === 'rect') {
      const rootWidth = sceneHost.clientWidth
      if (rootWidth <= 0) return
      const geometry: OffsetData = offsetValuesPxToPatch({
        x: result.rect.x,
        y: result.rect.y,
        width: result.rect.width,
        height: result.rect.height,
      }, rootWidth)
      commands.push(createItemCommand(geometry))
    }
    if (creatingPlacementMode === 'fine-grid' && result.kind === 'cell-area') {
      const zoneId = createId('zone')
      // A root zone only places a root item: an item created in a capsule is placed by it.
      const createdInCapsule = (creationPlace(scene, selection.itemIds)?.parentId ?? null) !== null
      commands.push(...(createdInCapsule
        ? [createItemCommand({})]
        : [{ name: 'createRootZone' as const, args: { zoneId, area: result.area } }, createItemCommand({}, zoneId)]))
    }
    if (commands.length === 0) return
    actions.commitItemCreation(itemId, commands)
  }

  /** Maps the persisted root placement mode to the selection-frame V2 drawing mode. */
  function selectionModeFor() {
    return activeCreationMode()?.placementMode === 'fine-grid'
      ? { kind: 'grid' as const, ...ROOT_PLACEMENT_GRID['fine-grid'] }
      : { kind: 'free' as const }
  }

  /** Removes the frame and root observer when the scene host is unavailable. */
  function unmountSelectionFrame(): void {
    cancelProjectionAfterResize()
    resizeObserver?.disconnect()
    resizeObserver = null
    sceneRootContentWidthPx = null
    unsubscribeSelectionGeometry?.()
    unsubscribeSelectionGeometry = null
    unsubscribeSceneToolState?.()
    unsubscribeSceneToolState = null
    zones.unmount()
    blockMoveControl?.destroy()
    blockMoveControl = null
    imageFramingControl?.destroy()
    imageFramingControl = null
    selectionFrame?.destroy()
    selectionFrame = null
    motionOverlay?.destroy()
    motionOverlay = null
    sceneHost = null
    frameTarget = null
    authorFramePx = null
    displayFramePx = null
    frameLogicalValue = null
    session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    session.send({ type: 'GESTURE_END' })
    setCommitCandidate(null)
    activeMotion = null
    motionGeometry.publish({ selection: null, segments: [], ghosts: [], initialGhost: null })
  }

  function syncSelection(scene: EditorScene, selection: Selection): void {
    ensureMounted()
    syncInspectorPanels()
    zones.sync(scene, selection)
    const target = resolveTarget(scene, selection, lastKnownTimelineMs)
    if (!target) {
      frameTarget = null
      authorFramePx = null
      displayFramePx = null
      frameLogicalValue = null
      session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
      session.send({ type: 'GESTURE_RESET' })
      setCommitCandidate(null)
      publishMotionGeometrySnapshot(null, [], [], false)
      controller.detach()
      return
    }
    const itemsById = new Map(scene.items.map(candidate => [candidate.id, candidate]))
    const item = itemsById.get(target.itemId)
    if (item === undefined) return
    const visible = isItemVisible(item, itemsById)
    if (!visible) {
      activeMotion = null
      session.send({ type: 'PRESENTATION_SETTLED' })
    }
    // A document-backed target no longer needs the temporary snapshot contribution. This also
    // closes the preview left by a temporary edit when a freshly created keyframe is selected.
    if ((!visible || !target.isTemporary) && previewActive() && !awaitingPresentation()) {
      clearSnapshotPreview()
    }

    // Un keyframe (explicite ou déduit de l'alignement playhead) se lit en cascade. Un décor
    // temporaire part de la cascade précédente puis superpose l'état logique présenté par snapshot
    // et, le cas échéant, le patch sparse de la map utilisateur. `snapshot.get()` exclut toujours
    // la preview active.
    const temporaryCandidate = target.isTemporary
      ? coordination.decorPreview.getAt(target.itemId, lastKnownTimelineMs)
      : null
    let patch: DecorPatch
    let modifiedProperties: DecorModificationMap = new Map()
    if (target.isTemporary) {
      const base = resolveDecorEditBase(scene, target, lastKnownTimelineMs)
      const editKey = editRegistryKey(target.itemId, lastKnownTimelineMs)
      if (temporaryCandidate !== null) {
        const previousState = editRegistry().get(editKey)
        const candidateBase = previousState?.base ?? base
        modifiedProperties = modificationsFromDecorPatch(candidateBase, temporaryCandidate.patch)
        session.send({ type: 'REGISTRY_SET', key: editKey, state: { base: candidateBase, modifications: modifiedProperties, temporary: true } })
        patch = applyDecorModifications(candidateBase, modifiedProperties)
        controller.setModifiedProperties(target.itemId, [...modifiedProperties.keys()])
        // A scene rebuild destroys the runtime preview. Re-apply the accepted candidate only when
        // the player has reached its author time; the request-side `seek` notification is too early.
        const progress = coordination.transport.getProgress()
        if (visible && progress !== null && isSameAuthorTime(progress.timelineMs, temporaryCandidate.timeMs)) {
          previewPatch(target.itemId, temporaryCandidate.patch, true, null)
        }
      } else {
        patch = base
        session.send({ type: 'REGISTRY_SET', key: editKey, state: null })
        controller.setModifiedProperties(target.itemId, [])
      }
    } else {
      patch = resolveDecorEditBase(scene, target, lastKnownTimelineMs)
      session.send({ type: 'REGISTRY_SET', key: editRegistryKey(target.itemId, lastKnownTimelineMs), state: { base: patch, modifications: new Map() } })
    }
    const rootWidth = sceneRootWidthPx()
    const targetKeyframe = target.keyframeId === null
      ? undefined
      : item.keyframes.find((keyframe) => keyframe.id === target.keyframeId)
    const targetKeyframeTimeMs = targetKeyframe?.timeMs ?? null
    const targetIsAtTimeline = targetKeyframeTimeMs === null
      || isSameAuthorTime(targetKeyframeTimeMs, lastKnownTimelineMs)
    const targetIsDecorOnly = targetKeyframe !== undefined && resolveKeyframeChannel(targetKeyframe) === 'decor'
    // A real KF remains the document target for the trajectory, but an explicit selection can be
    // stale while the author scrubs. In that case the runtime snapshot is also the CS source; this
    // is essential for bordered items because the document endpoint alone would leave the frame on
    // the last visited KF. A decoration-only KF also has no authority over pose at its own time;
    // preserve the player-presented pose after its immediate commit. A temporary target uses the
    // same snapshot unless it already has a live candidate of its own.
    const readsPresentedSnapshot = target.isTemporary
      || (targetIsDecorOnly && targetIsAtTimeline)
      || (session.getSnapshot().matches({ projection: 'followsTime' }) && !targetIsAtTimeline)
    const currentLogicalSnapshot = readsPresentedSnapshot
      ? presentedSnapshotAt(lastKnownTimelineMs)
      : null
    const logicalSnapshot = target.isTemporary && temporaryCandidate !== null
      ? null
      : currentLogicalSnapshot
    const posePatch = target.keyframeId === null
      ? patch
      : resolveEffectivePosePatch(scene, item, target.keyframeId, target.contentId === null ? undefined : scene.contents[target.contentId])
    const logicalFrameFromState = rootWidth === null
      ? null
      : readLogicalFrame(logicalSnapshot, target.itemId, posePatch)
    const rotationOrigin = posePatch.offset?.rotationOrigin
      ?? readRotationOrigin(patch.style?.['transform-origin'])
    const logicalFrame = !visible ? null : logicalFrameFromState
      ?? (rootWidth !== null && itemPlacedByCapsule(scene, item, lastKnownTimelineMs, target.keyframeId)
        ? readPresentedLogicalFrame(target.itemId, rootWidth, rotationOrigin)
        : null)
    frameTarget = target
    frameLogicalValue = logicalFrame
    // An exact KF is always document-authoritative. For a temporary target, the logical projection
    // is authoritative only when the snapshot belongs to the current author time; otherwise the
    // presentation port remains the safe fallback for parent transforms and stale seek handoffs.
    authorFramePx = rootWidth === null || logicalFrame === null ? null : logicalFrameToPx(logicalFrame, rootWidth)
    const presentedFrame = authorFramePx === null
      ? null
      : presentedFrameForItem(target.itemId, authorFramePx.rotationOrigin)
    // A tangent item shows the rotation its path tween writes in the state (heading plus the authored
    // offset), around its own pivot; the document keeps the authored offset.
    const orientedRotate = item.rotationMode === 'tangent'
      ? readLogicalNumber(snapshotItemStyle(presentedSnapshotAt(lastKnownTimelineMs), target.itemId).rotate)
      : undefined
    const nextDisplayFrame = authorFramePx === null
      ? null
      : commitCandidate()
        ?? presentedFrame
        ?? (orientedRotate === undefined ? authorFramePx : { ...authorFramePx, rotate: orientedRotate })
    displayFramePx = nextDisplayFrame === null
      ? null
      : { ...nextDisplayFrame, rotate: normalizeAngleDegrees(nextDisplayFrame.rotate ?? 0) }
    session.send({ type: 'GESTURE_RESET' })
    /** The file of a media item, when the host can tell it. */
    function mediaFileOf(sceneNow: EditorScene, itemNow: Item): { mediaFile: ItemMediaFile } | Record<string, never> {
      const mediaId = itemNow.contentId === null ? undefined : sceneNow.contents[itemNow.contentId]?.mediaId
      const file = mediaId === undefined ? undefined : options.mediaOf?.(mediaId)
      return file === undefined ? {} : { mediaFile: file }
    }
    // What the automatic size makes of the text here: the palette shows it where the size is no longer set.
    const autoText = autoTextItems(scene).find((entry) => entry.item.id === item.id)
    const autoStyle = autoText === undefined || rootWidth === null
      ? undefined
      : autoTextStyleAt(scene, item, autoText.text, targetKeyframeTimeMs ?? lastKnownTimelineMs, { referenceWidthPx: rootWidth }) ?? undefined
    controller.attachItems([
      {
        itemId: target.itemId,
        itemType: target.itemType,
        defaults: {},
        chain: [],
        patch,
        isTemporary: target.isTemporary,
        modifiedProperties: [...modifiedProperties.keys()],
        identity: itemIdentity(item, target.keyframeId, lastKnownTimelineMs),
        pose: poseEditState(scene, item, target),
        ...mediaFileOf(scene, item),
        ...(autoStyle === undefined ? {} : { autoStyle }),
      },
    ])
    syncMotionOverlay()
  }

  const unsubscribeDecorChange = controller.onDecorChange((entries) => {
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (!scene) return
    const target = resolveTarget(scene, selection, lastKnownTimelineMs)
    if (!target) return
    const entry = entries.find((e) => e.itemId === target.itemId)
    if (!entry) return
    // Selection Frame edits use the pose channel. Keep their sparse registry and live preview,
    // but do not arm the generic Decor-KF flush; `commitSelectionFrameDrop` captures the affine
    // pose synchronously on pointer release. A palette edit already pending before the gesture is
    // left intact so the pose commit can merge its sparse decoration patch.
    const isFramePoseGesture = gesture() !== null

    const editKey = editRegistryKey(target.itemId, lastKnownTimelineMs)
    const currentState = editRegistry().get(editKey)
    const base = currentState?.base ?? resolveDecorEditBase(scene, target, lastKnownTimelineMs)
    const modifications = setDecorEditState(entry.itemId, lastKnownTimelineMs, base, entry.patch, target.isTemporary)
    const sparsePatch = modificationsToDecorPatch(modifications)

    if (modifications.size === 0) {
      session.send({ type: 'PENDING_DISCARDED', temporary: target.isTemporary })
      clearSnapshotPreview()
      session.send({ type: 'DECOR_PREVIEWED', accepted: true })
      return
    }

    // A temporary target is previewed through the runtime snapshot and kept in the open registry;
    // its sparse patch is committed as one new KF at the phase boundary. No interpolated value is
    // copied into the candidate merely because it was visible in the palette.
    const rootWidth = sceneRootWidthPx()
    const authorBase = gesture()?.baseAuthorFrame
      ?? (displayFramePx !== null && target.isTemporary && targetUsesTangent(scene, target, gestureContext())
        ? authorFrameForGesture(displayFramePx, authoredRotationAtGestureStart(scene, target, displayFramePx, gestureContext()))
        : authorFramePx)
    const authorPatch = rootWidth === null || authorBase === null
      ? null
      : mergePatch({ offset: frameToOffsetPatch(authorBase, rootWidth) }, sparsePatch)
    const logicalCandidate = authorPatch === null ? null : readLogicalFrame(null, entry.itemId, authorPatch)
    const authorCandidate = rootWidth === null || logicalCandidate === null
      ? null
      : logicalFrameToPx(logicalCandidate, rootWidth)
    const displayedCandidate = authorCandidate === null || rootWidth === null
      ? displayFramePx
      : displayFrameForAuthorFrame(scene, target, authorCandidate, gestureContext())
    const previewAccepted = previewPatch(entry.itemId, sparsePatch, target.isTemporary, displayedCandidate)
    session.send({ type: 'DECOR_PREVIEWED', accepted: previewAccepted })
    if (previewAccepted && rootWidth !== null) {
      if (!isFramePoseGesture && rootWidth !== null && authorCandidate !== null && displayedCandidate !== null) {
        setAuthorFrame(authorCandidate, rootWidth)
        displayFramePx = presentedFrameForItem(entry.itemId, displayedCandidate.rotationOrigin) ?? displayedCandidate
      }
      if (!isFramePoseGesture) syncMotionOverlay()
    }
    if (target.isTemporary) {
      if (!isFramePoseGesture) {
        session.send({ type: 'TEMPORARY_EDIT_PENDING', edit: { itemId: entry.itemId, timeMs: lastKnownTimelineMs } })
        // The explicit control-end signal commits this temporary edit; movement creation is
        // handled by `commitMotionDrop`, which materializes a pose KF on pointer release.
      }
      return
    }
    if (target.writeDecorId === null) return

    // Exact targets also stay sparse until the host phase boundary. Existing target siblings are
    // materialized only by `buildDecorCommands`, so a partial nested offset never erases a value
    // authored earlier on the same Decor.
    const commands = buildDecorCommands(
      scene,
      target,
      materializeZoneFillStyle(resolveDocumentDecorBase(scene, target, lastKnownTimelineMs), sparsePatch),
    )
    if (!isFramePoseGesture && commands.length > 0) {
      session.send({ type: 'EXACT_EDIT_PENDING', commands })
    }
  })

  const unsubscribeInteractionEnd = controller.onInteractionEnd(() => {
    flushNow()
  })

  // The pose tab asks to stop the item moving: the document writes it, by the facade, in one Undo step.
  const unsubscribeRemoveTrajectoryRequest = controller.onRemoveTrajectoryRequest(() => {
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    const itemId = scene === null ? undefined : resolveTarget(scene, selection, lastKnownTimelineMs)?.itemId
    if (itemId !== undefined) actions.removeTrajectory(itemId)
  })

  const unsubscribeZonePlacementRequest = controller.onZonePlacementRequest((useZone) => {
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    const target = scene === null ? null : resolveTarget(scene, selection, lastKnownTimelineMs)
    const item = scene?.items.find((candidate) => candidate.id === target?.itemId)
    if (scene === null || target === null || item === undefined) return
    const documentBase = resolveDocumentDecorBase(scene, target, lastKnownTimelineMs)
    const currentPatch = controller.getPatches().find((entry) => entry.itemId === item.id)?.patch ?? documentBase
    const effective = mergePatch(documentBase, currentPatch)
    const zoneId = effective.zoneId
    const zone = typeof zoneId === 'string' ? scene.zones[zoneId] : undefined
    if (zone === undefined || zone.capsuleId !== item.parentId) return

    if (useZone) {
      if (!hasExplicitPlacementGeometry(effective.offset)) return
      const style = missingZoneFillStyle(documentBase.style, documentBase.custom)
      controller.applyPatch({
        offset: clearOffsetPlacementGeometry(effective.offset),
        ...(Object.keys(style).length === 0 ? {} : { style }),
      })
      return
    }

    if (hasExplicitPlacementGeometry(effective.offset)) return
    const rootWidth = sceneRootWidthPx()
    if (rootWidth === null) return
    const frame = displayFramePx ?? (() => {
      const logicalFrame = readPresentedLogicalFrame(
        item.id,
        rootWidth,
        authorFramePx?.rotationOrigin,
      )
      return logicalFrame === null ? null : logicalFrameToPx(logicalFrame, rootWidth)
    })()
    if (frame === null) return
    controller.applyPatch({ offset: frameToOffsetPatch(frame, rootWidth) })
  })

  const unsubscribeCommitted = machine.on('sceneCommitted', ({ scene, selection }) => {
    ensureMounted()
    const key = selectionKey(selection)
    // Frontière d'édition « sélection » (spec d'intégration) : flush avant de resynchroniser la palette sur la
    // nouvelle cible, quelle que soit l'origine (timeline, clic hors CS, etc.).
    if (key !== lastSelectionKey) {
      flushNow()
      // A deliberate selection (timeline item/KF or ghost) re-establishes its own target. A seek
      // without a selection change must keep following the runtime time instead of the last KF.
      session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    } else if (scene !== lastObservedScene && session.getSnapshot().context.pendingCommands !== null) {
      // Frontière d'édition « mutation documentaire externe » (ex. édition timeline) survenue pendant une phase
      // décor en cours : notre propre flush vide `pendingCommands` AVANT d'émettre son propre
      // commit, donc son écho ne peut jamais retomber dans cette branche (pas de boucle).
      flushNow()
    }
    lastSelectionKey = key
    lastObservedScene = scene
    reconcileConsumedTemporaryDecor(scene)
    syncSelection(scene, selection)
  })
  const unsubscribeLoaded = machine.on('sceneLoaded', ({ scene }) => {
    // Un chargement de document supplante toute phase en cours — rien à committer, rien à préserver.
    // The active segment is derived state; reload it from the new document even when IDs match.
    activeMotion = null
    session.send({ type: 'ABORTED' })
    coordination.snapshot.clear()
    session.send({ type: 'PREVIEW_CLEARED' })
    session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    session.send({ type: 'PRESENTATION_SETTLED' })
    ensureMounted()
    const selection = machine.getSnapshot().context.selection
    syncSelection(scene, selection)
    lastObservedScene = scene
    lastSelectionKey = selectionKey(selection)
  })
  const unsubscribeReverted = machine.on('sceneReverted', ({ scene }) => {
    session.send({ type: 'REVERTED' })
    coordination.snapshot.clear()
    session.send({ type: 'PREVIEW_CLEARED' })
    session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    session.send({ type: 'PRESENTATION_SETTLED' })
    const selection = machine.getSnapshot().context.selection
    syncSelection(scene, selection)
  })
  // Frontière d'édition « seek » : flush immédiat (le rebuild qui suit rejoue la position demandée).
  // Resynchronise aussi la palette après coup — l'alignement kf/décor temporaire dépend de
  // `lastKnownTimelineMs` (`specs/editor-v2-integration-spec.md`) ; sans ce resync explicite,
  // un seek qui ne flush rien (rien en attente) laisserait la palette affichant l'instant précédent.
  const unsubscribeSeek = machine.on('seek', ({ timelineMs }) => {
    lastKnownTimelineMs = timelineMs
    session.send({ type: 'PRESENTATION_SETTLED' })
    // The controller intentionally retains the last explicit KF until scrub release. The visual
    // CS must nevertheless follow the time being sought, including when that selection is stale.
    session.send({ type: 'PROJECTION_FOLLOWS_TIME' })
    flushNow()
    // A temporary snapshot belongs to the old presented time. Keep its coordination candidate
    // for a possible return to that time, but clear the runtime preview before the asynchronous
    // seek so it cannot paint the old edit over the new base frame.
    if (previewActive()) {
      clearSnapshotPreview()
    }
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene) syncSelection(scene, selection)
  })
  /**
   * `'seek'` ci-dessus est émis à la DEMANDE (synchrone), avant que `telco.seek()` (asynchrone,
   * `scene-player-bridge.ts`) n'ait réellement appliqué la position au runtime — le
   * `syncSelection` immédiat ci-dessus capture donc systématiquement l'état D'AVANT le seek pour
   * tout champ lu dans le snapshot temporaire. Bug constaté en direct : la couleur d'un décor
   * temporaire restait figée sur le keyframe précédent pendant qu'un scrub répété faisait
   * progresser la position. Le CS, lui, est resynchronisé depuis `instance.presentation` au même
   * rendez-vous de fin ; `'seekApplied'` referme aussi l'écart de palette sans nouvel appel
   * `telco.seek()`.
   */
  const unsubscribeSeekApplied = machine.on('seekApplied', () => {
    // Under a gesture, the only presentation is the instance published for it (the held variant,
    // P1): the gesture's current preview is given to it again, the projection stays the gesture's.
    const patches = session.getSnapshot().context.previewPatches
    if (gesture() !== null) {
      if (patches !== null) coordination.snapshot.set(patches)
      return
    }
    if (awaitingPresentation()) {
      session.send({ type: 'PRESENTATION_SETTLED' })
      // The contribution belonged to the old instance, which the rebuild has now discarded.
      clearSnapshotPreview(false)
    }
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene) syncSelection(scene, selection)
  })
  // Frontière d'édition « lancement de lecture » : flush immédiat AVANT `telco.play()` (`PLAY_REQUEST`, `types.ts`) —
  // sans ça une édition tout juste faite peut rester en attente pendant tout le play qui suit.
  const unsubscribeFlushPending = machine.on('flushPending', () => flushNow())

  /**
   * État `playing` — aucune écriture de
   * preview live pendant que `isPlaying === true`. Le pont `scenePlayer` conserve l'instance pour
   * un simple Play/Seek et réapplique la pose runtime avant de jouer ; le gel empêche donc la
   * palette de réinjecter une preview périmée pendant ce handoff.
   * `mountHandle.setPreviewSuspended` — pas `controller.detach()` — préserve le panneau actif à
   * travers un cycle play→pause : un détachement suivi d'un rattachement le réinitialise
   * (`decor-editor/machine.ts`), ce que ce chantier ne veut pas faire pour un simple play/pause.
   * `syncSelection` à la sortie : la resynchronisation se fait sur le node dont la pose a déjà été
   * réappliquée par le runtime, `setPreviewSuspended(false)` déclenche alors une seule écriture,
   * déjà à jour.
   */
  const unsubscribePlaybackActive = machine.on('playbackActiveChanged', ({ active }) => {
    if (active) {
      mountHandle?.setPreviewSuspended(true)
      capsuleDefinitionEditor?.setDisabled(true)
      selectionFrame?.setSuspended(true)
      blockMoveControl?.setValue(null)
      imageFramingControl?.render(null)
      motionOverlay?.setSuspended(true)
      zones.syncVisibility()
      return
    }
    ensureMounted()
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene) syncSelection(scene, selection)
    mountHandle?.setPreviewSuspended(false)
    const authoringMode = machine.getSnapshot().context.authoringMode
    motionOverlay?.setSuspended(authoringMode === 'zone' || activeCreationMode() !== null)
    syncControlSurfaces(motionGeometry.get().selection?.geometry.frame ?? null)
  })
  const unsubscribePlaybackReconciled = coordination.onPlaybackReconciled((timelineMs) => {
    lastKnownTimelineMs = timelineMs
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene) syncSelection(scene, selection)
  })

  const unsubscribeCreationMode = machine.on('creationModeChanged', ({ mode }) => {
    selectionFrame?.setCreationMode(mode === null ? null : selectionModeFor())
    zones.syncVisibility()
    syncControlSurfaces(motionGeometry.get().selection?.geometry.frame ?? null)
    motionOverlay?.setSuspended(playbackActive() || mode !== null || machine.getSnapshot().context.authoringMode === 'zone')
    if (mode === null) {
      const current = machine.getSnapshot().context
      const scene = editedSceneOf(current)
      const { selection } = current
      if (scene) syncSelection(scene, selection)
    }
  })

  const unsubscribeSceneHost = coordination.onSceneHostChange((host) => {
    if (host === null) {
      unmountSelectionFrame()
      return
    }
    mountSelectionFrame(host)
    const current = machine.getSnapshot().context
    const scene = editedSceneOf(current)
    const { selection } = current
    if (scene) syncSelection(scene, selection)
  })

  ensureMounted()
  const initial = machine.getSnapshot().context
  const initialScene = editedSceneOf(initial)
  if (initialScene) syncSelection(initialScene, initial.selection)
  lastObservedScene = initialScene
  lastSelectionKey = selectionKey(initial.selection)

  return {
    setInspectorPanel(panel): void {
      inspectorPanel = panel
      zones.syncVisibility()
    },
    destroy(): void {
      document.removeEventListener('keydown', onKeyDown, { capture: true })
      unsubscribeSeek.unsubscribe()
      unsubscribeSeekApplied.unsubscribe()
      unsubscribeFlushPending.unsubscribe()
      unsubscribePlaybackActive.unsubscribe()
      unsubscribeCreationMode.unsubscribe()
      unsubscribePlaybackReconciled()
      unsubscribeCommitted.unsubscribe()
      unsubscribeLoaded.unsubscribe()
      unsubscribeReverted.unsubscribe()
      unsubscribeSceneHost()
      unsubscribeDecorChange()
      unsubscribeInteractionEnd()
      unsubscribeZonePlacementRequest()
      unsubscribeRemoveTrajectoryRequest()
      // One teardown path for everything mounted on the scene host, zone editor and tool state included.
      unmountSelectionFrame()
      mountHandle?.destroy()
      capsuleDefinitionEditor?.destroy()
      container.replaceChildren()
      // A gesture cut short by the teardown still ends the controller's `editing` phase. The
      // session itself belongs to the coordination.
      session.send({ type: 'GESTURE_END' })
      unsubscribeGestureStarted.unsubscribe()
      unsubscribeGestureEnded.unsubscribe()
      controller.destroy()
    },
  }
}

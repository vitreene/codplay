import type { Actor } from 'xstate'
import { SequenceEditorController } from '../../sequence-editor/controller'
import { mountSequenceEditor } from '../../sequence-editor/mount'
import { resolveKeyframeAlignment } from './decor-edit/decor-target'
import { resolveKeyframeInsertionPatch } from './decor-edit/decor-patches'
import { patchToDecorArgs } from '../../decor-editor/patch-to-decor-args'
import { insertsPoseAt, resolvePoseInsertion } from './keyframe-insertion/pose-insertion'
import { resolvePathMerge } from './keyframe-insertion/path-merge'
import type { CutCapture } from '../../segment-model/segment-values'
import { captureFreePoses } from './capsule-exit/capture-free-poses'
import type { controllerMachine } from '../controller/controller-machine'
import type { EditorScene, Item } from '../commands/types'
import type { Command } from '../controller/types'
import type { BridgeHandle } from './types'
import { createId } from '../commands/ids'
import type { EditorCoordinationBridge, EditorDecorPreviewCandidate } from './editor-coordination-bridge'
import { isSameAuthorTime } from '../config/author-time'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import { editedSceneOf } from '../controller/edited-scene'
import type { MediaCatalogue } from '../media/media-catalogue'
import { createMasterDrop } from '../media/master-drop/master-drop'

/**
 * Pont `sequenceEditor` — `specs/editor-v2-integration-spec.md`. Module de câblage
 * impératif, pas un acteur XState : le contrôleur n'a plus d'état propre à réconcilier (architecture
 * par émission), donc rien qu'un `invoke`/`fromCallback` apporterait ici. Créé une fois que son
 * conteneur DOM existe, détruit uniquement au démontage complet de l'app.
 */
export function createSequenceEditorBridge(
  container: HTMLElement,
  machine: Actor<typeof controllerMachine>,
  coordination: EditorCoordinationBridge,
  actions: EditorActionsFacade,
  catalogue: MediaCatalogue,
): BridgeHandle {
  const controller = new SequenceEditorController(editedSceneOf(machine.getSnapshot().context) ?? undefined)
  coordination.attachSequenceEditor(controller)
  const handle = mountSequenceEditor(container, controller, {
    transport: coordination.transport,
    onPlayheadChange: (timeMs) => coordination.requestSeek(timeMs),
    onPlayheadRelease: (timeMs) => coordination.requestSeekRelease(timeMs),
    masterDrop: createMasterDrop({ controller: machine, actions, catalogue }),
    // Escape stops only when the app has nothing to cancel with it: no gesture, creation or selection.
    escapeStops: () => {
      const snapshot = machine.getSnapshot()
      return (snapshot.matches('idle') || snapshot.matches('playing')) && snapshot.context.selection.itemIds.length === 0
    },
  })

  // The timeline draws the waveform of each master sound, read once from the analysis attached to its media.
  let destroyed = false
  const requestedWaveforms = new Set<string>()
  /** Asks the catalogue for the analysis of every sound laid on the master track that the timeline does not hold yet. */
  function loadMasterWaveforms(scene: EditorScene): void {
    for (const { mediaId } of scene.masterTrack?.ranges ?? []) {
      if (requestedWaveforms.has(mediaId)) continue
      requestedWaveforms.add(mediaId)
      void catalogue.getAnalysis(mediaId).then((analysis) => {
        if (analysis === null) requestedWaveforms.delete(mediaId)
        else if (!destroyed) controller.setWaveform(mediaId, analysis.waveform)
      })
    }
  }
  const initialScene = editedSceneOf(machine.getSnapshot().context)
  if (initialScene !== null) loadMasterWaveforms(initialScene)

  type KeyframeCapture = {
    itemId: string
    keyframeId: string
    candidate: EditorDecorPreviewCandidate | null
    persisted: boolean
  }

  let lastCommittedScene = editedSceneOf(machine.getSnapshot().context)
  const session = coordination.editSession

  /** True when the player reports a ready logical frame at the author's insertion time. */
  function snapshotIsPresentedAt(timeMs: number): boolean {
    const progress = coordination.transport.getProgress()
    const snapshot = coordination.snapshot.get()
    return progress !== null
      && isSameAuthorTime(progress.timelineMs, timeMs)
      && snapshot !== null
      // `snapshot.timeMs` and `progress.playerTimeMs` share the player reference (the latter is
      // deliberately kept on the facade result); this check also rejects a stale snapshot whose
      // author progress happened to be updated first.
      && isSameAuthorTime(snapshot.timeMs, progress.playerTimeMs)
  }

  /** Drops deferred keyframe commands and their preview candidates at a history/document boundary. */
  function discardPendingSnapshotCaptures(): void {
    session.send({ type: 'CAPTURES_DISCARDED' })
  }

  /** Sends one command batch after enriching any keyframe insertion from the presented state. */
  function dispatchCommands(commands: Command[]): void {
    const captures: KeyframeCapture[] = []
    const enrichedCommands = commands.flatMap((command) => enrichIfKeyframeCreation(enrichIfKeyframeDeletion(enrichIfCapsuleExit(command)), captures))
    actions.runTransaction(enrichedCommands)

    // A document transaction supersedes the live preview. The candidate is cleared only after it
    // has been consumed, and a captured keyframe is selected explicitly so a raw seek such as
    // 2487.5 ms cannot leave the newly created 2500 ms keyframe in the temporary route.
    coordination.snapshot.clear()
    for (const capture of captures) {
      if (capture.candidate !== null) coordination.decorPreview.clear(capture.itemId, capture.candidate.timeMs)
    }
    const firstCaptured = captures.find((capture) => capture.persisted)
    if (firstCaptured) controller.selectKeyframe(firstCaptured.itemId, firstCaptured.keyframeId)
  }

  const unsubscribeCommand = controller.onCommand((commands) => {
    // A double-click first emits a seek from the timeline's pointerdown, then emits the keyframe
    // command. The seek is asynchronous; never photograph the previous frame in that window.
    // The no-player/unit-test path remains synchronous because there is no presented progress to
    // wait for and therefore no interpolated runtime state that could be captured incorrectly.
    if (commands.length === 1) {
      const command = commands[0]!
      const progress = coordination.transport.getProgress()
      if (keyframeNeedsPresentedSnapshot(command) && progress !== null && !snapshotIsPresentedAt(command.args.timeMs)) {
        session.send({ type: 'CAPTURE_DEFERRED', capture: { commands, timeMs: command.args.timeMs } })
        return
      }
    }
    dispatchCommands(commands)
  })

  /** Adds to the removal of a keyframe of the trajectory the arc its two segments merge into. */
  function enrichIfKeyframeDeletion(command: Command): Command {
    if (command.name !== 'deleteKeyframe') return command
    const host = coordination.getSceneHost()
    const scene = editedSceneOf(machine.getSnapshot().context)
    const item = scene?.items.find((candidate) => candidate.id === command.args.itemId)
    // The root frame is the one element whose box may be measured directly.
    const rootWidthPx = host?.getBoundingClientRect().width ?? 0
    if (host === null || !scene || !item || !(rootWidthPx > 0)) return command
    const captured = resolvePathMerge(scene, item, command.args.keyframeId, rootWidthPx)
    return captured === null ? command : { ...command, args: { ...command.args, captured } }
  }

  /** Adds to a move towards the root the frames that keep the item looking the same there. */
  function enrichIfCapsuleExit(command: Command): Command {
    if (command.name !== 'attachItem' || command.args.parentId !== null) return command
    const host = coordination.getSceneHost()
    const scene = editedSceneOf(machine.getSnapshot().context)
    const item = scene?.items.find((candidate) => candidate.id === command.args.itemId)
    if (host === null || !scene || !item) return command
    const freePoses = captureFreePoses(host, scene, item)
    return freePoses === null ? command : { ...command, args: { ...command.args, freePoses } }
  }

  /**
   * What a keyframe added between two poses of the item cuts: the pose it presents at `timeMs` and
   * the cut of its path; null without a presented frame (no player, no scene host).
   */
  function presentedPoseInsertion(scene: EditorScene, item: Item, timeMs: number): CutCapture | null {
    const snapshot = coordination.snapshot.get()
    const host = coordination.getSceneHost()
    // The root frame is the one element whose box may be measured directly.
    const rootWidthPx = host?.getBoundingClientRect().width ?? 0
    if (snapshot === null || host === null || !(rootWidthPx > 0)) return null
    return resolvePoseInsertion({
      scene,
      item,
      timeMs,
      snapshot,
      rootWidthPx,
    })
  }

  /**
   * `KEYFRAME.ADD` (`sequence-editor/machine.ts`) est une fonction PURE, sans accès à
   * `snapshot`/`scene` réels — elle ne peut pas calculer l'état interpolé courant elle-même
   * (`specs/decor-style-interpolation-spec.md`). Ce pont, lui, a accès aux deux. Entre deux poses,
   * le keyframe coupe le segment : il capture le présenté et la coupe devient `insertKeyframe`
   * (`SegmentOperations.cut`), avec le candidat d'édition en attente. Ailleurs, il enrichit
   * `createNamedKeyframe` d'un `setDecor` séparé quand la map de propriétés modifiées fournit un
   * candidat ; sans candidat, l'insertion conserve le décor adjacent.
   */
  function enrichIfKeyframeCreation(command: Command, captures: KeyframeCapture[]): Command[] {
    if (command.name !== 'createNamedKeyframe') return [command]
    const { itemId, timeMs, keyframeId } = command.args
    const scene = editedSceneOf(machine.getSnapshot().context)
    const item = scene?.items.find((i) => i.id === itemId)
    if (!scene || !item) return [command]
    // Between two of its poses an item keeps where it is: the keyframe freezes that pose (a block included).
    const insertion = presentedPoseInsertion(scene, item, timeMs)
    if (item.type === 'bloc' && insertion === null) return [command]
    const content = item.contentId ? scene.contents[item.contentId] : undefined
    const candidate = coordination.decorPreview.getForKeyframe(itemId, timeMs)
    // An edit waiting on the keyframe (sparse, user-made) takes precedence over the frozen pose.
    const edited = item.type === 'bloc' ? null : resolveKeyframeInsertionPatch(scene, item, timeMs, content, candidate?.patch)
    // Le décor adjacent proposé par la machine n'est pas partagé : le keyframe reçoit un décor neuf.
    const decorId = createId('decor')
    if (insertion !== null) {
      captures.push({ itemId, keyframeId, candidate, persisted: true })
      return [{
        name: 'insertKeyframe',
        args: {
          itemId,
          keyframe: { kind: 'new', keyframeId, decorId, timeMs },
          captured: insertion,
          ...(edited === null ? {} : { edits: edited }),
        },
      }]
    }
    if (edited === null) {
      captures.push({ itemId, keyframeId, candidate, persisted: false })
      return [command]
    }
    // `resolveKeyframeInsertionPatch` ne renvoie un patch non-null que si la map des propriétés
    // modifiées n'est pas vide — au moins un champ diverge donc forcément ici, `patchToDecorArgs`
    // (`touched` sur les mêmes champs) ne peut pas renvoyer `null` pour ce même patch.
    const decorArgs = patchToDecorArgs(edited)
    if (decorArgs === null) {
      captures.push({ itemId, keyframeId, candidate, persisted: false })
      return [command]
    }
    // `createNamedKeyframe` crée le décor neuf et `setDecor` le remplit dans la MÊME transaction.
    captures.push({ itemId, keyframeId, candidate, persisted: true })
    return [
      { ...command, args: { ...command.args, decorId } },
      { name: 'setDecor', args: { decorId, patch: decorArgs } },
    ]
  }

  /** Identifies keyframe insertions carrying a sparse user candidate that needs the target time. */
  function keyframeNeedsPresentedSnapshot(command: Command): command is Extract<Command, { name: 'createNamedKeyframe' }> {
    if (command.name !== 'createNamedKeyframe') return false
    const scene = editedSceneOf(machine.getSnapshot().context)
    const item = scene?.items.find((candidate) => candidate.id === command.args.itemId)
    if (item === undefined) return false
    // The pose to freeze is the one presented at the keyframe's time: wait for the seek.
    return coordination.getSceneHost() !== null && insertsPoseAt(scene!, item, command.args.timeMs)
      || item.type !== 'bloc'
      && resolveKeyframeAlignment(item, command.args.timeMs).kind === 'between'
      && coordination.decorPreview.getForKeyframe(command.args.itemId, command.args.timeMs) !== null
  }

  // Deferred keyframe captures (M6): the session asks for their time, then hands each one back
  // once the player presents it; the commit it makes does not discard the others.
  const unsubscribeCaptureSeek = session.on('captureSeekRequested', ({ timeMs }) => coordination.requestSeek(timeMs))
  const unsubscribeCaptureReady = session.on('captureReady', ({ capture }) => {
    dispatchCommands([...capture.commands])
    session.send({ type: 'CAPTURE_DISPATCHED' })
  })
  const unsubscribeSeekApplied = coordination.onSeekApplied(() => {
    const pending = session.getSnapshot().context.captures[0]
    if (pending !== undefined && snapshotIsPresentedAt(pending.timeMs)) session.send({ type: 'CAPTURE_PRESENTED' })
  })

  const unsubscribeSelection = controller.onSelectionRequest((itemIds, keyframeId) => {
    actions.selectItem(itemIds, keyframeId)
  })
  // A keyframe drag or a range drawing is an editing gesture: the controller leaves reading meanwhile.
  const unsubscribeEditGesture = controller.onEditGesture((active) => {
    if (active) actions.beginAuthorGesture()
    else actions.endAuthorGesture()
  })
  const unsubscribeHistoryBoundary = machine.on('historyBoundary', () => discardPendingSnapshotCaptures())
  // The timeline shows the story the author edits: a document with a single root, never the whole document.
  const unsubscribeCommitted = machine.on('sceneCommitted', ({ selection }) => {
    const scene = editedSceneOf(machine.getSnapshot().context)
    if (scene === null) return
    if (scene !== lastCommittedScene) {
      lastCommittedScene = scene
      discardPendingSnapshotCaptures()
    }
    controller.syncFromCenter(scene, { itemIds: selection.itemIds, keyframeId: selection.keyframeId })
    loadMasterWaveforms(scene)
  })
  const unsubscribeLoaded = machine.on('sceneLoaded', () => {
    const scene = editedSceneOf(machine.getSnapshot().context)
    if (scene === null) return
    lastCommittedScene = scene
    discardPendingSnapshotCaptures()
    controller.deserialize(scene)
    loadMasterWaveforms(scene)
  })

  return {
    destroy(): void {
      destroyed = true
      unsubscribeHistoryBoundary.unsubscribe()
      unsubscribeCommitted.unsubscribe()
      unsubscribeLoaded.unsubscribe()
      unsubscribeCommand()
      unsubscribeSeekApplied()
      unsubscribeCaptureSeek.unsubscribe()
      unsubscribeCaptureReady.unsubscribe()
      discardPendingSnapshotCaptures()
      unsubscribeSelection()
      unsubscribeEditGesture()
      handle.destroy()
      controller.destroy()
    },
  }
}

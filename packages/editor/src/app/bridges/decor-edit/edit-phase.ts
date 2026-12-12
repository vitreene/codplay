import { isSameAuthorTime } from '../../config/author-time'
import type { CodPlaySnapshot } from 'codplay'
import type { EditorScene, Item } from '../../commands/types'
import type { Target } from './decor-target'
import type { DecorPatch } from '../../../decor-editor/types'
import { resolveDocumentDecorBase, resolveTemporaryPatch, resolveTemporaryOffset } from './decor-patches'
import { mergePatch } from '../../../decor-editor/merge'
import type { DecorModificationMap } from '../../../decor-editor/modified-properties'
import { collectDecorModifications, modificationsToDecorPatch } from '../../../decor-editor/modified-properties'
import { editRegistryKey } from './decor-edit-session-machine'
import type { DecorEditState, PendingTemporaryEdit } from './decor-edit-session-machine'
import type { Command } from '../../controller/types'
import { resolveDecorationKeyframeAlignment } from './decor-target'
import { inheritedBoundAt } from '../../../scene-bounds/scene-bounds'
import { patchToDecorArgs } from '../../../decor-editor/patch-to-decor-args'
import { patchToContentArgs, keyframeCreationAt } from './decor-commands'
import type { CuttingKeyframe } from '../../../segment-model/segment-operations'
import type { DecorBridgeContext } from './bridge-context'

/** The edit phase of the Decor bridge: the sparse registry of edits, the temporary edit waiting for a keyframe, the runtime preview, and the boundaries that commit or abandon them. */
export class EditPhase {
  private readonly ctx: DecorBridgeContext
  private readonly overlays: DecorBridgeContext['overlays']
  private readonly session: DecorBridgeContext['session']
  private readonly coordination: DecorBridgeContext['coordination']
  private readonly actions: DecorBridgeContext['actions']
  private readonly projection: DecorBridgeContext['projection']
  private readonly controller: DecorBridgeContext['controller']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.overlays = ctx.overlays
    this.session = ctx.session
    this.coordination = ctx.coordination
    this.actions = ctx.actions
    this.projection = ctx.projection
    this.controller = ctx.controller
  }

  /** Whether the pending temporary edit belongs to this item at the current author time. */
  temporaryEditPendingAt(itemId: string | undefined): boolean {
    const pending = this.session.getSnapshot().context.pendingTemporary
    return pending !== null && pending.itemId === itemId && isSameAuthorTime(pending.timeMs, this.ctx.authorTimeMs)
  }

  /** Returns the snapshot only when it belongs to the author time currently being projected. */
  presentedSnapshotAt(timeMs: number): CodPlaySnapshot | null {
    const snapshot = this.coordination.snapshot.get()
    if (snapshot === null) return null
    const progress = this.coordination.transport.getProgress()
    if (progress !== null && !isSameAuthorTime(progress.timelineMs, timeMs)) return null
    if (progress !== null && !isSameAuthorTime(snapshot.timeMs, progress.playerTimeMs)) return null
    return snapshot
  }

  /**
   * Immutable base of one current Decor edit: the persisted cascade, overlaid with the state the
   * player presents at `timeMs`; a temporary target also takes its interpolated pose from it.
   */
  resolveDecorEditBase(scene: EditorScene, target: Target, timeMs: number): DecorPatch {
    const documentBase = resolveDocumentDecorBase(scene, target, timeMs)
    const snapshot = this.presentedSnapshotAt(timeMs)
    const presented = mergePatch(documentBase, resolveTemporaryPatch(snapshot, target.itemId))
    return target.isTemporary
      ? mergePatch(presented, resolveTemporaryOffset(snapshot, target.itemId, documentBase))
      : presented
  }

  /**
   * Updates the rendering projection and the sparse registry for the active Decor target; a temporary
   * entry is also the Decor candidate of its time for the timeline (M6b).
   */
  setDecorEditState(itemId: string, timeMs: number, base: DecorPatch, current: DecorPatch, temporary: boolean): DecorModificationMap {
    const modifications = collectDecorModifications(base, current)
    this.session.send({ type: 'REGISTRY_SET', key: editRegistryKey(itemId, timeMs), state: modifications.size === 0 ? null : { base, modifications, temporary } })
    this.controller.setModifiedProperties(itemId, [...modifications.keys()])
    return modifications
  }

  /** Removes one temporary edit state, and so its candidate, after a commit or cancellation. */
  clearDecorEditState(itemId: string, timeMs: number): void {
    this.session.send({ type: 'TEMPORARY_CLEARED', itemId, timeMs })
  }

  /** Builds the sparse document transaction for a Decor edit made between two real keyframes. */
  buildTemporaryDecorCommit(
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
  keyframeInsertion(scene: EditorScene, item: Item, target: Target, keyframe: CuttingKeyframe, edits: DecorPatch): Command[] {
    const contentArgs = patchToContentArgs(edits, item.contentId === null ? undefined : scene.contents[item.contentId], target.itemType)
    return [
      { name: 'insertKeyframe', args: { itemId: item.id, keyframe, captured: { pose: {} }, edits } },
      ...(contentArgs === null ? [] : [{ name: 'assignContent' as const, args: { itemId: item.id, content: contentArgs } }]),
    ]
  }

  /** Commits a temporary Decor edit as one sparse keyframe, if it still has a target. */
  commitTemporaryDecor(pending: PendingTemporaryEdit, state: DecorEditState | undefined): void {
    const scene = this.ctx.document().scene
    if (scene === null) return
    const transaction = this.buildTemporaryDecorCommit(scene, pending.itemId, pending.timeMs, state)
    if (transaction === null) return
    this.retainSnapshotPreviewUntilPresentation()
    this.actions.commitDecorEdit(transaction.commands)
  }

  /** Drops temporary registry entries already consumed by an external timeline keyframe insertion. */
  reconcileConsumedTemporaryDecor(scene: EditorScene): void {
    const pending = this.session.getSnapshot().context.pendingTemporary
    if (pending === null) return
    const item = scene.items.find(candidate => candidate.id === pending.itemId)
    if (item?.keyframes.some(keyframe => isSameAuthorTime(keyframe.timeMs, pending.timeMs))) {
      this.clearDecorEditState(pending.itemId, pending.timeMs)
    }
  }

  /**
   * Commits the pending Decor transaction only after an active Selection Frame gesture has ended;
   * the gesture's own completion signal will call this again once its pointer session is released.
   */
  flushNow(): void {
    if (this.overlays.selectionFrame?.isGestureActive()) return
    const { pendingCommands: commands, pendingTemporary, registry } = this.session.getSnapshot().context
    const temporaryState = pendingTemporary === null
      ? undefined
      : registry.get(editRegistryKey(pendingTemporary.itemId, pendingTemporary.timeMs))
    // Taken before any commit: each commit re-enters this bridge through `sceneCommitted`.
    this.session.send({ type: 'FLUSHED' })
    if (commands !== null && commands.length > 0) {
      this.retainSnapshotPreviewUntilPresentation()
      this.actions.commitDecorEdit([...commands])
    }
    if (pendingTemporary !== null) this.commitTemporaryDecor(pendingTemporary, temporaryState)
  }

  /** Clears the live snapshot and its target metadata as one phase operation. */
  clearSnapshotPreview(clearRuntime = true): void {
    if (clearRuntime && this.session.getSnapshot().context.previewActive) this.coordination.snapshot.clear()
    this.session.send({ type: 'PREVIEW_CLEARED' })
  }

  /** Keeps the accepted display pose until the committed scene replaces the old player. */
  retainSnapshotPreviewUntilPresentation(): void {
    this.session.send({ type: 'COMMIT_SENT', fallback: this.projection.displayFrame })
  }

  /** Échap — abandon de phase (§Étape B.6) : jette l'écart en attente sans committer, puis force le pont `scenePlayer` à rejouer le document inchangé pour effacer la preview live devenue périmée. */
  abortPhase(): void {
    const { pendingCommands, pendingTemporary, registry } = this.session.getSnapshot().context
    const hadPendingCommands = pendingCommands !== null
    const hadPreview = this.session.getSnapshot().context.previewActive
    const hadTemporaryEdit = pendingTemporary !== null || registry.size > 0
    this.session.send({ type: 'ABORTED' })
    if (hadPreview) {
      this.clearSnapshotPreview()
    }
    if (hadPendingCommands || hadPreview || hadTemporaryEdit) this.actions.abortDecorEdit()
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
  onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return
    if (this.ctx.overlays.selectionFrame?.isGestureActive()) {
      event.preventDefault()
      event.stopImmediatePropagation()
      this.session.send({ type: 'GESTURE_ESCAPE' })
      const restoredFrame = this.session.getSnapshot().context.gesture?.basePx ?? this.ctx.projection.displayFrame
      this.ctx.overlays.selectionFrame.setValue(restoredFrame)
    }
    this.abortPhase()
  }

  /**
   * Starts the boundaries the edit phase answers by itself: Escape, captured on the document, and the launch of a
   * playback, which flushes the edit at once, before `telco.play()` (`PLAY_REQUEST`), so that a edit just made does
   * not wait for the whole play that follows. Returns what stops it.
   */
  subscribe(): Array<() => void> {
    const onKeyDown = this.onKeyDown.bind(this)
    document.addEventListener('keydown', onKeyDown, { capture: true })
    const flushPending = this.ctx.machine.on('flushPending', () => this.flushNow())
    return [() => document.removeEventListener('keydown', onKeyDown, { capture: true }), () => flushPending.unsubscribe()]
  }
}

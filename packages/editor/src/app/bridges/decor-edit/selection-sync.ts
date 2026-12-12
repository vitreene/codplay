import { logicalFrameToPx, readLogicalFrame } from './frame-projection'
import { displayFrameForAuthorFrame } from './motion-projection'
import type { EditorScene, Item } from '../../commands/types'
import type { Selection } from '../../controller/types'
import { isItemVisible } from '../../commands/item-visibility/item-visibility'
import type { DecorPatch, ItemMediaFile } from '../../../decor-editor/types'
import type { DecorModificationMap } from '../../../decor-editor/modified-properties'
import { editRegistryKey } from './decor-edit-session-machine'
import { modificationsFromDecorPatch, applyDecorModifications } from '../../../decor-editor/modified-properties'
import { isSameAuthorTime } from '../../config/author-time'
import { resolveKeyframeChannel } from '../../commands/types'
import { resolveEffectivePosePatch, itemPlacedByCapsule } from './decor-patches'
import { readRotationOrigin, readLogicalNumber, snapshotItemStyle } from '../presentation-reading'
import { normalizeAngleDegrees } from '../../../motion-editor/geometry'
import { autoTextItems, autoTextStyleAt } from '../../../builder-v2/auto-text/with-auto-text-styles'
import { itemIdentity } from './item-identity'
import { poseEditState } from './pose-edit-state'
import type { DecorBridgeContext } from './bridge-context'
import type { Target } from './decor-target'

/** What the palette edits for a target: its patch, what the author changed in it, and the temporary candidate that gave it. */
type EditReading = Readonly<{
  patch: DecorPatch
  modifiedProperties: DecorModificationMap
  temporaryCandidate: ReturnType<DecorBridgeContext['coordination']['decorPreview']['getAt']>
}>

/** Synchronises the Decor bridge with the selection: the target and frames of the selected item, the palette, and the tools on the scene, after every commit, seek or resize. */
export class SelectionSync {
  private readonly ctx: DecorBridgeContext
  private readonly controller: DecorBridgeContext['controller']
  private readonly coordination: DecorBridgeContext['coordination']
  private readonly options: DecorBridgeContext['options']
  private readonly session: DecorBridgeContext['session']
  private readonly zones: DecorBridgeContext['zones']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.controller = ctx.controller
    this.coordination = ctx.coordination
    this.options = ctx.options
    this.session = ctx.session
    this.zones = ctx.zones
  }

  /** Applies one coalesced root-resize projection after CodPlay has refreshed its presentation. */
  refreshProjectionAfterResize(): void {
    this.ctx.overlays.resizeFrameRequest = null
    this.session.send({ type: 'RESIZE_PROJECTED' })
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    const { scene, selection } = this.ctx.document()
    if (rootWidth === null || scene === null || this.ctx.overlays.selectionFrame === null) return

    // A pending CS/palette phase is not in the document yet. Keep its logical candidate, but
    // project it through the same width boundary and let trajectory sync reproject both path
    // endpoints around it. Calling syncSelection here would discard that candidate.
    if (this.session.getSnapshot().matches({ edit: 'pending' }) && this.ctx.projection.logicalFrame !== null) {
      const target = this.ctx.target(scene, selection)
      const authorFrame = logicalFrameToPx(this.ctx.projection.logicalFrame, rootWidth)
      // The gesture context reads the author frame: it is taken first, then the frame displayed for it.
      this.ctx.projection.showAuthorFrame(authorFrame)
      this.ctx.projection.showDisplayFrame(target === null ? authorFrame : displayFrameForAuthorFrame(scene, target, authorFrame, this.ctx.projection.gestureContext()))
      this.ctx.trajectory.sync()
      return
    }
    // The runtime observer runs before this deferred callback in the same rendering turn; the
    // presentation port therefore exposes the new scaled item pose when syncSelection reads it.
    this.syncSelection(scene, selection)
  }

  /**
   * Rebuilds the projection of the selected item from the document, the selection and the presentation, then brings
   * the palette and the tools on the scene in step with it.
   */
  syncSelection(scene: EditorScene, selection: Selection): void {
    this.ctx.paletteMount.ensureMounted()
    this.ctx.paletteMount.syncInspectorPanels()
    this.zones.sync(scene, selection)
    const target = this.ctx.target(scene, selection)
    if (!target) {
      this.forgetSelection()
      return
    }
    const itemsById = new Map(scene.items.map(candidate => [candidate.id, candidate]))
    const item = itemsById.get(target.itemId)
    if (item === undefined) return
    const visible = isItemVisible(item, itemsById)
    this.settlePreview(target, visible)
    const reading = this.readEdit(scene, target, visible)
    this.followFrames(scene, item, target, visible, reading)
    this.session.send({ type: 'GESTURE_RESET' })
    this.showInPalette(scene, item, target, reading)
    this.ctx.trajectory.sync()
  }

  /** Nothing is selected: the projection, the pending candidate frame and the palette let go of the previous item. */
  private forgetSelection(): void {
    this.ctx.projection.clear()
    this.session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    this.session.send({ type: 'GESTURE_RESET' })
    this.session.send({ type: 'COMMIT_CANDIDATE', candidate: null })
    this.ctx.trajectory.clear()
    this.controller.detach()
  }

  /** A hidden item has no segment to edit and nothing presented; a document-backed target no longer needs the preview. */
  private settlePreview(target: Target, visible: boolean): void {
    if (!visible) {
      this.ctx.projection.setActiveMotion(null)
      this.session.send({ type: 'PRESENTATION_SETTLED' })
    }
    // A document-backed target no longer needs the temporary snapshot contribution. This also
    // closes the preview left by a temporary edit when a freshly created keyframe is selected.
    if ((!visible || !target.isTemporary) && this.session.getSnapshot().context.previewActive && !this.session.getSnapshot().matches({ presentation: 'awaitingPresentation' })) {
      this.ctx.edit.clearSnapshotPreview()
    }
  }

  /**
   * Reads what the palette edits for this target and keeps the sparse registry of edits in step with it.
   * Un keyframe (explicite ou déduit de l'alignement playhead) se lit en cascade. Un décor temporaire part de la
   * cascade précédente puis superpose l'état logique présenté par snapshot et, le cas échéant, le patch sparse de la
   * map utilisateur. `snapshot.get()` exclut toujours la preview active.
   */
  private readEdit(scene: EditorScene, target: Target, visible: boolean): EditReading {
    const base = this.ctx.edit.resolveDecorEditBase(scene, target, this.ctx.authorTimeMs)
    const editKey = editRegistryKey(target.itemId, this.ctx.authorTimeMs)
    if (!target.isTemporary) {
      this.session.send({ type: 'REGISTRY_SET', key: editKey, state: { base, modifications: new Map() } })
      return { patch: base, modifiedProperties: new Map(), temporaryCandidate: null }
    }
    const temporaryCandidate = this.coordination.decorPreview.getAt(target.itemId, this.ctx.authorTimeMs)
    if (temporaryCandidate === null) {
      this.session.send({ type: 'REGISTRY_SET', key: editKey, state: null })
      this.controller.setModifiedProperties(target.itemId, [])
      return { patch: base, modifiedProperties: new Map(), temporaryCandidate }
    }
    const previousState = this.session.getSnapshot().context.registry.get(editKey)
    const candidateBase = previousState?.base ?? base
    const modifiedProperties = modificationsFromDecorPatch(candidateBase, temporaryCandidate.patch)
    this.session.send({ type: 'REGISTRY_SET', key: editKey, state: { base: candidateBase, modifications: modifiedProperties, temporary: true } })
    this.controller.setModifiedProperties(target.itemId, [...modifiedProperties.keys()])
    // A scene rebuild destroys the runtime preview. Re-apply the accepted candidate only when
    // the player has reached its author time; the request-side `seek` notification is too early.
    const progress = this.coordination.transport.getProgress()
    if (visible && progress !== null && isSameAuthorTime(progress.timelineMs, temporaryCandidate.timeMs)) {
      this.ctx.palette.previewPatch(target.itemId, temporaryCandidate.patch, true, null)
    }
    return { patch: applyDecorModifications(candidateBase, modifiedProperties), modifiedProperties, temporaryCandidate }
  }

  /** The author time of the keyframe the target is, or null for the initial state. */
  private targetKeyframeTimeMs(item: Item, target: Target): number | null {
    return item.keyframes.find((keyframe) => keyframe.id === target.keyframeId)?.timeMs ?? null
  }

  /** Projects the frame of the selected item in its three forms: from the document, the presented snapshot or the presented node. */
  private followFrames(scene: EditorScene, item: Item, target: Target, visible: boolean, { patch, temporaryCandidate }: EditReading): void {
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    const targetKeyframe = target.keyframeId === null
      ? undefined
      : item.keyframes.find((keyframe) => keyframe.id === target.keyframeId)
    const targetKeyframeTimeMs = this.targetKeyframeTimeMs(item, target)
    const targetIsAtTimeline = targetKeyframeTimeMs === null
      || isSameAuthorTime(targetKeyframeTimeMs, this.ctx.authorTimeMs)
    const targetIsDecorOnly = targetKeyframe !== undefined && resolveKeyframeChannel(targetKeyframe) === 'decor'
    // A real KF remains the document target for the trajectory, but an explicit selection can be
    // stale while the author scrubs. In that case the runtime snapshot is also the CS source; this
    // is essential for bordered items because the document endpoint alone would leave the frame on
    // the last visited KF. A decoration-only KF also has no authority over pose at its own time;
    // preserve the player-presented pose after its immediate commit. A temporary target uses the
    // same snapshot unless it already has a live candidate of its own.
    const readsPresentedSnapshot = target.isTemporary
      || (targetIsDecorOnly && targetIsAtTimeline)
      || (this.session.getSnapshot().matches({ projection: 'followsTime' }) && !targetIsAtTimeline)
    const currentLogicalSnapshot = readsPresentedSnapshot
      ? this.ctx.edit.presentedSnapshotAt(this.ctx.authorTimeMs)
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
      ?? (rootWidth !== null && itemPlacedByCapsule(scene, item, this.ctx.authorTimeMs, target.keyframeId)
        ? this.ctx.reader.readPresentedLogicalFrame(target.itemId, rootWidth, rotationOrigin)
        : null)
    // An exact KF is always document-authoritative. For a temporary target, the logical projection
    // is authoritative only when the snapshot belongs to the current author time; otherwise the
    // presentation port remains the safe fallback for parent transforms and stale seek handoffs.
    const authorFrame = rootWidth === null || logicalFrame === null ? null : logicalFrameToPx(logicalFrame, rootWidth)
    const presentedFrame = authorFrame === null
      ? null
      : this.ctx.reader.presentedFrameForItem(target, authorFrame, authorFrame.rotationOrigin)
    // A tangent item shows the rotation its path tween writes in the state (heading plus the authored
    // offset), around its own pivot; the document keeps the authored offset.
    const orientedRotate = item.rotationMode === 'tangent'
      ? readLogicalNumber(snapshotItemStyle(this.ctx.edit.presentedSnapshotAt(this.ctx.authorTimeMs), target.itemId).rotate)
      : undefined
    const nextDisplayFrame = authorFrame === null
      ? null
      : this.session.getSnapshot().context.commitCandidate
        ?? presentedFrame
        ?? (orientedRotate === undefined ? authorFrame : { ...authorFrame, rotate: orientedRotate })
    this.ctx.projection.follow(target, {
      logicalFrame,
      authorFrame,
      displayFrame: nextDisplayFrame === null ? null : { ...nextDisplayFrame, rotate: normalizeAngleDegrees(nextDisplayFrame.rotate ?? 0) },
    })
  }

  /** The file of a media item, when the host can tell it. */
  private mediaFileOf(scene: EditorScene, item: Item): { mediaFile: ItemMediaFile } | Record<string, never> {
    const mediaId = item.contentId === null ? undefined : scene.contents[item.contentId]?.mediaId
    const file = mediaId === undefined ? undefined : this.options.mediaOf?.(mediaId)
    return file === undefined ? {} : { mediaFile: file }
  }

  /** Shows the selected item in the palette: its decor, what is modified, its identity, pose, media and automatic size. */
  private showInPalette(scene: EditorScene, item: Item, target: Target, { patch, modifiedProperties }: EditReading): void {
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    // What the automatic size makes of the text here: the palette shows it where the size is no longer set.
    const autoText = autoTextItems(scene).find((entry) => entry.item.id === item.id)
    const autoStyle = autoText === undefined || rootWidth === null
      ? undefined
      : autoTextStyleAt(scene, item, autoText.text, this.targetKeyframeTimeMs(item, target) ?? this.ctx.authorTimeMs, { referenceWidthPx: rootWidth }) ?? undefined
    this.controller.attachItems([
      {
        itemId: target.itemId,
        itemType: target.itemType,
        defaults: {},
        chain: [],
        patch,
        isTemporary: target.isTemporary,
        modifiedProperties: [...modifiedProperties.keys()],
        identity: itemIdentity(item, target.keyframeId, this.ctx.authorTimeMs),
        pose: poseEditState(scene, item, target),
        ...this.mediaFileOf(scene, item),
        ...(autoStyle === undefined ? {} : { autoStyle }),
      },
    ])
  }
}

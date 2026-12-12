import type { SelectionFrameValue, DecorPatch } from '../../../decor-editor/types'
import { editedSceneOf } from '../../controller/edited-scene'
import { hasZoneSurface } from './zone-surface-binding'
import { frameVisualCenter } from '../../../motion-editor/geometry'
import { capsulePlacesItem, placementReferenceAt, placementReferenceAtTime, samePlacement } from '../../../capsule-editor/capsule-placement'
import type { EditorScene, Item, CapsuleDef, OffsetData } from '../../commands/types'
import { SegmentChain } from '../../../segment-model/segment-chain'
import { temporaryInsertionTimeMs } from './decor-target'
import type { Target } from './decor-target'
import { resolveDocumentDecorBase } from './decor-patches'
import { materializeZoneFillStyle, buildDecorCommands } from './decor-commands'
import type { DecorWrite } from './decor-commands'
import { mergePatch } from '../../../decor-editor/merge'
import { hasExplicitPlacementGeometry, clearOffsetPlacementGeometry } from '../../commands/offset-placement'
import type { Command } from '../../controller/types'
import { resolveKeyframeChannel } from '../../commands/types'
import { createId } from '../../commands/ids'
import type { SelectionFrameV2CreationResult } from '@codplay/selection-frame/v2'
import { rootPlacementModeForScene } from '../../commands/root-placement-commands'
import { NEW_CAPSULE_DEFAULT_KIND, NEW_CAPSULE_DEFAULT_DISTRIBUTION } from '../../config/capsule-defaults'
import { offsetValuesPxToPatch } from '../../../decor-editor/units'
import { creationPlace } from '../../commands/item-creation/creation-place'
import type { PlacementReference } from '../../../capsule-editor/capsule-placement'
import type { DecorBridgeContext } from './bridge-context'

type DropPlacement = Exclude<PlacementReference, Readonly<{ kind: 'auto' }>>

/** The item a placement applies to, with its target, as the document holds them. */
type PlacementSource = Readonly<{ scene: EditorScene; item: Item; target: Target }>

/** How the Decor bridge places an item: the zone or cell under a dropped frame, its assignment to a parent and a zone, and the creation of an item by tracing. */
export class PlacementCommits {
  private readonly ctx: DecorBridgeContext
  private readonly actions: DecorBridgeContext['actions']
  private readonly coordination: DecorBridgeContext['coordination']
  private readonly machine: DecorBridgeContext['machine']
  private readonly session: DecorBridgeContext['session']
  private readonly zones: DecorBridgeContext['zones']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.actions = ctx.actions
    this.coordination = ctx.coordination
    this.machine = ctx.machine
    this.session = ctx.session
    this.zones = ctx.zones
  }

  /**
   * Resolves a same-capsule drop target from the Selection Frame centre and the shared track
   * hit-test: the declared zone under it, else — in a capsule whose grid defines implicit zones —
   * the cell under it. Overlapping declared zones, without the selected one among them, are ambiguous.
   */
  placementAtFrameCenter(frame: SelectionFrameValue): DropPlacement | null {
    const context = this.machine.getSnapshot().context
    const scene = editedSceneOf(context)
    const host = this.ctx.overlays.sceneHost
    if (scene === null || host === null || !this.zones.isMounted()) return null
    const target = this.ctx.target(scene, context.selection)
    const item = scene.items.find((candidate) => candidate.id === target?.itemId)
    if (item === undefined || !hasZoneSurface(scene, item.parentId)) return null
    const width = host.clientWidth
    const height = host.clientHeight
    const bounds = host.getBoundingClientRect()
    if (width <= 0 || height <= 0 || bounds.width <= 0 || bounds.height <= 0) return null
    const center = frameVisualCenter(frame)
    const clientX = bounds.left + center.x * bounds.width / width
    const clientY = bounds.top + center.y * bounds.height / height
    const sameCapsuleIds = this.zones.zoneIdsAtPoint(clientX, clientY)
      .filter((zoneId) => scene.zones[zoneId]?.capsuleId === item.parentId)
    if (context.selectedZoneId !== null && sameCapsuleIds.includes(context.selectedZoneId)) {
      return { kind: 'zone', zoneId: context.selectedZoneId }
    }
    if (sameCapsuleIds.length === 1) return { kind: 'zone', zoneId: sameCapsuleIds[0]! }
    if (sameCapsuleIds.length > 1 || !capsulePlacesItem(scene, item)) return null
    const cell = this.zones.cellAtPoint(clientX, clientY)
    return cell === null ? null : { kind: 'cell', row: cell.row, col: cell.col }
  }

  /** Reports whether a drop target belongs to the item's parent capsule. */
  placementBelongsToParent(scene: EditorScene, item: Item, placement: DropPlacement): boolean {
    if (placement.kind === 'cell') return capsulePlacesItem(scene, item)
    return scene.zones[placement.zoneId]?.capsuleId === item.parentId
  }

  /**
   * Commits a same-capsule repositioning — to a declared zone or to a cell of the grid — on the pose
   * channel through the document transaction path. A direct position, if any, is cleared: the item
   * is placed by its capsule. An item already in a zone keeps its Décalage, relative to the new zone.
   */
  commitPlacementAssignment(placement: DropPlacement, sourceFrame: SelectionFrameValue): boolean {
    const proposed = this.proposedPlacement(placement)
    if (proposed === null) {
      this.ctx.gestures.cancelZoneMovePreview(sourceFrame)
      return false
    }
    const carriedTemporaryPatch = this.settlePendingPhase(proposed.target)
    const source = this.resolveSource(placement)
    const write = source === null ? null : this.buildWrite(source, placement, carriedTemporaryPatch)
    if (source === null || write === null || write.commands.length === 0) {
      this.ctx.gestures.cancelZoneMovePreview(sourceFrame, false)
      return false
    }
    this.commitWrite(source, write)
    return true
  }

  /** The item the placement applies to, from the document as it stands; null unless the placement is one of its parent capsule's. */
  private resolveSource(placement: DropPlacement): PlacementSource | null {
    const { scene, selection } = this.ctx.document()
    const target = scene === null ? null : this.ctx.target(scene, selection)
    const item = scene?.items.find((candidate) => candidate.id === target?.itemId)
    return scene === null || target === null || item === undefined || !this.placementBelongsToParent(scene, item, placement)
      ? null
      : { scene, item, target }
  }

  /** The item to place, unless it is already placed there or a temporary pose has nowhere to be inserted. */
  private proposedPlacement(placement: DropPlacement): PlacementSource | null {
    const source = this.resolveSource(placement)
    if (source === null || this.isPlacedAt(source, placement)) return null
    const { scene, item, target } = source
    const insertable = !target.isTemporary
      || temporaryInsertionTimeMs(scene, item, target, this.ctx.authorTimeMs, { allowWithoutPoseChain: true }) !== null
    return insertable ? source : null
  }

  /** Whether the item is already placed there: at its selected keyframe, else at its first pose, else at the author time. */
  private isPlacedAt({ scene, item, target }: PlacementSource, placement: DropPlacement): boolean {
    const firstPoseKeyframe = target.isTemporary ? undefined : SegmentChain.poseKeyframes(item)[0]
    const current = target.keyframeId !== null
      ? placementReferenceAt(scene, item, target.keyframeId)
      : firstPoseKeyframe === undefined
        ? placementReferenceAtTime(scene, item, this.ctx.authorTimeMs)
        : placementReferenceAt(scene, item, firstPoseKeyframe.id)
    return samePlacement(current, placement)
  }

  /**
   * Finishes the pending phase before the assignment is resolved, so an older pending command cannot
   * overwrite it. Returns the decor edit a temporary pose carries into the keyframe it becomes.
   */
  private settlePendingPhase(target: Target): DecorPatch {
    const temporaryEditPending = target.isTemporary && this.ctx.edit.temporaryEditPendingAt(target.itemId)
    const gestureDecorPatch = this.ctx.gestures.restoreFrameGestureDecorEdit()
    if (temporaryEditPending) this.session.send({ type: 'TEMPORARY_DISCARDED' })
    this.ctx.edit.flushNow()
    return target.isTemporary ? gestureDecorPatch : {}
  }

  /** The commands that place the item, and where: on its keyframe, on a new one, or on its initial state; null when there is no place for it. */
  private buildWrite(source: PlacementSource, placement: DropPlacement, carriedTemporaryPatch: DecorPatch): DecorWrite | null {
    const { scene, target } = source
    const base = resolveDocumentDecorBase(scene, target, this.ctx.authorTimeMs)
    const placementPatch: DecorPatch = placement.kind === 'zone'
      ? { zoneId: placement.zoneId, cell: null }
      : { cell: { row: placement.row, col: placement.col }, zoneId: null }
    const patch = materializeZoneFillStyle(base, mergePatch(carriedTemporaryPatch, {
      ...placementPatch,
      // A direct position (translate and size) gives way to the zone; rotation and scale are kept.
      ...(hasExplicitPlacementGeometry(base.offset) ? { offset: clearOffsetPlacementGeometry({}) } : {}),
    }))
    if (target.keyframeId !== null) return this.placeOnKeyframe(source, patch)
    return target.isTemporary ? this.placeOnNewKeyframe(source, patch) : this.placeOnInitialState(source, patch)
  }

  /** The placement is written on the selected keyframe; a decoration keyframe given a placement joins the pose chain and cuts the segment it lies in. */
  private placeOnKeyframe({ scene, item, target }: PlacementSource, patch: DecorPatch): DecorWrite | null {
    const keyframe = item.keyframes.find((candidate) => candidate.id === target.keyframeId)
    if (keyframe === undefined) return null
    const commands = resolveKeyframeChannel(keyframe) === 'decor'
      ? this.ctx.edit.keyframeInsertion(scene, item, target, { kind: 'promoted', keyframeId: keyframe.id, forkDecorId: createId('decor') }, patch)
      : buildDecorCommands(scene, target, patch)
    return { commands, createdKeyframeId: null, timeMs: keyframe.timeMs }
  }

  /** The placement is written on a keyframe created where a temporary pose stood. */
  private placeOnNewKeyframe({ scene, item, target }: PlacementSource, patch: DecorPatch): DecorWrite | null {
    const timeMs = temporaryInsertionTimeMs(scene, item, target, this.ctx.authorTimeMs, { allowWithoutPoseChain: true })
    if (timeMs === null) return null
    const createdKeyframeId = createId('kf')
    const commands = this.ctx.edit.keyframeInsertion(scene, item, target, {
      kind: 'new',
      keyframeId: createdKeyframeId,
      decorId: createId('decor'),
      timeMs,
      ...(target.bound === undefined ? {} : { bound: target.bound }),
    }, patch)
    return { commands, createdKeyframeId, timeMs }
  }

  /** The placement is written on the item's first pose keyframe, which is its initial state; an item without one is placed by its decor. */
  private placeOnInitialState({ scene, item, target }: PlacementSource, patch: DecorPatch): DecorWrite {
    const firstPoseKeyframe = SegmentChain.poseKeyframes(item)[0]
    if (firstPoseKeyframe === undefined) {
      return { commands: buildDecorCommands(scene, target, patch), createdKeyframeId: null, timeMs: this.ctx.authorTimeMs }
    }
    const commands = buildDecorCommands(scene, {
      ...target,
      keyframeId: firstPoseKeyframe.id,
      writeDecorId: firstPoseKeyframe.decorId,
      isTemporary: false,
    }, patch)
    return { commands, createdKeyframeId: null, timeMs: firstPoseKeyframe.timeMs }
  }

  /** Writes the placement, and selects the keyframe it created, if any. */
  private commitWrite({ item, target }: PlacementSource, write: DecorWrite): void {
    this.ctx.edit.clearDecorEditState(target.itemId, this.ctx.authorTimeMs)
    this.ctx.projection.setActiveMotion(null)
    this.ctx.edit.retainSnapshotPreviewUntilPresentation()
    this.actions.commitDecorEdit(write.commands)
    if (write.createdKeyframeId !== null) this.ctx.projection.selectKeyframeAt(item.id, write.createdKeyframeId, write.timeMs)
    this.ctx.trajectory.sync()
  }

  /** Converts one traced block or capsule into the existing command/facade document path. */
  commitItemCreation(result: SelectionFrameV2CreationResult): void {
    const { scene, selection, creatingType, creatingPlacementMode } = this.machine.getSnapshot().context
    if (
      scene === null
      || creatingType !== 'bloc' && creatingType !== 'capsule'
      || creatingPlacementMode === null
      || creatingPlacementMode !== rootPlacementModeForScene(scene)
      || this.ctx.overlays.sceneHost === null
    ) return

    const commands: Command[] = []
    const capsuleDef: CapsuleDef = {
      kind: NEW_CAPSULE_DEFAULT_KIND,
      distribution: NEW_CAPSULE_DEFAULT_DISTRIBUTION,
    }
    const itemId = createId('item')
    const introTimeMs = this.coordination.getAuthorTimeMs()
    /** Builds the document command matching the active item type and trace result. */
    const createItemCommand = (geometry: OffsetData, zoneId?: string): Command => creatingType === 'capsule'
      ? { name: 'createCapsule', args: { itemId, introTimeMs, geometry, capsuleDef, ...(zoneId === undefined ? {} : { zoneId }) } }
      : { name: 'createItem', args: { itemId, introTimeMs, geometry, ...(zoneId === undefined ? {} : { zoneId }) } }
    if (creatingPlacementMode === 'transform' && result.kind === 'rect') {
      const rootWidth = this.ctx.overlays.sceneHost.clientWidth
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
    this.actions.commitItemCreation(itemId, commands)
  }
}

import type { CapsuleDefinitionEditorHandle } from '../../../capsule-editor/mount'
import type { DecorEditorMountHandle } from '../../../decor-editor/mount'
import type { DecorBridgeContext } from './bridge-context'
import type { CapsuleEditorSelection } from '../../../capsule-editor/mount'
import { composeRenderedItem } from '../presentation-reading'
import { pxToCqw } from '../../../decor-editor/units'
import { mountDecorEditor } from '../../../decor-editor/mount'
import { mountCapsuleDefinitionEditor } from '../../../capsule-editor/mount'
import { sceneToolsOff } from '../../controller/scene-tools'

/** Mounts the Decor palette and the capsule definition editor in the inspector hosts, and keeps them in step with the selection. */
export class PaletteMount {
  private readonly ctx: DecorBridgeContext
  private readonly actions: DecorBridgeContext['actions']
  private readonly container: DecorBridgeContext['container']
  private readonly controller: DecorBridgeContext['controller']
  private readonly machine: DecorBridgeContext['machine']
  private readonly options: DecorBridgeContext['options']
  private readonly zones: DecorBridgeContext['zones']
  /** The mounted Decor palette; null until the bridge first mounts it. */
  mountHandle: DecorEditorMountHandle | null = null
  /** The mounted capsule definition editor; null without a host for it. */
  capsuleDefinitionEditor: CapsuleDefinitionEditorHandle | null = null

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.actions = ctx.actions
    this.container = ctx.container
    this.controller = ctx.controller
    this.machine = ctx.machine
    this.options = ctx.options
    this.zones = ctx.zones
  }

  /** Returns the selected explicit capsule definition for its existing editor panel. */
  selectedCapsuleDefinition(): CapsuleEditorSelection | null {
    const { scene, selection } = this.ctx.document()
    if (scene === null || selection.itemIds.length !== 1) return null
    const item = scene.items.find((candidate) => candidate.id === selection.itemIds[0])
    if (item?.type !== 'capsule' || item.capsule === undefined) return null
    const pose = this.ctx.overlays.sceneHost === null ? undefined : composeRenderedItem(this.ctx.overlays.sceneHost, item.id)?.pose
    const rootWidth = this.ctx.reader.sceneRootWidthPx()
    return {
      itemId: item.id,
      capsule: item.capsule,
      ...(pose === undefined || rootWidth === null ? {} : {
        size: { width: pxToCqw(pose.localWidth, rootWidth), height: pxToCqw(pose.localHeight, rootWidth) },
      }),
    }
  }

  /** Mounts the Decor palette and, when its host is given, the capsule definition editor. */
  ensureMounted(): void {
    if (this.mountHandle) return
    this.mountHandle = mountDecorEditor(this.container, this.controller)
    if (this.options.capsuleDefinitionHost === undefined) return
    this.capsuleDefinitionEditor = mountCapsuleDefinitionEditor(
      this.options.capsuleDefinitionHost,
      this.selectedCapsuleDefinition.bind(this),
      (itemId, patch) => {
        this.ctx.edit.flushNow()
        this.actions.setCapsuleDef({ itemId, patch })
      },
      (itemId) => {
        this.ctx.edit.flushNow()
        this.actions.placeChildrenAutomatically(itemId)
      },
    )
  }

  /** Refreshes the capsule definition editor and the zone overlay after a selection or playback change. */
  syncInspectorPanels(): void {
    this.capsuleDefinitionEditor?.render()
    this.capsuleDefinitionEditor?.setDisabled(sceneToolsOff(this.machine.getSnapshot()))
    this.zones.syncVisibility()
  }}

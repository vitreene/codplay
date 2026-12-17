import {
  resolveSlotManifestEntry,
  slotManifest,
  type CodPlayInstance,
  type CodPlayInstanceHostTarget,
  type CodPlayInstanceMountHandle,
} from 'codplay'
import type { ActiveSelection } from '../navigation/types'
import { sameSelection } from '../navigation/transition'
import type { SceneRegistry } from './scene-registry'
import { occurrenceKeyForSelection, sameMountHost } from './helpers'
import type { SightyRuntimeState } from './state'
import type { PresentationRelation, ResolvedMount } from './types'

type MountedPresentation<SceneKey extends string, SlotName extends string> = Readonly<{
  selection: ActiveSelection<SceneKey, SlotName>
  mount: ResolvedMount
  handle: CodPlayInstanceMountHandle
}>

/** Owns physical CodPlay relations independently from logical composition. */
export class RuntimePresentationManager<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Physical relations by slot address: which occurrence is mounted in which host. */
  private readonly mounts = new Map<string, MountedPresentation<SceneKey, SlotName>>()

  /** Creates a presentation registry for one Sighty runtime. */
  constructor(state: SightyRuntimeState<SceneKey, SlotName>, registry: SceneRegistry<SceneKey>) {
    this.state = state
    this.registry = registry
  }

  /** Resolves one logical selection, preferring its profile over the host default. */
  resolveMount(selection: ActiveSelection<SceneKey, SlotName>): ResolvedMount {
    const resolution = this.resolveSlot(selection)
    if (!resolution.ok) throw new Error(resolution.diagnostic.message)
    return this.createMount(selection, resolution.entry)
  }

  /**
   * Looks up, in the layout scene's slot manifest, the physical slot that one
   * selection's view slot names. It reports a missing slot instead of failing,
   * so that a replaced layout can drop the views whose slot it no longer has.
   */
  private resolveSlot(selection: ActiveSelection<SceneKey, SlotName>): ReturnType<typeof resolveSlotManifestEntry> {
    const slot = this.state.views.index.slotsByAddress.get(selection.slotAddress)
    if (slot === undefined) throw new Error(`Le slot Sighty ${selection.slotName} est absent de l’index.`)
    const layoutScene = this.registry.get(this.state.views.layoutSceneKey())?.build.compiledScene
    if (layoutScene === undefined) throw new Error('La ressource layout Sighty est absente.')
    return resolveSlotManifestEntry(
      slotManifest(layoutScene),
      slot.slotName,
      {
        sceneId: layoutScene.scene.id,
        referencePath: `views.${slot.ownerPath}.view.slots.${slot.slotName}`,
      },
    )
  }

  /** Builds the mount of one selection into the layout occurrence's slot entry. */
  private createMount(
    selection: ActiveSelection<SceneKey, SlotName>,
    slotEntry: Extract<ReturnType<typeof resolveSlotManifestEntry>, { ok: true }>['entry'],
  ): ResolvedMount {
    const layoutInstance = this.state.instances.get(this.state.views.layoutEntry?.path ?? 'layout')
    if (layoutInstance === undefined) throw new Error('L’instance layout Sighty est absente.')
    const child = this.state.instances.get(occurrenceKeyForSelection(selection))
    if (child === undefined) throw new Error(`L’instance enfant ${selection.sceneKey} est absente.`)
    const replace = selection.entry.view.replace ?? slotEntry.replace
    return {
      host: {
        instanceId: layoutInstance.instanceId,
        storyId: slotEntry.storyId,
        persoId: slotEntry.persoId,
      },
      childInstanceId: child.instanceId,
      ...(replace === undefined ? {} : { replace }),
    }
  }

  /** Returns whether an incoming selection already owns the requested relation. */
  canReuseSelection(
    selection: ActiveSelection<SceneKey, SlotName>,
    mount: ResolvedMount,
  ): boolean {
    const current = this.mounts.get(selection.slotAddress)
    return current !== undefined
      && current.mount.childInstanceId === mount.childInstanceId
      && sameMountHost(current.mount.host, mount.host)
  }

  /** Returns whether a host is occupied by an active outgoing relation of this transition. */
  canReplaceHost(
    host: CodPlayInstanceHostTarget,
    previousSelections: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>,
    exited: readonly ActiveSelection<SceneKey, SlotName>[],
  ): boolean {
    const relation = [...this.mounts.values()]
      .find((candidate) => sameMountHost(candidate.mount.host, host))
    if (relation === undefined) return false

    const activeSelection = previousSelections.get(relation.selection.slotAddress)
    if (activeSelection === undefined || !sameSelection(activeSelection, relation.selection)) {
      return false
    }
    return exited.some((selection) => sameSelection(selection, relation.selection))
  }

  /** Mounts or reuses one physical relation for a logical selection. */
  mountSelection(
    selection: ActiveSelection<SceneKey, SlotName>,
    mount: ResolvedMount = this.resolveMount(selection),
  ): void {
    const current = this.mounts.get(selection.slotAddress)
    if (
      current !== undefined
      && current.mount.childInstanceId === mount.childInstanceId
      && sameMountHost(current.mount.host, mount.host)
    ) {
      this.mounts.set(selection.slotAddress, { ...current, selection, mount })
      return
    }

    if (current !== undefined && !sameMountHost(current.mount.host, mount.host)) {
      current.handle.detach()
      this.mounts.delete(selection.slotAddress)
    }

    const handle = this.state.owner.instances.mount(mount)
    for (const [slotAddress, relation] of this.mounts) {
      if (!sameMountHost(relation.mount.host, mount.host)) continue
      relation.handle.detach()
      this.mounts.delete(slotAddress)
    }
    this.mounts.set(selection.slotAddress, {
      selection,
      mount,
      handle,
    })
  }

  /**
   * Puts the new occurrence of a replaced scene where the old one was mounted:
   * the old one is detached and the new one mounted in the same host, in the
   * same synchronous step and without any presentation profile, so that no
   * frame shows the host empty and no transition is played. Does nothing when
   * the selection has no relation.
   */
  swapChild(slotAddress: string, next: CodPlayInstance): void {
    const current = this.mounts.get(slotAddress)
    if (current === undefined) return
    current.handle.detach()
    const mount: ResolvedMount = { host: current.mount.host, childInstanceId: next.instanceId }
    this.mounts.set(slotAddress, { selection: current.selection, mount, handle: this.state.owner.instances.mount(mount) })
  }

  /**
   * Moves every relation hosted by a replaced layout occurrence onto the
   * occurrence that replaces it, finding each view's slot again by its name in
   * the new layout. The child occurrences are not recreated. A view whose slot
   * the new layout no longer has is left unmounted, as if its view were removed.
   */
  rehost(previousHostInstanceId: string): void {
    for (const [slotAddress, relation] of [...this.mounts]) {
      if (relation.mount.host.instanceId !== previousHostInstanceId) continue
      relation.handle.detach()
      this.mounts.delete(slotAddress)
      const resolution = this.resolveSlot(relation.selection)
      if (!resolution.ok) continue
      const { host, childInstanceId } = this.createMount(relation.selection, resolution.entry)
      const mount: ResolvedMount = { host, childInstanceId }
      this.mounts.set(slotAddress, {
        selection: relation.selection,
        mount,
        handle: this.state.owner.instances.mount(mount),
      })
    }
  }

  /** Captures physical relations so a failed operation can restore them. */
  capture(): readonly PresentationRelation<SceneKey, SlotName>[] {
    return [...this.mounts.values()].map(({ selection, mount }) => ({
      selection,
      mount: {
        host: mount.host,
        childInstanceId: mount.childInstanceId,
      },
    }))
  }

  /** Restores captured physical relations after a failed operation. */
  restore(relations: readonly PresentationRelation<SceneKey, SlotName>[]): void {
    this.detachAll()
    for (const relation of relations) this.mountSelection(relation.selection, relation.mount)
  }

  /** Detaches every relation occupying one physical host. */
  detachForHost(host: CodPlayInstanceHostTarget): void {
    for (const [slotAddress, relation] of this.mounts) {
      if (!sameMountHost(relation.mount.host, host)) continue
      relation.handle.detach()
      this.mounts.delete(slotAddress)
    }
  }

  /**
   * Detaches the relation of a slot that no selection fills any more, so that
   * a later occurrence with the same identifier is mounted instead of being
   * taken for the relation that was left behind.
   */
  detachEmptiedSlot(slotAddress: string): void {
    const relation = this.mounts.get(slotAddress)
    if (relation === undefined) return
    relation.handle.detach()
    this.mounts.delete(slotAddress)
  }

  /**
   * Drops the relations that name an instance as their child or their host. A
   * relation does not outlive the instance it designates: this runs when the
   * instance is destroyed, so that no occurrence created later with the same
   * identifier is taken for the relation that was left behind.
   */
  releaseInstance(instanceId: string): void {
    for (const [slotAddress, relation] of [...this.mounts]) {
      if (relation.mount.childInstanceId !== instanceId && relation.mount.host.instanceId !== instanceId) continue
      relation.handle.detach()
      this.mounts.delete(slotAddress)
    }
  }

  /** Rebuilds the physical presentation without destroying occurrences. */
  detachAll(): void {
    for (const relation of this.mounts.values()) relation.handle.detach()
    this.mounts.clear()
  }
}

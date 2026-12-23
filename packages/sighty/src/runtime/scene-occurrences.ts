import type { CodPlayInstance } from 'codplay'
import type { ActiveSelection } from '../navigation/types'
import { assertRuntimeAlive, occurrenceKeyForSelection } from './helpers'
import type { RuntimePresentationManager } from './presentation-manager'
import { RuntimeScenePreparation } from './scene-preparation'
import { SceneRegistry, type SceneEntry } from './scene-registry'
import type { SightyRuntimeState } from './state'
import type { SightyRuntimeBuild } from './types'
import type { RuntimeUndoLog } from './undo-log'

/**
 * Owns the CodPlay occurrences of the scenes: it creates them from a scene's
 * entry, finds them by scene, selection or slot address, observes them and
 * destroys them, each destruction dropping the mount relations that designate
 * the destroyed instance. The tables that index the occurrences live in the runtime
 * state because composition, bindings and presentation read them too.
 */
export class RuntimeSceneOccurrences<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Prepares scene entries: compilation, libraries and stylesheets. */
  private readonly preparation: RuntimeScenePreparation<SceneKey, SlotName>
  /** Undo log that records the occurrences a request creates or replaces. */
  private readonly log: RuntimeUndoLog
  /** Holds the mount relations that an instance's destruction drops. */
  private readonly presentation: RuntimePresentationManager<SceneKey, SlotName>
  /** Stops each trace subscription `observeInstance` opened on an occurrence. */
  private readonly observations: Array<() => void> = []

  /** Creates the occurrences of one runtime over its registry, its preparation and its undo log. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    registry: SceneRegistry<SceneKey>,
    preparation: RuntimeScenePreparation<SceneKey, SlotName>,
    log: RuntimeUndoLog,
    presentation: RuntimePresentationManager<SceneKey, SlotName>,
  ) {
    this.state = state
    this.registry = registry
    this.preparation = preparation
    this.log = log
    this.presentation = presentation
  }

  /** Ensures the layout and every scene used by one target composition exist. */
  async ensureScenesForComposition(
    desired: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>,
  ): Promise<void> {
    const layoutSceneKey = this.state.views.layoutSceneKey()
    const layoutBuild = await this.preparation.ensureScene(layoutSceneKey)
    assertRuntimeAlive(this.state)
    this.createInstance(this.layoutOccurrenceKey(), layoutSceneKey, layoutBuild)
    for (const selection of desired.values()) {
      await this.preparation.ensureScene(selection.sceneKey)
      assertRuntimeAlive(this.state)
      this.createSelectionInstance(selection)
    }
  }

  /** Creates one scene occurrence once its compiled definition is available. */
  createInstance(occurrenceKey: string, sceneKey: SceneKey, build: SightyRuntimeBuild): void {
    if (this.state.instances.has(occurrenceKey)) return
    const instance = this.instantiate(occurrenceKey, sceneKey, build, this.registry.get(sceneKey)?.version ?? 1)
    this.state.instances.set(occurrenceKey, instance)
    this.state.instanceSceneKeys.set(occurrenceKey, sceneKey)
    this.observeInstance(instance, sceneKey)
  }

  /**
   * Lists the occurrence keys of every occurrence of one scene, mounted or
   * retained: a replacement must leave none of them on the old version.
   */
  keysOf(sceneKey: SceneKey): readonly string[] {
    return [...this.state.instances.keys()].filter((key) => this.state.instanceSceneKeys.get(key) === sceneKey)
  }

  /**
   * Gives an occurrence its new version: creates the occurrence of the entry's
   * new build under the same key and stores it in place of the old one, which is
   * returned. The old occurrence stays alive until the request succeeds, so a
   * failed request puts it back; the new one is destroyed in that case.
   */
  replaceInstance(
    occurrenceKey: string,
    sceneKey: SceneKey,
    entry: SceneEntry<SceneKey>,
  ): Readonly<{ previous: CodPlayInstance; current: CodPlayInstance }> {
    const previous = this.state.instances.get(occurrenceKey)
    if (previous === undefined) throw new Error(`L’occurrence Sighty ${occurrenceKey} à remplacer est absente.`)
    const current = this.instantiate(occurrenceKey, sceneKey, entry.build, entry.version)
    this.state.instances.set(occurrenceKey, current)
    this.observeInstance(current, sceneKey)
    this.log.record(() => {
      this.state.instances.set(occurrenceKey, previous)
      this.destroyInstance(current)
    })
    this.log.onCommit(() => this.destroyInstance(previous))
    return { previous, current }
  }

  /**
   * Drops an occurrence of a replaced scene that is not mounted: it is
   * destroyed once the request succeeds, and created again from the new version
   * the next time a view selects the scene.
   */
  retireInstance(occurrenceKey: string): void {
    const instance = this.state.instances.get(occurrenceKey)
    const sceneKey = this.state.instanceSceneKeys.get(occurrenceKey)
    if (instance === undefined || sceneKey === undefined) return
    this.state.instances.delete(occurrenceKey)
    this.state.instanceSceneKeys.delete(occurrenceKey)
    this.log.record(() => {
      this.state.instances.set(occurrenceKey, instance)
      this.state.instanceSceneKeys.set(occurrenceKey, sceneKey)
    })
    this.log.onCommit(() => this.destroyInstance(instance))
  }

  /** Creates one active occurrence from the build the scene's entry already holds. */
  createSelectionInstance(selection: ActiveSelection<SceneKey, SlotName>): void {
    const occurrenceKey = occurrenceKeyForSelection(selection)
    if (this.state.instances.has(occurrenceKey)) return
    const entry = this.registry.get(selection.sceneKey)
    if (entry === undefined) {
      throw new Error(`Le build Sighty de la scène ${selection.sceneKey} est absent.`)
    }
    this.createInstance(occurrenceKey, selection.sceneKey, entry.build)
  }

  /** Resets every retained CodPlay occurrence without changing its identity. */
  async resetInstances(): Promise<void> {
    for (const instance of this.state.instances.values()) await instance.telco.reset()
  }

  /** Returns the internal key reserved for the mounted layout occurrence. */
  layoutOccurrenceKey(): string {
    return this.state.views.layoutEntry?.path ?? 'layout'
  }

  /** Returns the CodPlay occurrence attached to one active logical selection. */
  getInstanceForSelection(selection: ActiveSelection<SceneKey, SlotName>): CodPlayInstance | undefined {
    return this.state.instances.get(occurrenceKeyForSelection(selection))
  }

  /** Returns the active occurrence addressed by a public slot path. */
  getInstanceAt(slotAddress: string): CodPlayInstance | undefined {
    if (slotAddress === this.layoutOccurrenceKey()) return this.state.instances.get(slotAddress)
    const selection = this.state.machine.composition.selections.get(slotAddress)
    return selection === undefined ? undefined : this.getInstanceForSelection(selection)
  }

  /** Returns every active occurrence carrying one authored scene key. */
  findActiveInstances(sceneKey: SceneKey): readonly CodPlayInstance[] {
    const instances: CodPlayInstance[] = []
    if (this.state.views.layoutSceneKey() === sceneKey) {
      const layout = this.state.instances.get(this.layoutOccurrenceKey())
      if (layout !== undefined) instances.push(layout)
    }
    for (const selection of this.state.machine.composition.selections.values()) {
      if (selection.sceneKey !== sceneKey) continue
      const instance = this.getInstanceForSelection(selection)
      if (instance !== undefined) instances.push(instance)
    }
    return instances
  }

  /** Connects CodPlay diagnostics to the host trace callback. */
  observeInstance(instance: CodPlayInstance, sceneKey: SceneKey): void {
    const onTrace = this.state.onTrace
    if (onTrace !== undefined) {
      this.observations.push(instance.diagnostic.onTrace((event) => onTrace(sceneKey, event)))
    }
  }

  /** Puts back the scene key of each occurrence an operation snapshot captured. */
  restoreSceneKeys(captured: ReadonlyMap<string, SceneKey>): void {
    this.state.instanceSceneKeys.clear()
    for (const [occurrenceKey, sceneKey] of captured) this.state.instanceSceneKeys.set(occurrenceKey, sceneKey)
  }

  /** Stops every trace subscription opened on the occurrences, before they are destroyed or observed again. */
  stopObserving(): void {
    for (const stop of this.observations.splice(0)) stop()
  }

  /** Destroys all current scene occurrences while keeping the CodPlay owner alive. */
  destroyInstances(): void {
    for (const instance of [...this.state.instances.values()].reverse()) {
      this.destroyInstance(instance)
    }
    this.state.instances.clear()
    this.state.instanceSceneKeys.clear()
  }

  /** Destroys the occurrences of scenes that no view of the scenario designates any more. */
  destroyUnusedInstances(used: ReadonlySet<SceneKey>): void {
    for (const occurrenceKey of [...this.state.instances.keys()]) {
      const sceneKey = this.state.instanceSceneKeys.get(occurrenceKey)
      if (sceneKey !== undefined && used.has(sceneKey)) continue
      this.discardInstance(occurrenceKey)
    }
  }

  /** Destroys one occurrence and forgets it: its instance, its table entries and its mount relations. */
  discardInstance(occurrenceKey: string): void {
    const instance = this.state.instances.get(occurrenceKey)
    if (instance === undefined) return
    this.destroyInstance(instance)
    this.state.instances.delete(occurrenceKey)
    this.state.instanceSceneKeys.delete(occurrenceKey)
  }

  /** Destroys one instance; the mount relations that designate it are dropped first. */
  private destroyInstance(instance: CodPlayInstance): void {
    this.presentation.releaseInstance(instance.instanceId)
    this.state.owner.instances.destroy(instance.instanceId)
  }

  /**
   * Creates the CodPlay occurrence of a build without recording it. Its
   * identifier is the scene's base identifier, carrying the entry's version
   * from the second one on, so that the occurrences of two versions of a scene
   * can coexist while one replaces the other; the first version keeps the
   * identifier the host knows. The layout occurrence takes the runtime root.
   */
  private instantiate(
    occurrenceKey: string,
    sceneKey: SceneKey,
    build: SightyRuntimeBuild,
    version: number,
  ): CodPlayInstance {
    const baseInstanceId = this.registry.instanceIdFor(sceneKey)
    if (typeof baseInstanceId !== 'string' || baseInstanceId.length === 0) {
      throw new Error(`L’identifiant d’instance Sighty de la scène ${sceneKey} est absent.`)
    }
    const isLayout = occurrenceKey === this.layoutOccurrenceKey()
    const versionedId = version > 1 ? `${baseInstanceId}~v${version}` : baseInstanceId
    return this.state.owner.instances.create({
      instanceId: isLayout ? versionedId : `${versionedId}::${encodeURIComponent(occurrenceKey)}`,
      compiledScene: build.compiledScene,
      functions: build.functions,
      ...(build.strapCollections === undefined ? {} : { strapCollections: build.strapCollections }),
      ...(isLayout ? { root: this.state.root } : {}),
    })
  }
}

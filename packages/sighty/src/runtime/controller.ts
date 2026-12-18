import type { CodPlayInstance } from 'codplay'
import type {
  SightyMutationReloadPolicy,
  SightyMutationRequest,
  SightyRuntimeEvent,
  SightyScenarioApi,
  SightyScenarioMutation,
  SightyScenarioStateApi,
} from '../types'
import { RuntimeBindingManager } from './binding-manager'
import { RuntimeCompositionManager } from './composition-manager'
import { RuntimeMutationManager } from './mutation-manager'
import { RuntimeNavigationManager } from './navigation-manager'
import { RuntimeOperationCoordinator } from './operation-coordinator'
import { RuntimeHostStyles } from './host-styles'
import { RuntimeSceneOccurrences } from './scene-occurrences'
import { RuntimeScenePreparation } from './scene-preparation'
import { RuntimeSceneResources } from './scene-resources'
import type { SceneRegistry } from './scene-registry'
import { RuntimeSceneStyles } from './scene-styles'
import { RuntimeRollback } from './rollback'
import { createRuntimeServices } from './services'
import { RuntimeTransitionManager } from './transition-manager'
import { createRuntimeState, type SightyRuntimeState } from './state'
import type {
  DispatchRequest,
  SightyRuntimeApi,
  SightyRuntimeOptions,
  SightyRuntimeSlotChangeListener,
} from './types'
import { diagnosticDetails, reportWarning, uniqueSlotNames } from './helpers'

/** Orchestrates the focused runtime services behind the public Sighty API. */
class SightyRuntimeController<SceneKey extends string, SlotName extends string>
  implements SightyRuntimeApi<SceneKey, SlotName> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Queue that runs the runtime operations one after the other. */
  private readonly operations = new RuntimeOperationCoordinator()
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Prepares scene entries: compilation, libraries and stylesheets. */
  private readonly preparation: RuntimeScenePreparation<SceneKey, SlotName>
  /** Preloads the resources of the scene entries and releases those they leave behind. */
  private readonly resources: RuntimeSceneResources<SceneKey, SlotName>
  /** Creates, finds and destroys the CodPlay occurrences of scenes. */
  private readonly occurrences: RuntimeSceneOccurrences<SceneKey, SlotName>
  /** Stylesheets supplied by the host application, kept apart from those of scenes. */
  private readonly hostStyles: RuntimeHostStyles
  /** Installs and clears the stylesheets of the scenes. */
  private readonly sceneStyles: RuntimeSceneStyles<SceneKey>
  /** Opens and closes the event bindings between the runtime and the occurrences of the active selections. */
  private readonly bindings: RuntimeBindingManager<SceneKey, SlotName>
  /** Calculates and publishes the logical composition. */
  private readonly composition: RuntimeCompositionManager<SceneKey, SlotName>
  /** Runs the move from one composition to the next. */
  private readonly transitions: RuntimeTransitionManager<SceneKey, SlotName>
  /** Navigation decisions for the active composition. */
  private readonly navigation: RuntimeNavigationManager<SceneKey, SlotName>
  /** Applies scenario mutations, resets and reloads. */
  private readonly mutations: RuntimeMutationManager<SceneKey, SlotName>
  /** Gives the runtime back what a failed initialization or mutation changed. */
  private readonly rollback: RuntimeRollback<SceneKey, SlotName>
  /** Read-only scenario state exposed through the public API. */
  private readonly scenarioStateApi: SightyScenarioStateApi<SceneKey, SlotName>

  /** Creates one runtime and wires its focused services together. */
  constructor(options: SightyRuntimeOptions<SceneKey, SlotName>) {
    this.state = createRuntimeState(options)
    const services = createRuntimeServices(this.state, options, {
      enqueue: (request) => this.enqueue(request),
      notifySlotChange: (slotName, sceneKey) => this.notifySlotChange(slotName, sceneKey),
      ensureInstanceIds: () => this.ensureInstanceIds(),
    })
    this.registry = services.registry
    this.preparation = services.preparation
    this.resources = services.resources
    this.occurrences = services.occurrences
    this.hostStyles = services.hostStyles
    this.sceneStyles = services.sceneStyles
    this.bindings = services.bindings
    this.composition = services.composition
    this.transitions = services.transitions
    this.navigation = services.navigation
    this.mutations = services.mutations
    this.rollback = services.rollback
    this.scenarioStateApi = services.scenarioState
  }

  /** Exposes the host-facing event observation surface. */
  get events() {
    return this.state.publicEventChannel.api
  }

  /** Exposes the active scenario state and its navigation guard decisions. */
  get scenarioState(): SightyScenarioStateApi<SceneKey, SlotName> {
    return this.scenarioStateApi
  }

  /** Returns scene keys referenced by the normalized author graph. */
  get sceneKeys(): readonly SceneKey[] {
    return this.state.views.sceneKeys
  }

  /** Returns distinct slot names declared by the author graph. */
  get slotNames(): readonly SlotName[] {
    return uniqueSlotNames(this.state.views.index.slots)
  }

  /** Returns one live CodPlay instance by its authored scene key. */
  getInstance(sceneKey: SceneKey) {
    const active = this.occurrences.findActiveInstances(sceneKey)
    if (active.length === 1) return active[0]
    return undefined
  }

  /** Returns the live CodPlay instance attached to one exact slot address. */
  getInstanceAt(slotAddress: string) {
    return this.occurrences.getInstanceAt(slotAddress)
  }

  /** Replaces one host-owned stylesheet without rebuilding mounted scene occurrences. */
  setStyle(slot: string, cssText: string | null): void {
    if (this.state.machine.destroyed) throw new Error('Le runtime Sighty est déjà détruit.')
    if (!this.state.machine.initialized) throw new Error('Le runtime Sighty n’est pas initialisé.')
    this.hostStyles.set(slot, cssText)
  }

  /** Validates, prepares and mounts the initial authored composition. */
  async initialize(): Promise<void> {
    if (this.state.machine.destroyed) throw new Error('Le runtime Sighty est déjà détruit.')
    if (this.state.machine.initialized) return

    try {
      const diagnostics = this.state.scenario.validate()
      if (diagnostics.length > 0) {
        throw new Error(`Le fichier auteur Sighty est invalide. ${diagnosticDetails(diagnostics)}`)
      }
      this.state.views.requireLayoutEntry()
      this.ensureInstanceIds()

      await this.resources.preloadEntries(this.preparation.compileDirectScenes())
      this.hostStyles.install()
      this.sceneStyles.installAll()

      const resolved = await this.navigation.resolveAccessibleComposition(undefined, {
        name: 'runtime:initialize',
      })
      if (resolved === undefined) throw new Error('La composition initiale Sighty est refusée.')
      this.state.machine.markInitialized()
      await this.transitions.execute(resolved.selections, {
        entryBehavior: 'none',
        notify: true,
        onPrepared: () => this.bindings.openLayoutBinding(),
        deliverEnteredEvents: (selections) => this.navigation.deliverEnteredEvents(selections),
      })
      this.navigation.setActiveSelection(resolved.target, resolved.selections)
    } catch (error: unknown) {
      this.rollback.rollbackInitialization()
      throw error
    }
  }

  /** Queues one host event behind the single navigation coordinator. */
  dispatch(event: SightyRuntimeEvent<SceneKey>): Promise<boolean> {
    if (this.state.machine.destroyed) return Promise.reject(new Error('Le runtime Sighty est déjà détruit.'))
    if (!this.state.machine.initialized) return Promise.reject(new Error('Le runtime Sighty n’est pas initialisé.'))
    return this.enqueue({ event })
  }

  /** Serializes one navigation request and preserves rejection boundaries. */
  private enqueue(request: DispatchRequest<SceneKey>): Promise<boolean> {
    const transitionIntent = this.navigation.isTransitionRequest(request)
    const lease = transitionIntent
      ? this.state.machine.acquireTransition()
      : undefined
    if (transitionIntent && lease === undefined) return Promise.resolve(false)

    return this.operations.enqueue(async () => {
      try {
        return await this.navigation.dispatchNow(request)
      } finally {
        if (lease !== undefined) this.state.machine.releaseTransition(lease)
      }
    })
  }

  /** Serializes one non-navigation runtime operation. */
  private enqueueOperation<Result>(operation: () => Promise<Result> | Result): Promise<Result> {
    return this.operations.enqueue(operation)
  }

  /** Applies a host context patch for later guard and action evaluation. */
  updateContext(patch: Readonly<Record<string, unknown>>): Promise<void> {
    if (this.state.machine.destroyed) return Promise.reject(new Error('Le runtime Sighty est déjà détruit.'))
    if (!this.state.machine.initialized) return Promise.reject(new Error('Le runtime Sighty n’est pas initialisé.'))
    return this.enqueueOperation(() => this.navigation.applyContextPatch(patch))
  }

  /** Recreates current occurrences from the initial runtime state. */
  reset(): Promise<void> {
    if (this.state.machine.destroyed) return Promise.reject(new Error('Le runtime Sighty est déjà détruit.'))
    if (!this.state.machine.initialized) return Promise.reject(new Error('Le runtime Sighty n’est pas initialisé.'))
    return this.enqueueOperation(() => this.mutations.resetNow())
  }

  /**
   * Applies one mutation request, one operation or an ordered list, using the
   * selected policy. The request is validated once and published entire or not
   * at all.
   */
  mutate(
    request: SightyMutationRequest<SceneKey, SlotName>,
    policy: SightyMutationReloadPolicy = 'preserve',
  ): Promise<boolean> {
    if (this.state.machine.destroyed) return Promise.reject(new Error('Le runtime Sighty est déjà détruit.'))
    if (!this.state.machine.initialized) return Promise.reject(new Error('Le runtime Sighty n’est pas initialisé.'))
    const mutations = toMutationList(request)
    if (mutations.length === 0) {
      return Promise.reject(new Error('La demande de mutation Sighty ne contient aucune opération.'))
    }
    return this.enqueueOperation(() => this.mutations.mutateNow(mutations, policy))
  }

  /** Returns the scene selected in one public slot. */
  getMountedSceneKey(slotName: SlotName): SceneKey | undefined {
    return this.composition.getMountedSceneKey(slotName)
  }

  /** Subscribes to selection changes in one public slot name. */
  onSlotChange(slotName: SlotName, listener: SightyRuntimeSlotChangeListener<SceneKey>): () => void {
    const listeners = this.state.slotChangeListeners.get(slotName) ?? new Set()
    listeners.add(listener)
    this.state.slotChangeListeners.set(slotName, listeners)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) this.state.slotChangeListeners.delete(slotName)
    }
  }

  /** Starts an active scene occurrence and all active scenes nested beneath it. */
  play(sceneKey: SceneKey): Promise<void> {
    return this.enqueueOperation(() => this.playNow(sceneKey))
  }

  /** Starts selected scene occurrences in authored order. */
  playAll(sceneKeys: readonly SceneKey[] = this.state.views.sceneKeys): Promise<void> {
    return this.enqueueOperation(async () => {
      this.requireInitialized()
      for (const sceneKey of sceneKeys) await this.playOneNow(sceneKey)
    })
  }

  /** Starts an active scene occurrence and the active scenes nested beneath its view. */
  private async playNow(sceneKey: SceneKey): Promise<void> {
    this.requireInitialized()

    let instance: CodPlayInstance | undefined
    let viewPath: string | undefined
    if (sceneKey === this.state.views.layoutSceneKey()) {
      const layoutEntry = this.state.views.layoutEntry
      if (layoutEntry === undefined) throw new Error('La vue layout Sighty est absente.')
      instance = this.occurrences.getInstanceAt(layoutEntry.path)
      viewPath = layoutEntry.path
    } else {
      const selections = [...this.state.machine.composition.selections.values()]
        .filter((selection) => selection.sceneKey === sceneKey)
      const selection = selections.length === 1 ? selections[0] : undefined
      instance = selection === undefined ? undefined : this.occurrences.getInstanceForSelection(selection)
      viewPath = selection?.sceneEntry.path
    }

    if (instance === undefined) throw new Error(`L’instance Sighty ${sceneKey} est absente.`)
    if (viewPath === undefined) {
      await instance.telco.play()
      return
    }
    const descendants = [...this.state.machine.composition.selections.values()]
      .filter((selection) => selection.sceneEntry.parentViews.some((parent) => parent.path === viewPath))
      .sort((first, second) => first.sceneEntry.parentViews.length - second.sceneEntry.parentViews.length)
    const childInstances = descendants.map((selection) => {
      const child = this.occurrences.getInstanceForSelection(selection)
      if (child === undefined) throw new Error(`L’instance Sighty ${selection.sceneKey} est absente.`)
      return child
    })
    await instance.telco.play()
    for (const child of childInstances) await child.telco.play()
  }

  /** Starts one active occurrence without traversing its nested selections. */
  private async playOneNow(sceneKey: SceneKey): Promise<void> {
    const instance = this.getInstance(sceneKey)
    if (instance === undefined) throw new Error(`L’instance Sighty ${sceneKey} est absente.`)
    await instance.telco.play()
  }

  /** Releases mounts, subscriptions, occurrences, resources and the owner. */
  destroy(): void {
    if (this.state.machine.destroyed) return
    this.state.machine.destroy()
    this.bindings.closeAllBindings()
    this.occurrences.stopObserving()
    this.state.publicEventChannel.clear()
    this.composition.detachAllMounts()
    this.state.machine.clearComposition(this.state.machine.composition.layoutPath)
    this.occurrences.destroyInstances()
    this.state.pluginPorts.clear()
    this.state.owner.preload.release(this.registry.addresses())
    this.state.owner.destroy()
    this.state.slotChangeListeners.clear()
  }

  /** Ensures one operation runs only on a live initialized runtime. */
  private requireInitialized(): void {
    if (this.state.machine.destroyed) throw new Error('Le runtime Sighty est déjà détruit.')
    if (!this.state.machine.initialized) throw new Error('Le runtime Sighty n’est pas initialisé.')
  }

  /** Ensures every referenced scene has one stable CodPlay instance identity. */
  private ensureInstanceIds(): void {
    for (const sceneKey of this.state.views.sceneKeys) {
      const instanceId = this.registry.instanceIdFor(sceneKey)
      if (typeof instanceId !== 'string' || instanceId.length === 0) {
        throw new Error(`L’identifiant d’instance Sighty de la scène ${sceneKey} est absent.`)
      }
    }
  }

  /** Notifies slot listeners while isolating listener failures. */
  private notifySlotChange(slotName: SlotName, sceneKey: SceneKey | undefined): void {
    for (const listener of [...(this.state.slotChangeListeners.get(slotName) ?? [])]) {
      try {
        listener(sceneKey)
      } catch (error: unknown) {
        reportWarning('SIGHTY_SLOT_LISTENER_FAILED', error)
      }
    }
  }
}

/** Turns a mutation request into the ordered list of its operations. */
function toMutationList<SceneKey extends string, SlotName extends string>(
  request: SightyMutationRequest<SceneKey, SlotName>,
): readonly SightyScenarioMutation<SceneKey, SlotName>[] {
  return isMutationList(request) ? request : [request]
}

/** Tells a list of operations from a single operation. */
function isMutationList<SceneKey extends string, SlotName extends string>(
  request: SightyMutationRequest<SceneKey, SlotName>,
): request is readonly SightyScenarioMutation<SceneKey, SlotName>[] {
  return Array.isArray(request)
}

/** Creates the runtime sub-surface owned by one Sighty facade. */
export function createSightyRuntime<SceneKey extends string = string, SlotName extends string = string>(
  scenario: SightyScenarioApi<SceneKey, SlotName>,
  options: SightyRuntimeOptions<SceneKey, SlotName>,
): SightyRuntimeApi<SceneKey, SlotName> {
  return new SightyRuntimeController({ ...options, scenario })
}

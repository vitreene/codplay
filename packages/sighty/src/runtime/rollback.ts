import type { CodPlayInstance } from 'codplay'
import type { SightyScenarioMutationResult } from '../scenario'
import { RuntimeBindingManager } from './binding-manager'
import { RuntimeCompositionManager } from './composition-manager'
import { RuntimeHostStyles } from './host-styles'
import { capturePlaybackState, restorePlaybackState } from './playback'
import { RuntimeSceneOccurrences } from './scene-occurrences'
import { RuntimeSceneResources } from './scene-resources'
import { SceneRegistry } from './scene-registry'
import { RuntimeSceneStyles } from './scene-styles'
import type { SightyRuntimeState } from './state'
import type { MountedState, RuntimeMutationSnapshot } from './types'
import type { RuntimeUndoLog } from './undo-log'

/**
 * Gives the runtime back what an attempt changed: the pristine state after an
 * incomplete initialization, and the composition, the occurrences and the
 * playback positions that a failed mutation had captured beforehand.
 */
export class RuntimeRollback<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Preloads the resources of the scene entries and releases those they leave behind. */
  private readonly resources: RuntimeSceneResources<SceneKey, SlotName>
  /** Creates, finds and destroys the CodPlay occurrences of scenes. */
  private readonly occurrences: RuntimeSceneOccurrences<SceneKey, SlotName>
  /** Stylesheets supplied by the host application, kept apart from those of scenes. */
  private readonly hostStyles: RuntimeHostStyles
  /** Installs and clears the stylesheets of the scenes. */
  private readonly sceneStyles: RuntimeSceneStyles<SceneKey>
  /** Undo log that records what the request being applied introduces, to undo it on failure. */
  private readonly log: RuntimeUndoLog
  /** Calculates and publishes the logical composition. */
  private readonly composition: RuntimeCompositionManager<SceneKey, SlotName>
  /** Opens and closes the event bindings between the runtime and the occurrences of the active selections. */
  private readonly bindings: RuntimeBindingManager<SceneKey, SlotName>

  /** Creates the rollback of one runtime over the parts it gives back. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    registry: SceneRegistry<SceneKey>,
    resources: RuntimeSceneResources<SceneKey, SlotName>,
    occurrences: RuntimeSceneOccurrences<SceneKey, SlotName>,
    hostStyles: RuntimeHostStyles,
    sceneStyles: RuntimeSceneStyles<SceneKey>,
    log: RuntimeUndoLog,
    composition: RuntimeCompositionManager<SceneKey, SlotName>,
    bindings: RuntimeBindingManager<SceneKey, SlotName>,
  ) {
    this.state = state
    this.registry = registry
    this.resources = resources
    this.occurrences = occurrences
    this.hostStyles = hostStyles
    this.sceneStyles = sceneStyles
    this.log = log
    this.composition = composition
    this.bindings = bindings
  }

  /** Restores the pristine runtime state after an incomplete initialization. */
  rollbackInitialization(): void {
    this.bindings.closeAllBindings()
    this.occurrences.stopObserving()
    this.composition.detachAllMounts()
    this.occurrences.destroyInstances()
    this.resources.releaseAll()
    this.hostStyles.clear()
    this.sceneStyles.clearAll()
    this.state.machine.resetContext()
    this.state.machine.clearComposition(this.state.views.layoutEntry?.path ?? '')
    this.composition.forgetGenerations()
    this.state.machine.markCreated()
  }

  /**
   * Captures the logical composition and the active occurrences before a
   * mutation. Scene data is not copied: the undo log restores it.
   */
  capture(): RuntimeMutationSnapshot<SceneKey, SlotName> {
    return {
      views: this.state.views.capture(),
      composition: this.state.machine.composition,
      context: this.state.machine.context,
      generationCounters: this.composition.captureGenerations(),
      instances: new Map(this.state.instances),
      instanceSceneKeys: new Map(this.state.instanceSceneKeys),
      presentation: this.composition.capturePresentation(),
      playback: this.capturePlaybackStates(this.state.instances),
    }
  }

  /** Restores the scenario and index before rebuilding a failed mutation. */
  restoreAuthoring(
    result: SightyScenarioMutationResult<SceneKey, SlotName>,
    snapshot: RuntimeMutationSnapshot<SceneKey, SlotName>,
  ): void {
    this.state.scenario.restoreMutation(result)
    this.state.views.restore(snapshot.views)
    this.state.machine.restoreComposition(snapshot.composition)
    this.state.machine.restoreContext(snapshot.context)
    this.composition.restoreGenerations(snapshot.generationCounters)
  }

  /**
   * Restores instances, mounts, bindings and playback state, and undoes what the
   * attempt introduced. The undo log runs first: it gives back the occurrences a
   * replacement exchanged, so that what remains to be undone is only the
   * occurrences created by the composition itself, or all of them after a reload.
   */
  async restorePhysical(
    snapshot: RuntimeMutationSnapshot<SceneKey, SlotName>,
  ): Promise<void> {
    this.bindings.closeAllBindings()
    this.composition.detachAllMounts()
    this.occurrences.stopObserving()
    this.state.owner.preload.cancel()
    await this.log.rollback()

    const canReuseInstances = [...snapshot.instances].every(([occurrenceKey, instance]) =>
      this.state.instances.get(occurrenceKey) === instance,
    )
    if (canReuseInstances) {
      for (const [occurrenceKey, instance] of [...this.state.instances]) {
        if (snapshot.instances.get(occurrenceKey) === instance) continue
        this.occurrences.discardInstance(occurrenceKey)
      }
      this.occurrences.restoreSceneKeys(snapshot.instanceSceneKeys)
      for (const [occurrenceKey, instance] of snapshot.instances) {
        const sceneKey = snapshot.instanceSceneKeys.get(occurrenceKey)
        if (sceneKey !== undefined) this.occurrences.observeInstance(instance, sceneKey)
      }
    } else {
      this.occurrences.destroyInstances()
      this.createSnapshotInstances(snapshot)
      this.hostStyles.install()
      this.sceneStyles.installAll()
    }

    this.composition.restorePresentation(snapshot.presentation)
    this.state.machine.restoreComposition(snapshot.composition)
    this.bindings.openLayoutBinding()
    this.bindings.openBindings([...snapshot.composition.selections.values()])
    this.state.machine.markInitialized()
    await this.restorePlaybackStates(snapshot.playback)
  }

  /** Captures the playback position and active state of every occurrence. */
  private capturePlaybackStates(
    instances: ReadonlyMap<string, CodPlayInstance>,
  ): ReadonlyMap<string, MountedState> {
    const states = new Map<string, MountedState>()
    for (const [occurrenceKey, instance] of instances) {
      states.set(occurrenceKey, capturePlaybackState(instance))
    }
    return states
  }

  /** Recreates exactly the occurrences that existed before a destructive reload. */
  private createSnapshotInstances(
    snapshot: RuntimeMutationSnapshot<SceneKey, SlotName>,
  ): void {
    for (const occurrenceKey of snapshot.instances.keys()) {
      const sceneKey = snapshot.instanceSceneKeys.get(occurrenceKey)
      if (sceneKey === undefined) throw new Error(`La scène de l’occurrence Sighty ${occurrenceKey} manque pendant la restauration.`)
      const entry = this.registry.get(sceneKey)
      if (entry === undefined) throw new Error(`Le build Sighty ${sceneKey} manque pendant la restauration.`)
      this.occurrences.createInstance(occurrenceKey, sceneKey, entry.build)
    }
  }

  /** Restores every occurrence position, rate and active playback state. */
  private async restorePlaybackStates(states: ReadonlyMap<string, MountedState>): Promise<void> {
    for (const [occurrenceKey, playback] of states) {
      const instance = this.state.instances.get(occurrenceKey)
      if (instance === undefined) continue
      await restorePlaybackState(instance, playback)
    }
  }
}

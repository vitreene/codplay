import { createSelection, resolveSceneEntry } from '../navigation/composition'
import type { ActiveSelection } from '../navigation/types'
import type {
  SightyMutationReloadPolicy,
  SightyScenarioMutation,
} from '../types'
import type { SightyScenarioMutationResult } from '../scenario'
import { assertRuntimeAlive, reportWarning } from './helpers'
import { RuntimeBindingManager } from './binding-manager'
import { RuntimeCompositionManager } from './composition-manager'
import { RuntimeNavigationGuards } from './navigation-guards'
import { RuntimeNavigationManager } from './navigation-manager'
import { RuntimeSceneOccurrences } from './scene-occurrences'
import { RuntimeSceneReplacement } from './scene-replacement'
import { RuntimeScenePreparation } from './scene-preparation'
import { RuntimeSceneResources } from './scene-resources'
import { RuntimeRollback } from './rollback'
import type { SceneEntry } from './scene-registry'
import { RuntimeTransitionManager } from './transition-manager'
import type { RuntimeUndoLog } from './undo-log'
import type { SightyRuntimeState } from './state'

/**
 * Owns versioned scenario mutations, reset and rollback. A mutation request is
 * validated once, as a whole, before anything is touched; what the attempt then
 * introduces in the registry, in preload and in the stylesheet slots is
 * recorded in the undo log, and a failure undoes exactly that.
 */
export class RuntimeMutationManager<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Prepares scene entries: compilation, libraries and stylesheets. */
  private readonly preparation: RuntimeScenePreparation<SceneKey, SlotName>
  /** Preloads the resources of the scene entries and releases those they leave behind. */
  private readonly resources: RuntimeSceneResources<SceneKey, SlotName>
  /** Creates, finds and destroys the CodPlay occurrences of scenes. */
  private readonly occurrences: RuntimeSceneOccurrences<SceneKey, SlotName>
  /** Replaces the scene of occurrences that are already running. */
  private readonly replacement: RuntimeSceneReplacement<SceneKey, SlotName>
  /** Undo log that records what the request being applied introduces, to undo it on failure. */
  private readonly log: RuntimeUndoLog
  /** Calculates and publishes the logical composition. */
  private readonly composition: RuntimeCompositionManager<SceneKey, SlotName>
  /** Opens and closes the event bindings between the runtime and the occurrences of the active selections. */
  private readonly bindings: RuntimeBindingManager<SceneKey, SlotName>
  /** Resolves access to the composition a request produces and delivers its entry events. */
  private readonly navigation: RuntimeNavigationManager<SceneKey, SlotName>
  /** Decides whether a view may be entered or left, from the conditions the scenario declares. */
  private readonly guards: RuntimeNavigationGuards<SceneKey, SlotName>
  /** Runs the move from one composition to the next. */
  private readonly transitions: RuntimeTransitionManager<SceneKey, SlotName>
  /** Gives the runtime back what a failed initialization or mutation changed. */
  private readonly rollback: RuntimeRollback<SceneKey, SlotName>
  /** Gives every scene the views designate its CodPlay instance identifier. */
  private readonly ensureInstanceIds: () => void

  /** Creates a mutation manager over all runtime coordination boundaries. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    preparation: RuntimeScenePreparation<SceneKey, SlotName>,
    resources: RuntimeSceneResources<SceneKey, SlotName>,
    occurrences: RuntimeSceneOccurrences<SceneKey, SlotName>,
    replacement: RuntimeSceneReplacement<SceneKey, SlotName>,
    log: RuntimeUndoLog,
    composition: RuntimeCompositionManager<SceneKey, SlotName>,
    bindings: RuntimeBindingManager<SceneKey, SlotName>,
    navigation: RuntimeNavigationManager<SceneKey, SlotName>,
    guards: RuntimeNavigationGuards<SceneKey, SlotName>,
    transitions: RuntimeTransitionManager<SceneKey, SlotName>,
    rollback: RuntimeRollback<SceneKey, SlotName>,
    ensureInstanceIds: () => void,
  ) {
    this.state = state
    this.preparation = preparation
    this.resources = resources
    this.occurrences = occurrences
    this.replacement = replacement
    this.log = log
    this.composition = composition
    this.bindings = bindings
    this.navigation = navigation
    this.guards = guards
    this.transitions = transitions
    this.rollback = rollback
    this.ensureInstanceIds = ensureInstanceIds
  }

  /** Resets initialized occurrences in place while retaining prepared resources. */
  async resetNow(): Promise<void> {
    this.bindings.closeAllBindings()
    this.composition.detachAllMounts()
    await this.occurrences.resetInstances()
    this.composition.forgetGenerations()
    this.state.machine.resetContext()
    this.state.machine.clearComposition(this.state.views.layoutEntry?.path ?? '')

    try {
      const resolved = await this.navigation.resolveAccessibleComposition(undefined, {
        name: 'runtime:reset',
      })
      if (resolved === undefined) throw new Error('La composition initiale Sighty est refusée après reset.')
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

  /**
   * Applies one mutation request, an ordered list of operations, and keeps it
   * atomic: the scenario is validated once, as a whole, and a failure at any
   * later point restores the previous version without leaving anything the
   * attempt introduced.
   *
   * The scenes a request adds are compiled before anything physical changes, so
   * an invalid scene is refused without disturbing the running composition. A
   * request that touches no view leaves the view index and the composition as
   * they are: a scene is an authored edit, not a moment of the playback.
   */
  async mutateNow(
    mutations: readonly SightyScenarioMutation<SceneKey, SlotName>[],
    policy: SightyMutationReloadPolicy,
  ): Promise<boolean> {
    const snapshot = this.rollback.capture()
    const result: SightyScenarioMutationResult<SceneKey, SlotName> = this.state.scenario.applyMutations(mutations)
    let compiledScenes: ReadonlyMap<SceneKey, SceneEntry<SceneKey>>
    try {
      compiledScenes = this.preparation.compileCatalogScenes(result.sceneChanges)
    } catch (error: unknown) {
      this.state.scenario.restoreMutation(result)
      throw error
    }
    this.log.begin()

    try {
      await this.applySceneChanges(result, compiledScenes, policy)
      assertRuntimeAlive(this.state)
      if (result.viewsChanged) {
        this.rebuildViewIndex()
        this.ensureInstanceIds()
      }

      if (policy === 'reset' || policy === 'reload') {
        if (policy === 'reload') await this.reloadResources()
        assertRuntimeAlive(this.state)
        await this.resetNow()
        assertRuntimeAlive(this.state)
        this.pruneUnusedScenes(snapshot.views.sceneKeys)
        this.log.commit()
        return true
      }
      if (!result.viewsChanged) {
        this.log.commit()
        return true
      }

      const target = this.resolvePreservedTarget()
      const resolved = await this.navigation.resolveAccessibleComposition(target, {
        name: 'runtime:mutation',
      })
      assertRuntimeAlive(this.state)
      if (resolved === undefined) throw new Error('La composition Sighty est refusée après mutation.')
      if (!await this.guards.allowsExit(this.state.machine.composition, resolved.selections, { name: 'runtime:mutation' })) {
        this.rollback.restoreAuthoring(result, snapshot)
        await this.log.rollback()
        return false
      }
      assertRuntimeAlive(this.state)
      await this.transitions.execute(resolved.selections, {
        entryBehavior: policy === 'rewind' ? 'rewind' : 'none',
        notify: true,
        deliverEnteredEvents: (selections) => this.navigation.deliverEnteredEvents(selections),
      })
      assertRuntimeAlive(this.state)
      this.pruneUnusedScenes(snapshot.views.sceneKeys)
      this.navigation.setActiveSelection(resolved.target, resolved.selections)
      this.log.commit()
      return true
    } catch (error: unknown) {
      this.rollback.restoreAuthoring(result, snapshot)
      if (this.state.machine.destroyed) {
        this.log.abandon()
        throw error
      }
      try {
        await this.rollback.restorePhysical(snapshot)
      } catch (restoreError: unknown) {
        this.state.machine.markCreated()
        reportWarning('SIGHTY_MUTATION_RESTORE_FAILED', restoreError)
      }
      throw error
    }
  }

  /**
   * Applies the scene operations of the request to the registry and to the
   * running occurrences: registers the scenes it added, retires those it
   * removed and replaces those it replaced, in the order it touched them.
   */
  private async applySceneChanges(
    result: SightyScenarioMutationResult<SceneKey, SlotName>,
    compiledScenes: ReadonlyMap<SceneKey, SceneEntry<SceneKey>>,
    policy: SightyMutationReloadPolicy,
  ): Promise<void> {
    for (const [sceneKey, change] of result.sceneChanges) {
      if (change === 'added') this.preparation.addScene(sceneKey, compiledScenes.get(sceneKey))
      else if (change === 'removed') this.preparation.removeScene(sceneKey)
      else await this.replacement.replace(sceneKey, compiledScenes.get(sceneKey), policy)
    }
  }

  /** Rebuilds the view index and what is derived from it after a request that changed the views. */
  private rebuildViewIndex(): void {
    this.state.views.rebuild(this.state.scenario.views)
  }

  /** Resolves the deepest still-declared selection for preserve mode. */
  private resolvePreservedTarget(): ActiveSelection<SceneKey, SlotName> | undefined {
    const activeView = this.navigation.active?.view
    const activePath = activeView !== undefined && 'path' in activeView ? activeView.path : undefined
    const previousSelections = [...this.state.machine.composition.selections.values()]
      .sort((left, right) => {
        const leftIsActive = left.entry.path === activePath
        const rightIsActive = right.entry.path === activePath
        if (leftIsActive !== rightIsActive) return leftIsActive ? -1 : 1
        return right.entry.path.length - left.entry.path.length
      })
    for (const previous of previousSelections) {
      const entry = this.state.views.index.entriesByPath.get(previous.entry.path)
      const slot = this.state.views.index.slotsByAddress.get(previous.slotAddress)
      if (entry === undefined || slot === undefined || entry.view.hidden === true) continue
      const sceneEntry = resolveSceneEntry(this.state.views.index, entry)
      if (sceneEntry?.view.view.scene !== previous.sceneKey) continue
      return createSelection(this.state.views.index, slot, entry, previous.generation)
    }
    return undefined
  }

  /** Reacquires known scene resources before a reload reset. */
  private async reloadResources(): Promise<void> {
    this.bindings.closeAllBindings()
    this.composition.detachAllMounts()
    this.occurrences.destroyInstances()
    this.occurrences.stopObserving()
    this.resources.releaseAll()
    await this.resources.preloadEntries(this.preparation.compileDirectScenes())
  }

  /**
   * Drops the occurrences of scenes no view designates any more, and the
   * builds, stylesheets and addresses of those the request left without a view:
   * the scenes designated before it, given by `previousSceneKeys`, and not now.
   */
  private pruneUnusedScenes(previousSceneKeys: readonly SceneKey[]): void {
    const used = new Set(this.state.views.sceneKeys)
    this.occurrences.destroyUnusedInstances(used)
    this.preparation.pruneOrphanedScenes(previousSceneKeys.filter((sceneKey) => !used.has(sceneKey)))
  }
}

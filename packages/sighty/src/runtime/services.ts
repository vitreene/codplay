import type { SightyScenarioStateApi } from '../types'
import { RuntimeBindingManager } from './binding-manager'
import { RuntimeCompositionManager } from './composition-manager'
import { RuntimeCouplingManager } from './coupling-manager'
import { RuntimeHostStyles } from './host-styles'
import { RuntimeMutationManager } from './mutation-manager'
import { RuntimeNavigationGuards } from './navigation-guards'
import { RuntimeNavigationManager } from './navigation-manager'
import { RuntimePresentationManager } from './presentation-manager'
import { RuntimeRollback } from './rollback'
import { RuntimeSceneEventGateway } from './scene-event-gateway'
import { RuntimeSceneOccurrences } from './scene-occurrences'
import { RuntimeScenePreparation } from './scene-preparation'
import { RuntimeSceneResources } from './scene-resources'
import { SceneRegistry, deriveSceneInstanceId } from './scene-registry'
import { RuntimeSceneReplacement } from './scene-replacement'
import { RuntimeSceneStyles } from './scene-styles'
import { SightyScenarioState } from './scenario-state'
import type { SightyRuntimeState } from './state'
import { RuntimeTransitionManager } from './transition-manager'
import type { DispatchRequest, SightyRuntimeOptions } from './types'
import { RuntimeUndoLog } from './undo-log'

/** The collaborators a runtime controller keeps once its services are wired. */
export type RuntimeServices<SceneKey extends string, SlotName extends string> = Readonly<{
  /** Registry of the scene entries, by scene key. */
  registry: SceneRegistry<SceneKey>
  /** Prepares scene entries: compilation, libraries and stylesheets. */
  preparation: RuntimeScenePreparation<SceneKey, SlotName>
  /** Preloads the resources of the scene entries and releases those they leave behind. */
  resources: RuntimeSceneResources<SceneKey, SlotName>
  /** Creates, finds and destroys the CodPlay occurrences of scenes. */
  occurrences: RuntimeSceneOccurrences<SceneKey, SlotName>
  /** Stylesheets supplied by the host application, kept apart from those of scenes. */
  hostStyles: RuntimeHostStyles
  /** Installs and clears the stylesheets of the scenes. */
  sceneStyles: RuntimeSceneStyles<SceneKey>
  /** Opens and closes the event bindings between the runtime and the occurrences of the active selections. */
  bindings: RuntimeBindingManager<SceneKey, SlotName>
  /** Calculates and publishes the logical composition. */
  composition: RuntimeCompositionManager<SceneKey, SlotName>
  /** Runs the move from one composition to the next. */
  transitions: RuntimeTransitionManager<SceneKey, SlotName>
  /** Navigation decisions for the active composition. */
  navigation: RuntimeNavigationManager<SceneKey, SlotName>
  /** Applies scenario mutations, resets and reloads. */
  mutations: RuntimeMutationManager<SceneKey, SlotName>
  /** Gives the runtime back what a failed initialization or mutation changed. */
  rollback: RuntimeRollback<SceneKey, SlotName>
  /** Read-only scenario state exposed through the public API. */
  scenarioState: SightyScenarioStateApi<SceneKey, SlotName>
}>

/** What the services ask of the controller that owns them, called when they need it. */
export type RuntimeServiceHooks<SceneKey extends string, SlotName extends string> = Readonly<{
  /** Submits an event of a scene occurrence to the runtime operation queue. */
  enqueue: (request: DispatchRequest<SceneKey>) => Promise<boolean>
  /** Tells the slot observers which scene a slot now shows. */
  notifySlotChange: (slotName: SlotName, sceneKey: SceneKey | undefined) => void
  /** Gives every scene the views designate its CodPlay instance identifier. */
  ensureInstanceIds: () => void
}>

/**
 * Builds the focused services of one runtime and connects them to one another.
 * The construction order is the dependency order: what a service needs is built
 * before it.
 */
export function createRuntimeServices<SceneKey extends string, SlotName extends string>(
  state: SightyRuntimeState<SceneKey, SlotName>,
  options: SightyRuntimeOptions<SceneKey, SlotName>,
  hooks: RuntimeServiceHooks<SceneKey, SlotName>,
): RuntimeServices<SceneKey, SlotName> {
  const undoLog = new RuntimeUndoLog()
  const registry = new SceneRegistry<SceneKey>(
    options.instanceIds,
    (sceneKey) => deriveSceneInstanceId(options.scenario.id, sceneKey),
    state.pluginDefinitions,
  )
  const sceneStyles = new RuntimeSceneStyles(state.owner, state.root, registry)
  const resources = new RuntimeSceneResources(state, registry, undoLog, sceneStyles)
  const preparation = new RuntimeScenePreparation(
    state,
    registry,
    undoLog,
    sceneStyles,
    resources,
    options.packagedScenes ?? new Map(),
  )
  const presentation = new RuntimePresentationManager(state, registry)
  const occurrences = new RuntimeSceneOccurrences(state, registry, preparation, undoLog, presentation)
  const hostStyles = new RuntimeHostStyles(
    state.owner,
    state.root,
    options.styles ?? [],
    () => state.machine.initialized,
  )
  const bindings = new RuntimeBindingManager(state, registry, hooks.enqueue)
  const events = new RuntimeSceneEventGateway(state, bindings, registry)
  const composition = new RuntimeCompositionManager(
    state,
    occurrences,
    bindings,
    presentation,
    hooks.notifySlotChange,
  )
  const transitions = new RuntimeTransitionManager(state, occurrences, composition)
  const couplings = new RuntimeCouplingManager(
    state,
    (binding) => bindings.isCurrentBinding(binding),
  )
  const guards = new RuntimeNavigationGuards(state, composition)
  const navigation = new RuntimeNavigationManager(
    state,
    composition,
    bindings,
    guards,
    couplings,
    transitions,
    events,
    registry,
  )
  const scenarioState = new SightyScenarioState({
    active: () => navigation.active,
    current: () => [...state.machine.composition.selections.values()].map((selection) => ({
      slotName: selection.slotName,
      view: { path: selection.entry.path },
      sceneKey: selection.sceneKey,
    })),
    context: () => state.machine.context,
    canAccess: (reference, event) => guards.canAccessView(reference, event),
    canExit: (reference, event) => guards.canExitView(reference, event),
  })
  navigation.setScenarioState(scenarioState)
  const replacement = new RuntimeSceneReplacement(state, preparation, occurrences, presentation, bindings)
  const rollback = new RuntimeRollback(
    state,
    registry,
    resources,
    occurrences,
    hostStyles,
    sceneStyles,
    undoLog,
    composition,
    bindings,
  )
  const mutations = new RuntimeMutationManager(
    state,
    preparation,
    resources,
    occurrences,
    replacement,
    undoLog,
    composition,
    bindings,
    navigation,
    guards,
    transitions,
    rollback,
    hooks.ensureInstanceIds,
  )
  return {
    registry,
    preparation,
    resources,
    occurrences,
    hostStyles,
    sceneStyles,
    bindings,
    composition,
    transitions,
    navigation,
    mutations,
    rollback,
    scenarioState,
  }
}

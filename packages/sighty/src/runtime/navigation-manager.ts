import { resolveAccessCondition } from '../navigation/conditions'
import { createSelection, resolveRouteTarget } from '../navigation/composition'
import { findContainingSlot, getStartEntry, isPathPrefix } from '../navigation/graph-index'
import { resolveActionCandidates } from '../navigation/resolver'
import { sameSelection } from '../navigation/transition'
import type { ActiveSelection } from '../navigation/types'
import type {
  SightyActionKey,
  SightyActionHandler,
  SightyRuntimeEvent,
  SightyRouteTarget,
  SightyScenarioSelection,
  SightyScenarioStateApi,
} from '../types'
import { reportWarning } from './helpers'
import { RuntimeBindingManager } from './binding-manager'
import { RuntimeCompositionManager } from './composition-manager'
import { RuntimeCouplingManager } from './coupling-manager'
import { RuntimeNavigationGuards } from './navigation-guards'
import { RuntimeSceneEventGateway } from './scene-event-gateway'
import type { SceneRegistry } from './scene-registry'
import { RuntimeTransitionManager } from './transition-manager'
import type { SightyRuntimeState } from './state'
import type {
  DispatchRequest,
} from './types'

/** Coordinates event routing, conditions, actions and declared entry events. */
export class RuntimeNavigationManager<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Calculates and publishes the logical composition. */
  private readonly composition: RuntimeCompositionManager<SceneKey, SlotName>
  /** Opens and closes the event bindings between the runtime and the occurrences of the active selections. */
  private readonly bindings: RuntimeBindingManager<SceneKey, SlotName>
  /** Decides whether a view may be entered or left, from the conditions the scenario declares. */
  private readonly guards: RuntimeNavigationGuards<SceneKey, SlotName>
  /** Runs the commands of the couplings declared between slots. */
  private readonly couplings: RuntimeCouplingManager<SceneKey, SlotName>
  /** Runs the move from one composition to the next. */
  private readonly transitions: RuntimeTransitionManager<SceneKey, SlotName>
  /** Gateway through which the events of scene occurrences reach the runtime. */
  private readonly events: RuntimeSceneEventGateway<SceneKey, SlotName>
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Scenario state surface given by the controller; absent until it is set. */
  private scenarioState: SightyScenarioStateApi<SceneKey, SlotName> | undefined
  /** Selection that the navigation currently follows. */
  private activePointer: ActiveSelection<SceneKey, SlotName> | undefined

  /** Creates a navigation manager over the shared state and runtime boundaries. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    composition: RuntimeCompositionManager<SceneKey, SlotName>,
    bindings: RuntimeBindingManager<SceneKey, SlotName>,
    guards: RuntimeNavigationGuards<SceneKey, SlotName>,
    couplings: RuntimeCouplingManager<SceneKey, SlotName>,
    transitions: RuntimeTransitionManager<SceneKey, SlotName>,
    events: RuntimeSceneEventGateway<SceneKey, SlotName>,
    registry: SceneRegistry<SceneKey>,
  ) {
    this.registry = registry
    this.state = state
    this.composition = composition
    this.bindings = bindings
    this.guards = guards
    this.couplings = couplings
    this.transitions = transitions
    this.events = events
  }

  /** Connects the shared progression reader used by external action handlers. */
  setScenarioState(scenarioState: SightyScenarioStateApi<SceneKey, SlotName>): void {
    this.scenarioState = scenarioState
  }

  /** Returns the current scene selection followed by Sighty's navigation pointer. */
  get active(): SightyScenarioSelection<SceneKey, SlotName> | undefined {
    const current = this.currentPointerSelection()
    if (current === undefined) return undefined
    return {
      slotName: current.slotName,
      view: { path: current.entry.path },
      sceneKey: current.sceneKey,
    }
  }

  /** Points scenario state at the target committed by the latest composition. */
  setActiveSelection(
    target: ActiveSelection<SceneKey, SlotName> | undefined,
    selections: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>,
  ): void {
    this.activePointer = this.findActiveSelection(target, selections)
  }

  /** Resolves one admitted event and executes its first valid authored action. */
  async dispatchNow(request: DispatchRequest<SceneKey>): Promise<boolean> {
    if (!this.isAdmissibleRequest(request)) return false
    if (await this.couplings.dispatch(request)) return true

    const candidates = resolveActionCandidates(this.state.machine.composition, request.event)
    for (const candidate of candidates) {
      const { action } = candidate
      if (action.go !== undefined) {
        const rawTarget = this.resolveNavigationTarget(action.go, candidate.selection, 0, true)
        if (rawTarget === undefined) {
          if ('direction' in action.go) continue
          return false
        }
        const target = this.composition.withCurrentGeneration(rawTarget)
        const resolved = await this.resolveAccessibleComposition(target, request.event)
        if (resolved === undefined) return false
        if (!await this.guards.allowsExit(this.state.machine.composition, resolved.selections, request.event)) return false
        await this.transitions.execute(resolved.selections, {
          entryBehavior: 'show',
          notify: true,
          deliverEnteredEvents: (selections) => this.deliverEnteredEvents(selections),
        })
        this.setActiveSelection(resolved.target, resolved.selections)
      }

      if (action.reset !== undefined) await this.applyReset(action.reset)

      if (action.action !== undefined) {
        const activeSelection = this.state.machine.composition.selections.get(candidate.selection.slotAddress)
          ?? candidate.selection
        await this.executeAction(action.action, request.event, activeSelection)
      }
      return action.go !== undefined || action.reset !== undefined || action.action !== undefined
    }
    return false
  }

  /** Determines whether an incoming request can change the active composition. */
  isTransitionRequest(request: DispatchRequest<SceneKey>): boolean {
    if (!this.isAdmissibleRequest(request)) return false
    if (this.couplings.hasMatch(request)) return false
    return resolveActionCandidates(this.state.machine.composition, request.event)
      .some((candidate) => candidate.action.go !== undefined)
  }

  /** Checks the binding or external source before any route resolution occurs. */
  private isAdmissibleRequest(request: DispatchRequest<SceneKey>): boolean {
    if (request.binding !== undefined) return this.bindings.isCurrentBinding(request.binding)
    return request.event.sourceSceneKey === undefined
      || this.bindings.isAdmissibleExternalSource(request.event.sourceSceneKey)
  }

  /** Resolves a target and redirects denied entries through their declared escape. */
  async resolveAccessibleComposition(
    target: ActiveSelection<SceneKey, SlotName> | undefined,
    event: SightyRuntimeEvent<SceneKey>,
  ): Promise<Readonly<{
    target: ActiveSelection<SceneKey, SlotName> | undefined
    selections: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>
  }> | undefined> {
    let candidateTarget = target
    const visited = new Set<string>()

    for (;;) {
      const desired = this.composition.buildDesiredComposition(candidateTarget)
      const denied = await this.guards.findDeniedSelection(desired, event)
      if (denied === undefined) return { target: candidateTarget, selections: desired }

      const access = resolveAccessCondition(denied)
      if (access === undefined) return { target: candidateTarget, selections: desired }
      const fallback = access.onDenied === undefined
        ? this.resolveNavigationTarget({ direction: 'next' }, denied, 0)
        : this.resolveNavigationTarget(access.onDenied, denied, 0)
      if (fallback === undefined) {
        reportWarning(
          'SIGHTY_ACCESS_DENIED',
          `La vue Sighty « ${denied.entry.path} » est refusée et ne possède aucune échappatoire résolue.`,
        )
        return undefined
      }
      const visitKey = `${denied.slotAddress}:${fallback.entry.path}`
      if (visited.has(visitKey)) {
        reportWarning(
          'SIGHTY_ACCESS_REDIRECT_LOOP',
          `Les échappatoires d'accès Sighty forment une boucle autour de « ${denied.entry.path} ».`,
        )
        return undefined
      }
      visited.add(visitKey)
      candidateTarget = this.composition.withCurrentGeneration(fallback)
    }
  }

  /** Finds the routed view or the initial graph branch in one composition. */
  private findActiveSelection(
    target: ActiveSelection<SceneKey, SlotName> | undefined,
    selections: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>,
  ): ActiveSelection<SceneKey, SlotName> | undefined {
    if (target !== undefined) {
      const routed = selections.get(target.slotAddress)
      if (routed !== undefined && isPathPrefix(target.entry.path, routed.entry.path)) return routed
    }

    const branchPath = target?.entry.path ?? this.state.views.initialAnchor?.path
    const candidates = [...selections.values()].filter((selection) => (
      branchPath === undefined || isPathPrefix(branchPath, selection.entry.path)
    ))
    candidates.sort((left, right) => right.entry.path.length - left.entry.path.length)
    return candidates[0]
  }

  /** Resolves directional movement from the current pointer, bubbling at graph edges. */
  private resolveNavigationTarget(
    target: SightyRouteTarget,
    selection: ActiveSelection<SceneKey, SlotName>,
    generation: number,
    usePointer = false,
  ): ActiveSelection<SceneKey, SlotName> | undefined {
    if ('direction' in target && (target.direction === 'next' || target.direction === 'previous')) {
      const origin = usePointer ? this.currentPointerSelection() : selection
      return origin === undefined ? undefined : this.resolvePointer(target.direction, origin, generation)
    }
    return resolveRouteTarget(this.state.views.index, target, selection, generation)
  }

  /** Reads the pointer only while its view remains the active slot selection. */
  private currentPointerSelection(): ActiveSelection<SceneKey, SlotName> | undefined {
    if (this.activePointer === undefined) return undefined
    const current = this.state.machine.composition.selections.get(this.activePointer.slotAddress)
    return current !== undefined && sameSelection(current, this.activePointer) ? current : undefined
  }

  /** Advances the active selection locally, then searches each parent graph. */
  private resolvePointer(
    direction: 'next' | 'previous',
    selection: ActiveSelection<SceneKey, SlotName>,
    generation: number,
  ): ActiveSelection<SceneKey, SlotName> | undefined {
    const local = resolveRouteTarget(this.state.views.index, { direction }, selection, generation)
    if (local !== undefined) return local

    const offset = direction === 'next' ? 1 : -1
    for (const parent of [...selection.entry.parentViews].reverse()) {
      const graph = this.state.views.index.graphs.get(parent.graphPath)
      const parentIndex = graph?.entries.findIndex((entry) => entry.path === parent.path) ?? -1
      if (graph === undefined || parentIndex < 0) continue

      const adjacent = graph.entries[parentIndex + offset]
      if (adjacent === undefined) continue

      const slot = this.state.views.index.slotsByAddress.get(`${adjacent.path}/${selection.slotName}`)
      if (slot !== undefined) {
        const targetEntry = direction === 'next'
          ? getStartEntry(this.state.views.index, slot.graphPath)
          : this.state.views.index.graphs.get(slot.graphPath)?.entries.at(-1)
        if (targetEntry !== undefined) {
          return createSelection(this.state.views.index, slot, targetEntry, generation)
        }
      }

      const containingSlot = findContainingSlot(this.state.views.index, adjacent.path)
      if (containingSlot !== undefined) {
        return createSelection(this.state.views.index, containingSlot, adjacent, generation)
      }
    }

    return undefined
  }

  /** Applies one context patch for guards and action handlers. */
  async applyContextPatch(patch: Readonly<Record<string, unknown>>): Promise<void> {
    this.state.machine.patchContext(patch)
  }

  /** Applies reset keys after routing and before the authored action handler. */
  private async applyReset(keys: readonly string[]): Promise<void> {
    if (keys.includes('all') || keys.includes('context')) {
      this.state.machine.resetContext()
    }

    if (keys.length === 0) return
    const retainedSceneKeys = new Set(this.state.instanceSceneKeys.values())
    for (const sceneKey of retainedSceneKeys) {
      const onReset = this.registry.get(sceneKey)?.onReset
      if (onReset === undefined) continue
      const eventime = onReset(keys)
      if (eventime === undefined) continue
      await this.events.sendToExistingSceneOccurrences(sceneKey, eventime)
    }
  }

  /** Delivers declared entry events to newly admitted selections. */
  async deliverEnteredEvents(
    selections: readonly ActiveSelection<SceneKey, SlotName>[],
  ): Promise<void> {
    for (const selection of selections) {
      const entry = selection.entry.view.entry
      if (entry === undefined) continue
      const eventimes = Array.isArray(entry) ? entry : [entry]
      for (const eventime of eventimes) await this.events.sendToBinding(selection, eventime)
    }
  }

  /** Executes one scenario action after its declared route is active. */
  async executeAction(
    action: SightyActionKey | SightyActionHandler<SceneKey, SlotName>,
    event: SightyRuntimeEvent<SceneKey>,
    selection: ActiveSelection<SceneKey, SlotName>,
  ): Promise<void> {
    const handler = typeof action === 'function' ? action : this.state.scenario.actions[action]
    if (handler === undefined) {
      throw new Error(`L'action Sighty « ${action} » n'est pas définie dans scenario.actions.`)
    }

    const resolvedData = this.guards.resolveData(selection)
    await handler({
      event,
      data: resolvedData,
      context: this.state.machine.context,
      state: this.guards.readState(selection),
      scenarioState: this.requireScenarioState(),
      updateContext: (patch) => this.applyContextPatch(patch),
      send: (sceneKey, eventime, target) => this.events.sendToActiveScene(sceneKey, eventime, target),
    })
  }

  /** Returns the helper installed by the runtime controller. */
  private requireScenarioState(): SightyScenarioStateApi<SceneKey, SlotName> {
    if (this.scenarioState === undefined) {
      throw new Error('Le runtime Sighty n’a pas connecté son état de scénario.')
    }
    return this.scenarioState
  }
}

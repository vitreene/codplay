import { resolveAccessCondition, resolveExitCondition } from '../navigation/conditions'
import { resolveRouteTarget } from '../navigation/composition'
import { resolveViewData } from '../navigation/data'
import { sameSelection } from '../navigation/transition'
import type { ActiveComposition, ActiveSelection } from '../navigation/types'
import type {
  SightyCondition,
  SightyConditionContext,
  SightyRuntimeEvent,
  SightyViewReference,
} from '../types'
import { occurrenceKeyForSelection, reportWarning } from './helpers'
import { RuntimeCompositionManager } from './composition-manager'
import type { SightyRuntimeState } from './state'

/**
 * Decides whether a view may be entered or left: evaluates the access and exit
 * conditions the scenario declares, inline or by the name of one of its
 * `guards` (spec § 3.4 and 7.3), and reads the data and the state a condition
 * sees.
 */
export class RuntimeNavigationGuards<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Calculates and publishes the logical composition. */
  private readonly composition: RuntimeCompositionManager<SceneKey, SlotName>

  /** Creates the guards of one runtime over its state and its composition. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    composition: RuntimeCompositionManager<SceneKey, SlotName>,
  ) {
    this.state = state
    this.composition = composition
  }

  /** Finds the first newly admitted selection whose access condition refuses it. */
  async findDeniedSelection(
    desired: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>,
    event: SightyRuntimeEvent<SceneKey>,
  ): Promise<ActiveSelection<SceneKey, SlotName> | undefined> {
    for (const selection of desired.values()) {
      const current = this.state.machine.composition.selections.get(selection.slotAddress)
      if (current !== undefined && sameSelection(current, selection)) continue
      if (!await this.allowsAccess(selection, event)) return selection
    }
    return undefined
  }

  /** Blocks a transition when an outgoing view exit condition is false. */
  async allowsExit(
    previous: ActiveComposition<SceneKey, SlotName>,
    desired: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>,
    event: SightyRuntimeEvent<SceneKey>,
  ): Promise<boolean> {
    const checked = new Set<string>()

    for (const selection of previous.selections.values()) {
      const exit = resolveExitCondition(selection)
      const nextSelection = desired.get(selection.slotAddress)
      if (exit === undefined || (nextSelection !== undefined && sameSelection(selection, nextSelection))) continue
      const checkKey = `${selection.slotAddress}:${exit.path}`
      if (checked.has(checkKey)) continue
      checked.add(checkKey)
      if (!await this.allowsExitForSelection(selection, event, exit)) {
        reportWarning(
          'SIGHTY_EXIT_BLOCKED',
          `La sortie de la vue Sighty « ${exit.path} » est bloquée par sa condition.`,
        )
        return false
      }
    }
    return true
  }

  /** Answers whether one authored view is admitted by its access condition. */
  async canAccessView(
    reference: SightyViewReference,
    event: SightyRuntimeEvent<SceneKey>,
  ): Promise<boolean> {
    const target = resolveRouteTarget(this.state.views.index, reference, undefined, 0)
    if (target === undefined) return false
    return this.allowsAccess(this.composition.withCurrentGeneration(target), event)
  }

  /** Answers whether an active authored view passes its exit condition. */
  async canExitView(
    reference: SightyViewReference,
    event: SightyRuntimeEvent<SceneKey>,
  ): Promise<boolean> {
    const target = resolveRouteTarget(this.state.views.index, reference, undefined, 0)
    if (target === undefined) return false
    const current = this.state.machine.composition.selections.get(target.slotAddress)
    if (current === undefined || !sameSelection(current, target)) return false
    return this.allowsExitForSelection(current, event)
  }

  /** Reuses the navigation admission rule for active and incoming selections. */
  private async allowsAccess(
    selection: ActiveSelection<SceneKey, SlotName>,
    event: SightyRuntimeEvent<SceneKey>,
  ): Promise<boolean> {
    const current = this.state.machine.composition.selections.get(selection.slotAddress)
    if (current !== undefined && sameSelection(current, selection)) return true
    const access = resolveAccessCondition(selection)
    return access === undefined || this.evaluateCondition(access.condition, selection, event)
  }

  /** Evaluates one active selection's resolved exit condition. */
  private async allowsExitForSelection(
    selection: ActiveSelection<SceneKey, SlotName>,
    event: SightyRuntimeEvent<SceneKey>,
    exit = resolveExitCondition(selection),
  ): Promise<boolean> {
    return exit === undefined || this.evaluateCondition(exit.condition, selection, event)
  }

  /** Evaluates one inline guard or a guard named by the scenario. */
  async evaluateCondition(
    condition: SightyCondition<SceneKey>,
    selection: ActiveSelection<SceneKey, SlotName>,
    event: SightyRuntimeEvent<SceneKey>,
  ): Promise<boolean> {
    const evaluator = typeof condition === 'function' ? condition : this.state.scenario.guards[condition]
    if (evaluator === undefined) {
      throw new Error(`Le guard Sighty « ${String(condition)} » n'est pas défini dans scenario.guards.`)
    }
    const resolvedData = this.resolveData(selection)
    const conditionContext: SightyConditionContext<SceneKey> = {
      event: {
        name: event.name,
        ...(event.sourceSceneKey === undefined ? {} : { sourceSceneKey: event.sourceSceneKey }),
        ...(event.timeMs === undefined ? {} : { timeMs: event.timeMs }),
        ...(event.data === undefined ? {} : { data: event.data }),
      },
      sceneKey: selection.sceneKey,
      data: resolvedData,
      context: this.state.machine.context,
      state: this.readState(selection),
    }
    return Boolean(await evaluator(conditionContext))
  }

  /** Resolves static data visible from one active selection. */
  resolveData(selection: ActiveSelection<SceneKey, SlotName>): Readonly<Record<string, unknown>> {
    return resolveViewData(selection, this.state.scenario.data)
  }

  /** Reads the current logical state exposed by one CodPlay instance snapshot. */
  readState(selection: ActiveSelection<SceneKey, SlotName>): Readonly<Record<string, unknown>> {
    const snapshot = this.state.instances.get(occurrenceKeyForSelection(selection))?.snapshot.get()
    if (snapshot === null || snapshot === undefined) return {}
    const state: Record<string, unknown> = {}
    for (const item of snapshot.states) Object.assign(state, item.state)
    return state
  }
}

import type { CodPlayPublicEvent } from 'codplay'
import type { ActiveSelection } from '../navigation/types'
import type { SightyPublicEvent } from '../public-events'
import { occurrenceKeyForSelection, reportWarning } from './helpers'
import type { DispatchRequest, RuntimeBinding } from './types'
import type { SightyRuntimeState } from './state'
import type { SceneRegistry } from './scene-registry'
import { isPluginSerializableValue, pluginInterfaceAllows, type SightyPluginMessage } from '../plugins/plugin-port'

/**
 * Generation of the permanent layout binding. The layout occurrence lives as
 * long as the initialized runtime, and a reset or a reload reopens its binding
 * rather than versioning it: it never has another generation.
 */
const LAYOUT_GENERATION = 1

/** Owns active scene-event subscriptions and their generation validation. */
export class RuntimeBindingManager<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Scene metadata that identifies registered plugin components. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Submits an event of a scene occurrence to the runtime operation queue. */
  private readonly enqueue: (request: DispatchRequest<SceneKey>) => Promise<boolean>

  /** Creates a binding manager over one runtime state and event queue. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    registry: SceneRegistry<SceneKey>,
    enqueue: (request: DispatchRequest<SceneKey>) => Promise<boolean>,
  ) {
    this.state = state
    this.registry = registry
    this.enqueue = enqueue
  }

  /** Adapts one active CodPlay event, publishes it and queues it for routing. */
  receivePublicEvent(binding: RuntimeBinding<SceneKey>, event: CodPlayPublicEvent): void {
    if (!this.isCurrentBinding(binding)) return
    const publicEvent: SightyPublicEvent<SceneKey> = {
      name: event.name,
      sourceSceneKey: binding.sceneKey,
      timeMs: event.timeMs,
      data: event.data,
    }
    const task = this.enqueue({ event: publicEvent, binding })
    for (const error of this.state.publicEventChannel.publish(publicEvent)) {
      reportWarning('SIGHTY_EVENT_LISTENER_FAILED', error)
    }
    void task.catch((error: unknown) => {
      if (!this.state.machine.destroyed) reportWarning('SIGHTY_NAVIGATION_FAILED', error)
    })
  }

  /** Rejects an event captured from a selection whose generation has ended. */
  isCurrentBinding(binding: RuntimeBinding<SceneKey>): boolean {
    if (this.state.machine.destroyed) return false
    const active = this.state.activeBindings.get(binding.slotAddress)
    if (
      active === undefined
      || active.occurrenceKey !== binding.occurrenceKey
      || active.sceneKey !== binding.sceneKey
      || active.generation !== binding.generation
    ) return false
    if (binding.slotAddress === (this.state.views.layoutEntry?.path ?? 'layout')) {
      return binding.occurrenceKey === (this.state.views.layoutEntry?.path ?? 'layout')
        && binding.sceneKey === this.state.views.layoutSceneKey()
    }
    const selection = this.state.machine.composition.selections.get(binding.slotAddress)
    return selection?.sceneKey === binding.sceneKey
      && selection.generation === binding.generation
      && occurrenceKeyForSelection(selection) === binding.occurrenceKey
  }

  /** Accepts an external source only when exactly one active binding owns it. */
  isAdmissibleExternalSource(sceneKey: SceneKey): boolean {
    const bindings = this.findActiveBindings(sceneKey)
    return bindings.length === 1 && this.isCurrentBinding(bindings[0])
  }

  /** Opens the permanent binding used by the authored layout scene. */
  openLayoutBinding(): void {
    this.openBinding({
      slotAddress: this.state.views.layoutEntry?.path ?? 'layout',
      occurrenceKey: this.state.views.layoutEntry?.path ?? 'layout',
      sceneKey: this.state.views.layoutSceneKey(),
      generation: LAYOUT_GENERATION,
    })
  }

  /** Opens event bindings for selections that entered the composition. */
  openBindings(selections: readonly ActiveSelection<SceneKey, SlotName>[]): void {
    for (const selection of selections) {
      this.openBinding({
        slotAddress: selection.slotAddress,
        occurrenceKey: occurrenceKeyForSelection(selection),
        sceneKey: selection.sceneKey,
        generation: selection.generation,
      })
    }
  }

  /** Subscribes one occurrence while its logical binding remains active. */
  openBinding(binding: RuntimeBinding<SceneKey>): void {
    const current = this.state.activeBindings.get(binding.slotAddress)
    if (
      current?.occurrenceKey === binding.occurrenceKey
      && current.sceneKey === binding.sceneKey
      && current.generation === binding.generation
    ) return
    if (current !== undefined) this.closeBinding(binding.slotAddress)
    const instance = this.state.instances.get(binding.occurrenceKey)
    if (instance === undefined) throw new Error(`L’instance Sighty ${binding.sceneKey} est absente.`)
    const plugin = this.registry.getPluginScene(binding.sceneKey)
    const cleanup = plugin === undefined
      ? instance.events.onEvent((event) => this.receivePublicEvent(binding, event))
      : this.state.pluginPorts.subscribe(plugin.persoId, (message) => this.receivePluginMessage(binding, plugin.type, message))
    this.state.activeBindings.set(binding.slotAddress, binding)
    this.state.bindingCleanups.set(binding.slotAddress, cleanup)
  }

  /** Closes bindings for selections that have exited the composition. */
  closeBindings(selections: readonly ActiveSelection<SceneKey, SlotName>[]): void {
    for (const selection of selections) this.closeBinding(selection.slotAddress)
  }

  /** Closes one active binding before its relation is replaced or retired. */
  closeBinding(slotAddress: string): void {
    this.state.bindingCleanups.get(slotAddress)?.()
    this.state.bindingCleanups.delete(slotAddress)
    this.state.activeBindings.delete(slotAddress)
  }

  /** Closes every active event binding during restore, rollback or destruction. */
  closeAllBindings(): void {
    for (const slotAddress of [...this.state.activeBindings.keys()]) this.closeBinding(slotAddress)
  }

  /** Finds active bindings associated with one authored scene key. */
  findActiveBindings(sceneKey: SceneKey): readonly RuntimeBinding<SceneKey>[] {
    return [...this.state.activeBindings.values()].filter((binding) => binding.sceneKey === sceneKey)
  }

  /** Publishes and routes a plugin message through the existing Sighty event path. */
  private receivePluginMessage(
    binding: RuntimeBinding<SceneKey>,
    pluginType: string,
    value: SightyPluginMessage,
  ): void {
    if (!this.isCurrentBinding(binding)) return
    if (typeof value !== 'object' || value === null
      || typeof value.name !== 'string' || value.name.trim().length === 0
      || (value.data !== undefined && !isPluginSerializableValue(value.data))) {
      reportWarning('SIGHTY_PLUGIN_EVENT_INVALID', new Error(`Sighty plugin ${pluginType} emitted an invalid message.`))
      return
    }
    const definition = this.state.pluginDefinitions.get(pluginType)
    if (definition === undefined || !pluginInterfaceAllows(definition.interface.emits, value.name)) {
      reportWarning(
        'SIGHTY_PLUGIN_EVENT_NOT_DECLARED',
        new Error(`Sighty plugin ${pluginType} emitted undeclared message ${value.name}.`),
      )
      return
    }
    const event = {
      name: value.name,
      sourceSceneKey: binding.sceneKey,
      ...(value.data === undefined ? {} : { data: value.data }),
    }
    const task = this.enqueue({ event, binding })
    for (const error of this.state.publicEventChannel.publish(event)) {
      reportWarning('SIGHTY_EVENT_LISTENER_FAILED', error)
    }
    void task.catch((error: unknown) => {
      if (!this.state.machine.destroyed) reportWarning('SIGHTY_NAVIGATION_FAILED', error)
    })
  }
}

import type {
  CodPlayEventime,
  CodPlayEventimeTarget,
  CodPlayInstance,
} from 'codplay'
import type { ActiveSelection } from '../navigation/types'
import { occurrenceKeyForSelection } from './helpers'
import type { SightyRuntimeState } from './state'
import type { RuntimeBindingManager } from './binding-manager'
import type { SceneRegistry } from './scene-registry'

/** Owns the single outbound event path from Sighty to CodPlay scenes. */
export class RuntimeSceneEventGateway<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Opens and closes the event bindings between the runtime and the occurrences of the active selections. */
  private readonly bindings: RuntimeBindingManager<SceneKey, SlotName>
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>

  /** Creates an event gateway over active bindings, CodPlay instances and scene entries. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    bindings: RuntimeBindingManager<SceneKey, SlotName>,
    registry: SceneRegistry<SceneKey>,
  ) {
    this.state = state
    this.bindings = bindings
    this.registry = registry
  }

  /** Sends one scene event to a currently bound selection. */
  async sendToBinding(
    selection: ActiveSelection<SceneKey, SlotName>,
    eventime: CodPlayEventime,
  ): Promise<void> {
    const binding = this.state.activeBindings.get(selection.slotAddress)
    if (binding === undefined || !this.bindings.isCurrentBinding(binding)) return
    const instance = this.state.instances.get(occurrenceKeyForSelection(selection))
    if (instance === undefined) return
    await this.emit(instance, eventime, { scope: 'scene' })
  }

  /** Sends one action event to the unique active occurrence of a scene key. */
  async sendToActiveScene(
    sceneKey: SceneKey,
    eventime: CodPlayEventime,
    target: CodPlayEventimeTarget,
  ): Promise<void> {
    const activeBindings = this.bindings.findActiveBindings(sceneKey)
    const binding = activeBindings.length === 1 ? activeBindings[0] : undefined
    if (binding === undefined || !this.bindings.isCurrentBinding(binding)) {
      if (activeBindings.length > 1) {
        throw new Error(`La scène Sighty ${sceneKey} est ambiguë dans la composition active.`)
      }
      throw new Error(`La scène Sighty ${sceneKey} n'est pas active dans la composition.`)
    }
    const instance = this.state.instances.get(binding.occurrenceKey)
    if (instance === undefined) throw new Error(`L’instance Sighty ${sceneKey} est absente.`)
    await this.emit(instance, eventime, target)
  }

  /** Sends one reset event to every retained occurrence of a scene key. */
  async sendToExistingSceneOccurrences(sceneKey: SceneKey, eventime: CodPlayEventime): Promise<void> {
    const stories = this.registry.get(sceneKey)?.build.compiledScene.scene.stories
    const storyIds = Object.keys(stories ?? {})
    const occurrenceKeys = [...this.state.instanceSceneKeys]
      .filter(([, currentSceneKey]) => currentSceneKey === sceneKey)
      .map(([occurrenceKey]) => occurrenceKey)

    for (const occurrenceKey of occurrenceKeys) {
      const instance = this.state.instances.get(occurrenceKey)
      if (instance === undefined) continue
      for (const storyId of storyIds) {
        await this.emit(instance, eventime, { scope: 'story', storyId })
      }
    }
  }

  /** Emits one event without changing the CodPlay transport. */
  private async emit(
    instance: CodPlayInstance,
    eventime: CodPlayEventime,
    target: CodPlayEventimeTarget,
  ): Promise<void> {
    await instance.events.emit(eventime, target)
  }
}

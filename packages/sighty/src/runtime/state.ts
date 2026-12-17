import {
  CodPlay,
  type CodPlayInstance,
  type RuntimePreloadMode,
} from 'codplay'
import { createSightyPublicEventChannel, type SightyPublicEvent, type SightyPublicEvents } from '../public-events'
import type { SightyMutableScenarioApi } from '../scenario'
import type {
  SightyRuntimeOptions,
  SightyRuntimeSlotChangeListener,
} from './types'
import { RuntimeNavigationStateMachine } from './navigation-state-machine'
import { RuntimeViewIndex } from './view-index'

/**
 * Keeps what the focused runtime services share. Each part has one writer,
 * which the others only read: the `machine` owns the phases, the composition
 * and the context; `views` the view index and what is derived from it; the
 * `SceneRegistry` the data of the scenes themselves (builds, stylesheets,
 * resource addresses, instance identifiers); `RuntimeSceneOccurrences` the
 * occurrence tables; `RuntimeBindingManager` the binding tables; the controller
 * the slot observers.
 */
export type SightyRuntimeState<SceneKey extends string, SlotName extends string> = {
  readonly scenario: SightyMutableScenarioApi<SceneKey, SlotName>
  readonly root: HTMLElement
  readonly preloadMode: RuntimePreloadMode
  readonly onTrace: SightyRuntimeOptions<SceneKey, SlotName>['onTrace']
  readonly owner: CodPlay
  /** Owns the phases of the runtime; services ask it for transitions. */
  readonly machine: RuntimeNavigationStateMachine<SceneKey, SlotName>
  readonly publicEventChannel: RuntimeEventChannel<SceneKey>
  /** Keeps one CodPlay occurrence per logical slot/scene pair. */
  readonly instances: Map<string, CodPlayInstance>
  /** Associates each internal occurrence key with its authored scene key. */
  readonly instanceSceneKeys: Map<string, SceneKey>
  /** Active event binding of each slot address. */
  readonly activeBindings: Map<string, import('./types').RuntimeBinding<SceneKey>>
  /** Closes the event subscription of each active binding, by slot address. */
  readonly bindingCleanups: Map<string, () => void>
  /** Host observers of the scene each public slot shows. */
  readonly slotChangeListeners: Map<SlotName, Set<SightyRuntimeSlotChangeListener<SceneKey>>>
  /** Owns the view index of the scenario and what is derived from it. */
  readonly views: RuntimeViewIndex<SceneKey, SlotName>
}

/** Describes the private publication channel retained by the runtime state. */
export type RuntimeEventChannel<SceneKey extends string> = Readonly<{
  api: SightyPublicEvents<SceneKey>
  publish: (event: SightyPublicEvent<SceneKey>) => readonly unknown[]
  clear: () => void
}>

/** Creates the state container shared by runtime lifecycle services. */
export function createRuntimeState<SceneKey extends string, SlotName extends string>(
  options: SightyRuntimeOptions<SceneKey, SlotName>,
): SightyRuntimeState<SceneKey, SlotName> {
  const views = new RuntimeViewIndex<SceneKey, SlotName>(options.scenario.views)
  const publicEventChannel = createSightyPublicEventChannel<SceneKey>()
  return {
    scenario: options.scenario as SightyMutableScenarioApi<SceneKey, SlotName>,
    root: options.root,
    preloadMode: options.preloadMode ?? 'author',
    onTrace: options.onTrace,
    owner: options.owner ?? new CodPlay(options.codplay),
    machine: new RuntimeNavigationStateMachine<SceneKey, SlotName>(
      { revision: 0, layoutPath: views.layoutEntry?.path ?? '', selections: new Map() },
      options.context ?? {},
    ),
    publicEventChannel,
    instances: new Map(),
    instanceSceneKeys: new Map(),
    activeBindings: new Map(),
    bindingCleanups: new Map(),
    slotChangeListeners: new Map(),
    views,
  }
}

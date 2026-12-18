import type {
  CodPlay,
  CodPlayCompileSuccess,
  CodPlayInstance,
  CodPlayInstanceHostTarget,
  CodPlayInstanceMountReplace,
  CodPlayOptions,
  CodPlayTraceEvent,
  RuntimePreloadMode,
} from 'codplay'
import type { SightyPublicEvents } from '../public-events'
import type { RuntimeViewDerivation } from './view-index'
import type { SightyPluginCapabilityGroup } from '../plugins/plugin-definition'
import type { SightyPluginMessageConfiguration } from '../plugins/plugin-config'
import type { PluginPortRegistry } from '../plugins/plugin-port-registry'
import type {
  ActiveComposition,
  ActiveSelection,
} from '../navigation/types'
import type {
  SightyMutationReloadPolicy,
  SightyMutationRequest,
  SightyScenarioApi,
  SightyRuntimeEvent,
  SightySceneResetHandler,
  SightyScenarioStateApi,
} from '../types'

/** Describes one stylesheet that the runtime must install before materialization. */
export type SightyRuntimeStyle = Readonly<{
  slot: string
  cssText: string
}>

/** Receives the scene key selected in one authored layout slot. */
export type SightyRuntimeSlotChangeListener<SceneKey extends string = string> = (
  sceneKey: SceneKey | undefined,
) => void

/** Configures the generic CodPlay execution grouped under one Sighty facade. */
export type SightyRuntimeConfiguration<SceneKey extends string = string> = Readonly<{
  root: HTMLElement
  instanceIds: Readonly<Record<SceneKey, string>>
  context?: Readonly<Record<string, unknown>>
  preloadMode?: RuntimePreloadMode
  styles?: readonly SightyRuntimeStyle[]
  codplay?: CodPlayOptions
  plugins?: SightyPluginCapabilityGroup
  pluginMessages?: SightyPluginMessageConfiguration
  onTrace?: (sceneKey: SceneKey, event: CodPlayTraceEvent) => void
}>

/** Exposes runtime operations through the Sighty facade. */
export type SightyRuntimeApi<
  SceneKey extends string = string,
  SlotName extends string = string,
> = Readonly<{
  sceneKeys: readonly SceneKey[]
  slotNames: readonly SlotName[]
  events: SightyPublicEvents<SceneKey>
  scenarioState: SightyScenarioStateApi<SceneKey, SlotName>
  getInstance: (sceneKey: SceneKey) => CodPlayInstance | undefined
  getInstanceAt: (slotAddress: string) => CodPlayInstance | undefined
  setStyle: (slot: string, cssText: string | null) => void
  initialize: () => Promise<void>
  dispatch: (event: SightyRuntimeEvent<SceneKey>) => Promise<boolean>
  updateContext: (patch: Readonly<Record<string, unknown>>) => Promise<void>
  reset: () => Promise<void>
  mutate: (
    request: SightyMutationRequest<SceneKey, SlotName>,
    policy?: SightyMutationReloadPolicy,
  ) => Promise<boolean>
  getMountedSceneKey: (slotName: SlotName) => SceneKey | undefined
  onSlotChange: (
    slotName: SlotName,
    listener: SightyRuntimeSlotChangeListener<SceneKey>,
  ) => () => void
  play: (sceneKey: SceneKey) => Promise<void>
  playAll: (sceneKeys?: readonly SceneKey[]) => Promise<void>
  destroy: () => void
}>

/** Provides the scenario and integration options to the internal runtime. */
export type SightyRuntimeOptions<
  SceneKey extends string,
  SlotName extends string,
> = SightyRuntimeConfiguration<SceneKey> & Readonly<{
  scenario: SightyScenarioApi<SceneKey, SlotName>
  pluginPorts?: PluginPortRegistry
  owner?: CodPlay
  /** Scenes loaded from a scenario package, by scene key. */
  packagedScenes?: ReadonlyMap<SceneKey, SightyPackagedScene>
}>

/** Holds a compiled scene with the strap collections CodPlay needs to instantiate it. */
export type SightyRuntimeBuild = CodPlayCompileSuccess & Readonly<{
  strapCollections?: import('codplay').StrapCollections
}>

/** Describes one scene prepared by the package loader before the runtime exists. */
export type SightyPackagedScene = Readonly<{
  /** Build prepared by CodPlay from the scene's own package. */
  build: SightyRuntimeBuild
  /** Reset handler exported with the package for this scene, if any. */
  onReset: SightySceneResetHandler | undefined
  /** CSS slot the loader installed for the scene's package, if any. */
  styleSlot: string | undefined
  /** Resource addresses the loader prepared for the scene's package. */
  resourceAddresses: readonly string[]
}>

/** Identifies one active scene-to-Sighty event binding. */
export type RuntimeBinding<SceneKey extends string> = Readonly<{
  slotAddress: string
  occurrenceKey: string
  sceneKey: SceneKey
  generation: number
}>

/** Queues one public event together with its optional active binding. */
export type DispatchRequest<SceneKey extends string> = Readonly<{
  event: SightyRuntimeEvent<SceneKey>
  binding?: RuntimeBinding<SceneKey>
}>

/** Reports the logical changes committed by one composition synchronization. */
export type SynchronizationResult<SceneKey extends string, SlotName extends string> = Readonly<{
  entered: readonly ActiveSelection<SceneKey, SlotName>[]
  previous: ActiveComposition<SceneKey, SlotName>
  next: ActiveComposition<SceneKey, SlotName>
}>

/** Captures the playback state needed when a physical transition is reverted. */
export type MountedState = Readonly<{
  timelineMs: number
  rate: number
  wasPlaying: boolean
}>

/** Captures all authoring, execution and resource state for mutation rollback. */
export type RuntimeMutationSnapshot<
  SceneKey extends string,
  SlotName extends string,
> = Readonly<{
  views: RuntimeViewDerivation<SceneKey, SlotName>
  composition: ActiveComposition<SceneKey, SlotName>
  context: Readonly<Record<string, unknown>>
  generationCounters: ReadonlyMap<string, number>
  instances: ReadonlyMap<string, CodPlayInstance>
  instanceSceneKeys: ReadonlyMap<string, SceneKey>
  presentation: readonly PresentationRelation<SceneKey, SlotName>[]
  playback: ReadonlyMap<string, MountedState>
}>

/** Describes one validated physical CodPlay mount request. */
export type ResolvedMount = Readonly<{
  host: CodPlayInstanceHostTarget
  childInstanceId: string
  replace?: CodPlayInstanceMountReplace
}>

/** Captures one physical relation independently from its live detach handle. */
export type PresentationRelation<
  SceneKey extends string,
  SlotName extends string,
> = Readonly<{
  selection: ActiveSelection<SceneKey, SlotName>
  mount: ResolvedMount
}>

import type {
  Diagnostic,
  DiagnosticOutput,
  DiagnosticReport,
} from '../diagnostics'
import type {
  CompiledFunctionCollection,
  CompiledRecord,
  CompiledResourceManifest,
  CompiledScene,
  SceneBuildFunctionReference,
  SceneBuildPreloadResourceOccurrence,
  SceneBuildResourceReference,
} from '../scene/compiled'
import type { SceneDoc } from '../scene/types'
import type {
  RuntimeCapabilityOrigin,
  RuntimeComponentDefinition,
  RuntimeComponentServiceDefinition,
  RuntimeModuleServiceDefinition,
  RuntimeLibraryDefinition,
} from '../runtime/catalog'
import type { RuntimeEventInsertMode } from '../runtime/config/event-insertion'
import type { StrapCollections } from '../runtime/player/pipeline'
import type { RuntimeIdleEvent, RuntimeIdleOptions } from '../runtime/idle'
import type {
  RuntimePreloadApi,
  RuntimePreloadCacheApi,
  RuntimePreloadCssApi,
  RuntimePreloadCssSetInput,
  RuntimePreloadMetadata,
  RuntimePreloadManifestInput,
  RuntimePreloadMediaHandle,
  RuntimePreloadMediaLease,
  RuntimePreloadMediaResources,
  RuntimePreloadMode,
  RuntimePreloadOptions,
  RuntimePreloadPreparedResource,
  RuntimePreloadResult,
  RuntimePreloadState,
  RuntimePreloadStrategy,
  RuntimeResourceFormat,
} from '../runtime/preload'
import type { PlayerLifecycleState } from '../runtime/config/player-lifecycle'
import type { SlotReplace } from '../runtime/components'
import type { HtmlSourceAdapterFactory } from '../runtime/runner-html'

/** One group of capability declarations composed while creating an engine. */
export type CodPlayCapabilityGroup<Definition> = Readonly<{
  register?: readonly Definition[]
  override?: readonly Definition[]
}>

/** Resource availability and metadata transferred from the external preload service. */
export type CodPlayResourceRegistration = Readonly<{
  loaded: readonly string[]
  skipped: readonly string[]
  metadata: RuntimePreloadMetadata
  /** Native media nodes retained by preload and transferred to components. */
  media?: RuntimePreloadMediaResources
}>

/** Event descriptor emitted when one configured instance remains inactive. */
export type CodPlayIdleEvent = RuntimeIdleEvent

/** Inactivity policy accepted by the engine and by one player instance. */
export type CodPlayIdleOptions = RuntimeIdleOptions

/** Configuration dedicated to the CodPlay-owned engine and its capability catalog. */
export type CodPlayEngineOptions = Readonly<{
  components?: CodPlayCapabilityGroup<RuntimeComponentDefinition>
  services?: CodPlayCapabilityGroup<RuntimeComponentServiceDefinition>
  modules?: CodPlayCapabilityGroup<RuntimeModuleServiceDefinition>
  libraries?: CodPlayCapabilityGroup<RuntimeLibraryDefinition>
  /** Resource formats the author's scene may reference: their types, extensions and preload strategies. */
  formats?: readonly RuntimeResourceFormat[]
  resources?: CodPlayResourceRegistration
  diagnosticOutput?: DiagnosticOutput
  /** Default inactivity policy inherited by every created instance. */
  idle?: CodPlayIdleOptions
}>

/** Host-owned frame scheduling primitive injected into one CodPlay instance. */
export type CodPlayFrameScheduler = Readonly<{
  request: (callback: () => void) => number
  cancel: (requestId: number) => void
}>

/** HTML-host options kept separate from runtime capability registration. */
export type CodPlayHtmlHostOptions = Readonly<{
  sourceAdapterFactories?: readonly HtmlSourceAdapterFactory[]
}>

/** Options for the single public CodPlay facade instance. */
export type CodPlayOptions = Readonly<{
  engine?: CodPlayEngineOptions
  htmlHost?: CodPlayHtmlHostOptions
  frameScheduler?: CodPlayFrameScheduler
  pauseOnDocumentHidden?: boolean
  /** Retained until the preload interface is reviewed as a separate contract. */
  preload?: CodPlayPreloadOptions
}>

/** Input accepted by the engine-bound public scene compiler. */
export type CodPlayCompileInput = Readonly<{
  scene: SceneDoc<string>
}>

/** Optional metadata for one public scene compilation. */
export type CodPlayCompileOptions = Readonly<{
  createdAt?: string
  schemaVersion?: string
  /** Enables strict export diagnostics and returns source-reference paths outside the scene JSON. */
  export?: boolean
  /** Existing preload resources available to the export compiler. */
  preloadManifest?: CompiledResourceManifest
  /** Links non-native preload entries to exact authored fields during export compilation. */
  preloadResourceOccurrences?: readonly SceneBuildPreloadResourceOccurrence[]
}>

/** Successful public compilation result reused by instance creation. */
export type CodPlayCompileSuccess = Readonly<{
  ok: true
  compiledScene: CompiledScene
  functions: CompiledFunctionCollection
  resourceReferences?: readonly SceneBuildResourceReference[]
  functionReferences?: readonly SceneBuildFunctionReference[]
  diagnostics: DiagnosticReport
}>

/** Failed public compilation result containing structured diagnostics only. */
export type CodPlayCompileFailure = Readonly<{
  ok: false
  diagnostics: DiagnosticReport
}>

/** Result of compiling one authored SceneDoc against the engine catalog. */
export type CodPlayCompileResult = CodPlayCompileSuccess | CodPlayCompileFailure

/** Public result returned by one component, service, or module registry operation. */
export type CodPlayRegistryResult =
  | Readonly<{
      ok: true
      status: 'registered' | 'overridden'
    }>
  | Readonly<{
      ok: false
      error: CodPlayRegistryError
    }>

/** Structured error returned by one rejected registry operation. */
export type CodPlayRegistryError = Readonly<{
  code: string
  message: string
  details?: Readonly<Record<string, unknown>>
}>

/** Common public registry surface for one runtime capability family. */
export type CodPlayRegistry<Definition> = Readonly<{
  register: (definition: Definition) => CodPlayRegistryResult
  override: (definition: Definition) => CodPlayRegistryResult
}>

/** Public component definition registry. */
export type CodPlayComponents = CodPlayRegistry<RuntimeComponentDefinition>

/** Public component-service definition registry. */
export type CodPlayServices = CodPlayRegistry<RuntimeComponentServiceDefinition>

/** Public player-module definition registry. */
export type CodPlayModules = CodPlayRegistry<RuntimeModuleServiceDefinition>

/** Public engine-library definition registry. */
export type CodPlayLibraries = CodPlayRegistry<RuntimeLibraryDefinition>

/** Options for one independent public preload service. */
export type CodPlayPreloadOptions = Readonly<{
  cache?: RuntimePreloadCacheApi
  strategies?: Readonly<Record<string, RuntimePreloadStrategy>>
}>

/** Public eventime form accepted at the runtime boundary. */
export type CodPlayEventime = Readonly<{
  name: string
  startAt?: number
  visibility?: 'story' | 'scene' | 'public'
  data?: CompiledRecord
  events?: readonly CodPlayEventime[]
  mode?: RuntimeEventInsertMode
}>

/** Scene or story target carried separately from one eventime declaration. */
export type CodPlayEventimeTarget = Readonly<{
  scope: 'scene' | 'story'
  storyId?: string
  trackId?: string
}>

/** Eventime command addressed to one CodPlay instance. */
export type CodPlayEventInput = Readonly<{
  instanceId: string
  eventime: CodPlayEventime
  target: CodPlayEventimeTarget
}>

/** Public event emitted by an eventime whose visibility is `public`. */
export type CodPlayPublicEvent = Readonly<{
  instanceId: string
  eventId: string
  /** Journal sequence for live events; compiled eventimes have no journal sequence. */
  eventSeq?: number
  name: string
  timeMs: number
  visibility: 'public'
  data?: CompiledRecord
  context?: Readonly<Record<string, unknown>>
  meta?: Readonly<Record<string, unknown>>
}>

/** Runtime event context exposed to the instance diagnostic observers. */
export type CodPlayTraceEvent = Readonly<{
  instanceId: string
  eventId: string
  /** Journal sequence for live events; compiled eventimes have no journal sequence. */
  eventSeq?: number
  name: string
  timeMs: number
  trackId: string
  storyId?: string
  visibility?: 'story' | 'scene' | 'public'
  data?: CompiledRecord
  context?: Readonly<Record<string, unknown>>
  meta?: Readonly<Record<string, unknown>>
  mode?: RuntimeEventInsertMode
}>

/** State exposed to the instance telco and its remote control. */
export type CodPlayTelcoState = Readonly<{
  instanceId: string
  status: PlayerLifecycleState
  timelineMs: number
  durationMs: number
  rate: number
  initialized: boolean
  sequenceEnded: boolean
  runtimeRevision: number
}>

/** Time-only progress value kept separate from presentation percentages. */
export type CodPlayProgress = Readonly<{
  timelineMs: number
  durationMs: number
}>

/** Listener for one public event. */
export type CodPlayEventListener = (event: CodPlayPublicEvent) => void

/** Listener for one live or compiled event reached by the runtime event circuit. */
export type CodPlayTraceListener = (event: CodPlayTraceEvent) => void

/** Listener for one instance telco state snapshot. */
export type CodPlayTelcoStateListener = (state: CodPlayTelcoState) => void

/** Listener for one structured diagnostic. */
export type CodPlayDiagnosticListener = (diagnostic: Diagnostic) => void

/** Public command and observation surface of one instance telco. */
export type CodPlayTelco = Readonly<{
  readonly commandInFlight: boolean
  readonly rate: number
  getState: () => CodPlayTelcoState
  getProgress: () => CodPlayProgress
  play: () => Promise<void>
  pause: () => Promise<void>
  reset: () => Promise<void>
  togglePlay: () => Promise<void>
  setRate: (rate: number) => void
  seek: (timeMs: number) => Promise<void>
  rewind: () => Promise<void>
  onChange: (listener: CodPlayTelcoStateListener) => () => void
  onProgress: (listener: CodPlayTelcoStateListener) => () => void
}>

/** Public event injection and observation surface of one instance. */
export type CodPlayInstanceEvents = Readonly<{
  emit: (eventime: CodPlayEventime, target: CodPlayEventimeTarget) => Promise<void>
  onEvent: (listener: CodPlayEventListener) => () => void
}>

/** Public diagnostic observation surface of one instance. */
export type CodPlayInstanceDiagnostic = Readonly<{
  onDiagnostic: (listener: CodPlayDiagnosticListener) => () => void
  onTrace: (listener: CodPlayTraceListener) => () => void
}>

/** Logical target identified by one story and one perso inside an instance. */
export type CodPlaySnapshotTarget = Readonly<{
  storyId: string
  persoId: string
}>

/** One resolved logical state returned by the instance snapshot read operation. */
export type CodPlaySnapshotState = Readonly<{
  target: CodPlaySnapshotTarget
  state: Readonly<Record<string, unknown>>
}>

/** Logical frame presented by one instance, excluding its active preview. */
export type CodPlaySnapshot = Readonly<{
  timeMs: number
  states: readonly CodPlaySnapshotState[]
}>

/** One partial logical state contribution applied to a presented frame. */
export type CodPlaySnapshotPatch = Readonly<{
  target: CodPlaySnapshotTarget
  timeMs: number
  state: Readonly<Record<string, unknown>>
}>

/** Result returned after validating and presenting one snapshot replacement. */
export type CodPlaySnapshotSetResult = Readonly<
  | { ok: true }
  | {
      ok: false
      code: 'INSTANCE_DESTROYED' | 'TIME_NOT_PRESENTED' | 'TARGET_NOT_PRESENT' | 'INVALID_PATCH'
    }
>

/** Public logical preview capability owned directly by one CodPlay instance. */
export type CodPlaySnapshotApi = Readonly<{
  get: () => CodPlaySnapshot | null
  set: (patches: readonly CodPlaySnapshotPatch[]) => CodPlaySnapshotSetResult
  clear: () => void
}>

/** Logical address of one foreign-content host component in one instance. */
export type CodPlayInstanceHostTarget = Readonly<{
  instanceId: string
  storyId: string
  persoId: string
}>

/** Presentation transition requested when an instance replaces another mount. */
export type CodPlayInstanceMountReplace = SlotReplace

/** Request to expose one child's materialized roots inside a host slot component. */
export type CodPlayInstanceMountRequest = Readonly<{
  host: CodPlayInstanceHostTarget
  childInstanceId: string
  /** Optional presentation transition used only when this host already has a child. */
  replace?: CodPlayInstanceMountReplace
}>

/** Idempotent relation handle returned by one instance mount operation. */
export type CodPlayInstanceMountHandle = Readonly<{
  detach: () => void
}>

/** Linear part of one currently presented HTML pose in instance-root coordinates. */
export type CodPlayPresentationMatrix = Readonly<{
  a: number
  b: number
  c: number
  d: number
}>

/** Numeric affine pose used by an authoring overlay; no DOM handle crosses this boundary. */
export type CodPlayPresentationPose = Readonly<{
  /** Affine origin of the local box in the instance-root coordinate space. */
  origin: Readonly<{ x: number; y: number }>
  matrix: CodPlayPresentationMatrix
  localWidth: number
  localHeight: number
}>

/** One item currently owned by the runtime presentation graph. */
export type CodPlayPresentationItem = Readonly<{
  itemId: string
  pose: CodPlayPresentationPose
  representation: 'source' | 'local' | 'reparent'
  activeSegmentId?: string
  progress: number
}>

/** Numeric presentation frame produced by the same runtime circuit as the visible item. */
export type CodPlayPresentationFrame = Readonly<{
  timeMs: number
  items: readonly CodPlayPresentationItem[]
}>

/** What a presentation read asks for besides the items motion presents. */
export type CodPlayPresentationOptions = Readonly<{
  /** Items (`storyId:persoId`) whose current pose is published even when nothing moves them (`source`). */
  itemIds?: readonly string[]
}>

/** Read-only presentation port for authoring overlays that must track rendered motion. */
export type CodPlayPresentationApi = Readonly<{
  get: (options?: CodPlayPresentationOptions) => CodPlayPresentationFrame | null
}>

/** Common options used to create and initialize one public instance. */
type CodPlayInstanceOptionsBase = Readonly<{
  instanceId: string
  compiledScene: CompiledScene
  functions?: CompiledFunctionCollection
  /** Prefix before `part` in comment-based HTML markers; defaults to `data-`. */
  partMarkerPrefix?: string
  /** Optional inactivity policy overriding the engine default for this player. */
  idle?: CodPlayIdleOptions
  /** Optional reusable straps used only by declarations that name external implementations. */
  strapCollections?: StrapCollections
}>

/** Options for one public instance using CodPlay's HTML/DOM materialization. */
export type CodPlayInstanceOptions = CodPlayInstanceOptionsBase & Readonly<{
  /**
   * Visible application root. When omitted, CodPlay owns a detached internal
   * materialization root; only the instance's materialized scene roots become
   * visible when another instance mounts them in a `slot`.
   */
  root?: HTMLElement
}>

/** Root accepted by a scene-package load in a site diffusion flow. */
export type CodPlayLoadOptions = Readonly<{
  root: HTMLElement | string
}>

/** Root and optional stylesheet slot used to prepare a scene package without an occurrence. */
export type CodPlayPrepareOptions = Readonly<{
  root: HTMLElement | string
  cssSlot?: string
}>

/** Validated scene package resources prepared for later instance creation. */
export type CodPlayPreparedScene = Readonly<{
  compiledScene: CompiledScene
  functions: CompiledFunctionCollection
  strapCollections: StrapCollections
  resourceUrls: readonly string[]
  root: HTMLElement
  cssSlot?: string
}>

/** Public instance boundary; runtime classes and materializer internals stay hidden. */
export type CodPlayInstance = Readonly<{
  readonly instanceId: string
  readonly telco: CodPlayTelco
  /** Non-journaled live projections owned by the instance presentation. */
  readonly projection: CodPlayProjectionApi
  readonly events: CodPlayInstanceEvents
  readonly diagnostic: CodPlayInstanceDiagnostic
  readonly snapshot: CodPlaySnapshotApi
  /** Current numeric runtime presentation, separate from the logical snapshot. */
  readonly presentation: CodPlayPresentationApi
}>

/** Logical target of one live presentation projection. */
export type CodPlayProjectionTarget = Readonly<{
  storyId: string
  persoId: string
}>

/** Result returned after one input value projection request. */
export type CodPlayProjectionResult = Readonly<
  | { ok: true }
  | {
      ok: false
      code:
        | 'INSTANCE_DESTROYED'
        | 'TIME_NOT_PRESENTED'
        | 'TARGET_NOT_PRESENT'
        | 'TARGET_NOT_INPUT'
        | 'PROJECTION_UNAVAILABLE'
        | 'INVALID_VALUE'
    }
>

/** Presentation-only projection surface that never appends a runtime event. */
export type CodPlayProjectionApi = Readonly<{
  /** Projects one scalar value onto a declared input perso. */
  setInputValue: (
    target: CodPlayProjectionTarget,
    value: string | number,
  ) => CodPlayProjectionResult
}>

/** Public instance registry owned by one CodPlay owner. */
export type CodPlayInstances = Readonly<{
  create: (options: CodPlayInstanceOptions) => CodPlayInstance
  mount: (request: CodPlayInstanceMountRequest) => CodPlayInstanceMountHandle
  get: (instanceId: string) => CodPlayInstance | undefined
  destroy: (instanceId: string) => void
}>

/** Loads one exported scene package and returns its prepared, paused occurrence. */
export type CodPlayLoadMethod = (
  scenePath: string,
  options: CodPlayLoadOptions,
) => Promise<CodPlayInstance>

/** Prepares one scene package and its resources without creating an occurrence. */
export type CodPlayPrepareMethod = (
  scenePath: string,
  options: CodPlayPrepareOptions,
) => Promise<CodPlayPreparedScene>

/** Public shared-resource registration surface. */
export type CodPlayResources = Readonly<{
  register: (resources: CodPlayResourceRegistration) => void
}>

/** Public event channel shared by all instances of one CodPlay owner. */
export type CodPlayEvents = Readonly<{
  emit: (input: CodPlayEventInput) => Promise<void>
  onEvent: (listener: CodPlayEventListener) => () => void
}>

/** Public engine boundary for preparation and shared clock control. */
export type CodPlayEngine = Readonly<{
  /** Prepares the libraries required by a compiled scene before instance creation. */
  prepareScene: (scene: CompiledScene) => Promise<void>
  start: () => void
  pause: () => void
  stop: () => void
  advance: (nowMs: number, marginMs?: number) => void
}>

/** Public scene construction method bound to one CodPlay capability catalog. */
export type CodPlayBuildMethod = (
  input: CodPlayCompileInput,
  options?: CodPlayCompileOptions,
) => CodPlayCompileResult

/** Public CodPlay owner boundary. */
export type CodPlayApi = Readonly<{
  readonly build: CodPlayBuildMethod
  readonly load: CodPlayLoadMethod
  readonly prepare: CodPlayPrepareMethod
  readonly components: CodPlayComponents
  readonly services: CodPlayServices
  readonly modules: CodPlayModules
  readonly libraries: CodPlayLibraries
  readonly resources: CodPlayResources
  readonly events: CodPlayEvents
  readonly engine: CodPlayEngine
  readonly instances: CodPlayInstances
  readonly preload: RuntimePreloadApi
  destroy: () => void
}>

/** Compatibility names used by the facade plan. */
export type EngineFacade = CodPlayEngine
export type InstanceFacade = CodPlayInstance
export type PreloadFacade = RuntimePreloadApi

/** Public preload types re-exported with the facade surface. */
export type {
  RuntimePreloadApi,
  RuntimePreloadManifestInput,
  RuntimePreloadMediaHandle,
  RuntimePreloadMediaLease,
  RuntimePreloadMediaResources,
  RuntimePreloadMode,
  RuntimePreloadOptions,
  RuntimePreloadPreparedResource,
  RuntimePreloadResult,
  RuntimePreloadState,
  RuntimePreloadStrategy,
  RuntimePreloadCssApi,
  RuntimePreloadCssSetInput,
}

/** Public capability origin retained for extension declarations. */
export type { RuntimeCapabilityOrigin }

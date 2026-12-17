import { validateAuthoringResources } from './authoring-validation'
import { applySceneMutations, type SightySceneChange } from './scene-mutations'
import { getGraphEntries } from './view-graph'
import { applyViewMutations, isViewMutation } from './view-mutations'
import type {
  SightyAuthoringDiagnostic,
  SightyScenarioApi,
  SightyScenarioMutation,
  SightyScenarioDefinition,
  SightySceneCatalog,
  SightyView,
  SightyViewGraph,
  SightySceneResetHandler,
} from './types'

/** Result retained internally so a runtime can restore a failed mutation and know what it changed. */
export type SightyScenarioMutationResult<
  SceneKey extends string = string,
  SlotName extends string = string,
> = Readonly<{
  previousScenario: SightyScenarioDefinition<SceneKey, SlotName>
  /** Scene keys that came from a package before the request, which a failed request gives back. */
  previousPackagedSceneKeys: ReadonlySet<SceneKey>
  /** Net effect of the request on each scene it touched; empty for a request about views only. */
  sceneChanges: ReadonlyMap<SceneKey, SightySceneChange>
  /** Whether the request changed the view graph, so that the view index must be rebuilt. */
  viewsChanged: boolean
}>

/** Runtime-only extension used to publish validated scenario versions atomically. */
export type SightyMutableScenarioApi<
  SceneKey extends string = string,
  SlotName extends string = string,
> = SightyScenarioApi<SceneKey, SlotName> & Readonly<{
  applyMutations: (
    mutations: readonly SightyScenarioMutation<SceneKey, SlotName>[],
  ) => SightyScenarioMutationResult<SceneKey, SlotName>
  restoreMutation: (result: SightyScenarioMutationResult<SceneKey, SlotName>) => void
}>

/** Describes packaged scene keys and reset handlers without exposing SceneDocs. */
export type SightyPackagedSceneMetadata<SceneKey extends string> = Readonly<{
  sceneKeys: ReadonlySet<SceneKey>
  sceneResetHandlers: ReadonlyMap<SceneKey, SightySceneResetHandler>
}>

/** Owns and exposes the authored scenario grouped by the Sighty facade. */
export class SightyScenarioImpl<
  SceneKey extends string = string,
  SlotName extends string = string,
> implements SightyScenarioApi<SceneKey, SlotName> {
  /** Current version of the scenario definition. */
  private currentScenario: SightyScenarioDefinition<SceneKey, SlotName>
  /** Scene sources already resolved, by scene key. */
  private readonly resolvedScenes = new Map<SceneKey, SightySceneCatalog<SceneKey>[SceneKey]>()
  /** Resolutions in progress, so that concurrent requests share one. */
  private readonly resolvingScenes = new Map<SceneKey, Promise<SightySceneCatalog<SceneKey>[SceneKey] | undefined>>()
  /** Scenes loaded from a package; a replacement or a removal takes a scene out of this set. */
  private packagedSceneKeys: ReadonlySet<SceneKey>

  /** Creates one scenario surface without rendering or running its scenes. */
  constructor(
    scenario: SightyScenarioDefinition<SceneKey, SlotName>,
    packagedScenes?: Pick<SightyPackagedSceneMetadata<SceneKey>, 'sceneKeys'>,
  ) {
    this.currentScenario = scenario
    this.packagedSceneKeys = packagedScenes?.sceneKeys ?? new Set()
  }

  /** Returns the authored identity of the current scenario. */
  get id(): string | undefined {
    return this.currentScenario.id
  }

  /** Returns the current scenario revision. */
  get version(): number | undefined {
    return this.currentScenario.version
  }

  /** Returns the current authored view graph. */
  get views(): SightyViewGraph<SceneKey, SlotName> {
    return this.currentScenario.views
  }

  /** Returns the authored default occurrence policy. */
  get showMode() {
    return this.currentScenario.showMode
  }

  /** Returns the catalog of scene definitions. */
  get scenes(): Partial<SightySceneCatalog<SceneKey>> {
    return this.currentScenario.scenes ?? {}
  }

  /** Returns action implementations named by the scenario's view declarations. */
  get actions() {
    return this.currentScenario.actions ?? {}
  }

  /** Returns guard implementations named by the scenario's view declarations. */
  get guards() {
    return this.currentScenario.guards ?? {}
  }

  /** Returns the scenario data or an empty catalog when none was supplied. */
  get data(): Readonly<Record<string, unknown>> {
    return this.currentScenario.data ?? {}
  }

  /** Returns the scene keys made available to the scenario. */
  get sceneKeys(): readonly SceneKey[] {
    const keys = new Set<string>([
      ...Object.keys(this.scenes),
      ...Object.keys(this.currentScenario.sceneSources ?? {}),
      ...this.packagedSceneKeys,
    ])
    return [...keys] as SceneKey[]
  }

  /** Returns the slot names declared by the view rooted at one scene. */
  getSlotNames(sceneKey: SceneKey): readonly SlotName[] {
    const view = this.getView(sceneKey)
    return view === undefined ? [] : Object.keys(view.view.slots ?? {}) as SlotName[]
  }

  /** Returns one scene definition by its authored key. */
  getScene(sceneKey: SceneKey): SightySceneCatalog<SceneKey>[SceneKey] | undefined {
    return this.scenes[sceneKey]
  }

  /**
   * Resolves one direct or deferred scene source once and caches its document.
   * A resolution that finishes after a mutation replaced or removed the source
   * is dropped and started again on the current source, so a stale document is
   * never cached nor returned.
   */
  resolveScene(sceneKey: SceneKey): Promise<SightySceneCatalog<SceneKey>[SceneKey] | undefined> {
    const direct = this.getScene(sceneKey)
    if (direct !== undefined) return Promise.resolve(direct)
    const cached = this.resolvedScenes.get(sceneKey)
    if (cached !== undefined) return Promise.resolve(cached)
    const source = this.currentScenario.sceneSources?.[sceneKey]
    if (source === undefined) return Promise.resolve(undefined)
    const pending = this.resolvingScenes.get(sceneKey)
    if (pending !== undefined) return pending

    const promise: Promise<SightySceneCatalog<SceneKey>[SceneKey] | undefined> = Promise.resolve(
      (typeof source === 'function' ? source() : source) as SightySceneCatalog<SceneKey>[SceneKey],
    )
      .then((scene) => {
        if (this.currentScenario.sceneSources?.[sceneKey] !== source) return this.resolveScene(sceneKey)
        if (scene === undefined) return undefined
        this.resolvedScenes.set(sceneKey, scene)
        return scene
      })
      .finally(() => {
        if (this.resolvingScenes.get(sceneKey) === promise) this.resolvingScenes.delete(sceneKey)
      })
    this.resolvingScenes.set(sceneKey, promise)
    return promise
  }

  /** Returns one named value from the scenario data catalog. */
  getData(dataKey: string): unknown {
    return this.data[dataKey]
  }

  /** Returns the first authored view rooted at one scene key. */
  getView(sceneKey: SceneKey): SightyView<SceneKey, SlotName> | undefined {
    return getGraphEntries(this.views)
      .find((entry) => entry.view.view.scene === sceneKey)?.view
  }

  /** Validates scenario references without compiling, rendering or running scenes. */
  validate(): readonly SightyAuthoringDiagnostic[] {
    return validateAuthoringResources(this.currentScenario, this.packagedSceneKeys)
  }

  /**
   * Applies an ordered list of integration mutations to one copy of the
   * scenario and publishes the result only after validating it once. If any
   * operation or the validation fails, the current scenario is left untouched.
   * Only what the list touches is copied: a request about scenes leaves the view
   * graph as it is, and a request about views leaves the scene catalog as it is.
   */
  applyMutations(
    mutations: readonly SightyScenarioMutation<SceneKey, SlotName>[],
  ): SightyScenarioMutationResult<SceneKey, SlotName> {
    const previousScenario = this.currentScenario
    const previousPackagedSceneKeys = this.packagedSceneKeys
    const catalog = applySceneMutations({
      scenes: previousScenario.scenes ?? {},
      sceneSources: previousScenario.sceneSources ?? {},
      packagedSceneKeys: previousPackagedSceneKeys,
    }, mutations)
    const viewsChanged = mutations.some(isViewMutation)
    const nextScenario: SightyScenarioDefinition<SceneKey, SlotName> = {
      ...previousScenario,
      version: (previousScenario.version ?? 1) + 1,
      views: viewsChanged ? applyViewMutations(previousScenario.views, mutations) : previousScenario.views,
      ...(catalog === undefined ? {} : { scenes: catalog.scenes, sceneSources: catalog.sceneSources }),
    }
    const packagedSceneKeys = catalog?.packagedSceneKeys ?? previousPackagedSceneKeys
    const diagnostics = validateAuthoringResources(nextScenario, packagedSceneKeys)
    if (diagnostics.length > 0) {
      throw new Error(`La mutation Sighty est invalide. ${diagnostics.map((diagnostic) => diagnostic.message).join(' ')}`)
    }
    this.currentScenario = nextScenario
    this.packagedSceneKeys = packagedSceneKeys
    const sceneChanges = catalog?.changes ?? new Map<SceneKey, SightySceneChange>()
    for (const sceneKey of sceneChanges.keys()) this.forgetResolution(sceneKey)
    return { previousScenario, previousPackagedSceneKeys, sceneChanges, viewsChanged }
  }

  /** Restores a scenario version when its runtime reconfiguration cannot commit. */
  restoreMutation(result: SightyScenarioMutationResult<SceneKey, SlotName>): void {
    this.currentScenario = result.previousScenario
    this.packagedSceneKeys = result.previousPackagedSceneKeys
    for (const sceneKey of result.sceneChanges.keys()) this.forgetResolution(sceneKey)
  }

  /** Drops the cached or pending resolution of a scene whose source changed. */
  private forgetResolution(sceneKey: SceneKey): void {
    this.resolvedScenes.delete(sceneKey)
    this.resolvingScenes.delete(sceneKey)
  }
}

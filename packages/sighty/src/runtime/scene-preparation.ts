import type { SceneDoc } from 'codplay/scene/types'
import type { SightySceneChange } from '../scene-mutations'
import type { SightySceneCatalog, SightySceneResetHandler } from '../types'
import { assertRuntimeAlive, diagnosticDetails } from './helpers'
import { SceneRegistry, type SceneEntry, type SceneOrigin } from './scene-registry'
import type { RuntimeSceneResources } from './scene-resources'
import type { RuntimeSceneStyles } from './scene-styles'
import type { SightyRuntimeState } from './state'
import type { SightyPackagedScene, SightyRuntimeBuild } from './types'
import type { RuntimeUndoLog } from './undo-log'

/**
 * Makes scenes ready to be instantiated: compiles their source, prepares the
 * libraries they require, has their resources preloaded and their stylesheet
 * installed, then records the result as an entry of the registry. It never
 * creates a CodPlay occurrence; that is the occurrences' job. The resources
 * themselves belong to `RuntimeSceneResources`.
 *
 * What it changes in the registry and in the stylesheet slots is recorded in
 * the undo log, so that a failed mutation removes exactly what it introduced.
 */
export class RuntimeScenePreparation<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Undo log that records the entries, resources and stylesheets a request introduces. */
  private readonly log: RuntimeUndoLog
  /** Installs and clears the stylesheets of the scenes. */
  private readonly styles: RuntimeSceneStyles<SceneKey>
  /** Preloads the resources of the entries it prepares and releases those they leave behind. */
  private readonly resources: RuntimeSceneResources<SceneKey, SlotName>
  /**
   * Scenes loaded from a package: their build, reset handler and package-owned
   * resources. A replacement or a removal takes a scene out of it, so that a
   * reload does not adopt the package version again.
   */
  private readonly packagedScenes: Map<SceneKey, SightyPackagedScene>

  /** Creates the preparation of one runtime over its registry. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    registry: SceneRegistry<SceneKey>,
    log: RuntimeUndoLog,
    styles: RuntimeSceneStyles<SceneKey>,
    resources: RuntimeSceneResources<SceneKey, SlotName>,
    packagedScenes: ReadonlyMap<SceneKey, SightyPackagedScene>,
  ) {
    this.state = state
    this.registry = registry
    this.log = log
    this.styles = styles
    this.resources = resources
    this.packagedScenes = new Map(packagedScenes)
  }

  /**
   * Compiles every synchronously supplied scene, and adopts the scenes loaded
   * from a package, without invoking deferred sources. Each scene gets its
   * entry; the entries are returned so that their resources can be preloaded.
   */
  compileDirectScenes(): readonly SceneEntry<SceneKey>[] {
    const entries: SceneEntry<SceneKey>[] = []
    const sceneKeys = new Set<SceneKey>([
      ...this.state.scenario.sceneKeys,
      ...this.packagedScenes.keys(),
    ])
    for (const sceneKey of sceneKeys) {
      const source = this.state.scenario.getScene(sceneKey)
      const resolvedSource = source === undefined ? undefined : resolveSceneSource(source)
      const packaged = this.packagedScenes.get(sceneKey)
      if (packaged !== undefined) {
        entries.push(this.record(createEntry({
          sceneKey,
          version: 1,
          origin: 'package',
          prepared: true,
          build: packaged.build,
          styleSheet: '',
          onReset: resolvedSource?.onReset ?? packaged.onReset,
          packaged,
        })))
        continue
      }
      if (resolvedSource === undefined) continue
      const build = this.compile(sceneKey, resolvedSource.sceneDoc)
      entries.push(this.record(createEntry({
        sceneKey,
        version: 1,
        origin: 'direct',
        prepared: true,
        build,
        styleSheet: resolvedSource.styleSheet,
        onReset: resolvedSource.onReset,
      })))
    }
    return entries
  }

  /**
   * Compiles the direct source of each scene a request adds or replaces,
   * without touching the registry: an invalid scene is refused here, before
   * anything physical has changed. A scene with a deferred source is compiled
   * when it is first needed, so it has no entry in the result. A replacement
   * takes the next version of the entry it replaces.
   */
  compileCatalogScenes(
    changes: ReadonlyMap<SceneKey, SightySceneChange>,
  ): ReadonlyMap<SceneKey, SceneEntry<SceneKey>> {
    const compiled = new Map<SceneKey, SceneEntry<SceneKey>>()
    for (const [sceneKey, change] of changes) {
      if (change === 'removed') continue
      const source = this.state.scenario.getScene(sceneKey)
      if (source === undefined) continue
      const { sceneDoc, styleSheet, onReset } = resolveSceneSource(source)
      compiled.set(sceneKey, createEntry({
        sceneKey,
        version: this.nextVersion(sceneKey, change),
        origin: 'direct',
        prepared: false,
        build: this.compile(sceneKey, sceneDoc),
        styleSheet,
        onReset,
      }))
    }
    return compiled
  }

  /**
   * Registers a scene a request added. A direct scene keeps its compiled entry,
   * unprepared, until a view selects it; a deferred scene has none yet. Either
   * way the scene receives its CodPlay instance identifier now, so the views
   * that designate it pass the identifier check.
   */
  addScene(sceneKey: SceneKey, compiled: SceneEntry<SceneKey> | undefined): void {
    this.registry.assignInstanceId(sceneKey)
    if (compiled === undefined) return
    this.registry.put(compiled)
    this.log.record(() => { this.registry.remove(sceneKey) })
  }

  /**
   * Retires a scene a request removed: its entry leaves the registry, and its
   * stylesheet, its package and the addresses no other entry retains are
   * released once the request succeeds. A failed request puts the entry back.
   */
  removeScene(sceneKey: SceneKey): void {
    this.forgetPackage(sceneKey)
    this.dropEntry(sceneKey)
  }

  /**
   * Replaces the entry of a scene that has no occurrence: the new direct source
   * waits compiled and unprepared, a deferred one is resolved when a view next
   * selects the scene. The old entry's stylesheet, package and addresses are
   * released once the request succeeds, and its scene leaves the package set.
   */
  replaceEntry(sceneKey: SceneKey, compiled: SceneEntry<SceneKey> | undefined): void {
    this.forgetPackage(sceneKey)
    this.dropEntry(sceneKey)
    if (compiled === undefined) return
    this.registry.put(compiled)
    this.log.record(() => { this.registry.remove(sceneKey) })
  }

  /**
   * Prepares the new version of a scene that has occurrences, before any of
   * them is replaced: resolves a deferred source, prepares the libraries,
   * preloads the resources, installs the stylesheet in the scene's slot and
   * stores the prepared entry. The old entry's stylesheet is replaced at once;
   * its package and the addresses the new version does not retain are released
   * once the request succeeds. A failed request puts the old entry and its
   * stylesheet back and releases what the new version loaded.
   */
  async prepareReplacement(
    sceneKey: SceneKey,
    compiled: SceneEntry<SceneKey> | undefined,
  ): Promise<SceneEntry<SceneKey>> {
    const previous = this.registry.get(sceneKey)
    let entry = compiled
    if (entry === undefined) {
      const source = await this.state.scenario.resolveScene(sceneKey)
      assertRuntimeAlive(this.state)
      if (source === undefined) throw new Error(`La ressource de scène Sighty ${sceneKey} est absente.`)
      const { sceneDoc, styleSheet, onReset } = resolveSceneSource(source)
      entry = createEntry({
        sceneKey,
        version: (previous?.version ?? 0) + 1,
        origin: 'deferred',
        prepared: false,
        build: this.compile(sceneKey, sceneDoc),
        styleSheet,
        onReset,
      })
    }
    await this.prepareRuntimeLibraries(sceneKey, entry.build)
    assertRuntimeAlive(this.state)
    const prepared: SceneEntry<SceneKey> = { ...entry, prepared: true }
    await this.resources.preloadEntries([prepared])
    assertRuntimeAlive(this.state)

    this.forgetPackage(sceneKey)
    this.styles.apply(prepared)
    const { freed } = this.registry.put(prepared)
    this.log.record(() => {
      const released = previous === undefined ? this.registry.remove(sceneKey) : this.registry.put(previous).freed
      if (released.length > 0) this.state.owner.preload.release(released)
      this.styles.apply(previous?.prepared === true ? previous : undefined, sceneKey)
    })
    if (previous !== undefined) this.resources.releaseAfterCommit(previous, freed, false)
    return prepared
  }

  /**
   * Returns the build of one scene, preparing it first when it is not ready:
   * resolves its source (deferred or direct) when it has no entry, compiles it,
   * prepares its libraries, preloads its resources and installs its stylesheet.
   * A scene added by a request has its entry already and only needs the rest.
   */
  async ensureScene(sceneKey: SceneKey): Promise<SightyRuntimeBuild> {
    const existing = this.registry.get(sceneKey)
    if (existing?.prepared === true) {
      await this.prepareRuntimeLibraries(sceneKey, existing.build)
      return existing.build
    }

    let entry = existing
    if (entry === undefined) {
      const source = await this.state.scenario.resolveScene(sceneKey)
      assertRuntimeAlive(this.state)
      if (source === undefined) throw new Error(`La ressource de scène Sighty ${sceneKey} est absente.`)
      const { sceneDoc, styleSheet, onReset } = resolveSceneSource(source)
      entry = createEntry({
        sceneKey,
        version: 1,
        origin: this.state.scenario.getScene(sceneKey) === undefined ? 'deferred' : 'direct',
        prepared: false,
        build: this.compile(sceneKey, sceneDoc),
        styleSheet,
        onReset,
      })
    }
    await this.prepareRuntimeLibraries(sceneKey, entry.build)
    const prepared: SceneEntry<SceneKey> = { ...entry, prepared: true }
    await this.resources.preloadEntries([prepared])
    assertRuntimeAlive(this.state)
    this.styles.install(prepared)
    this.registry.put(prepared)
    this.log.record(() => {
      const freed = existing === undefined ? this.registry.remove(sceneKey) : this.registry.put(existing).freed
      if (freed.length > 0) this.state.owner.preload.release(freed)
      this.styles.clear(sceneKey)
    })
    return prepared.build
  }

  /**
   * Drops the entries of scenes that a request left without any view: they were
   * designated before it and are not any more. A scene no view ever designated,
   * such as one just added, is not touched.
   */
  pruneOrphanedScenes(orphaned: readonly SceneKey[]): void {
    for (const sceneKey of orphaned) this.dropEntry(sceneKey)
  }

  /**
   * Takes one entry out of the registry. The stylesheet slot and the addresses
   * no other entry retains are released once the attempt succeeds; a failed
   * attempt puts the entry back, and nothing was released.
   */
  private dropEntry(sceneKey: SceneKey): void {
    const entry = this.registry.get(sceneKey)
    if (entry === undefined) return
    const freed = this.registry.remove(sceneKey)
    this.log.record(() => { this.registry.put(entry) })
    this.resources.releaseAfterCommit(entry, freed, true)
  }

  /** Takes a scene out of the package set, so that a reload does not adopt its package version again. */
  private forgetPackage(sceneKey: SceneKey): void {
    const packaged = this.packagedScenes.get(sceneKey)
    if (packaged === undefined) return
    this.packagedScenes.delete(sceneKey)
    this.log.record(() => { this.packagedScenes.set(sceneKey, packaged) })
  }

  /** Returns the version a scene takes: the first for an addition, the next for a replacement. */
  private nextVersion(sceneKey: SceneKey, change: SightySceneChange): number {
    return change === 'added' ? 1 : (this.registry.get(sceneKey)?.version ?? 0) + 1
  }

  /** Stores an entry in the registry and returns it. */
  private record(entry: SceneEntry<SceneKey>): SceneEntry<SceneKey> {
    this.registry.put(entry)
    return entry
  }

  /** Compiles one scene document and fails with its diagnostics when it is invalid. */
  private compile(sceneKey: SceneKey, sceneDoc: SceneDoc<string>): SightyRuntimeBuild {
    const result = this.state.owner.build({ scene: sceneDoc })
    if (!result.ok) {
      throw new Error(`La scène Sighty ${sceneKey} est invalide. ${diagnosticDetails(result.diagnostics.errors)}`)
    }
    return result
  }

  /** Prepares direct-scene engine libraries without repeating package preparation. */
  private async prepareRuntimeLibraries(sceneKey: SceneKey, build: SightyRuntimeBuild): Promise<void> {
    if (this.registry.isPackaged(sceneKey)) return
    if ((build.compiledScene.requirements.libraries?.length ?? 0) === 0) return
    await this.state.owner.engine.prepareScene(build.compiledScene)
  }
}

/** Builds an entry from the product of a scene's preparation. */
function createEntry<SceneKey extends string>(input: Readonly<{
  sceneKey: SceneKey
  version: number
  origin: SceneOrigin
  prepared: boolean
  build: SightyRuntimeBuild
  styleSheet: string
  onReset: SightySceneResetHandler | undefined
  packaged?: SightyPackagedScene
}>): SceneEntry<SceneKey> {
  const addresses = input.build.compiledScene.resources.entries.map((resource) => resource.url)
  return {
    sceneKey: input.sceneKey,
    version: input.version,
    origin: input.origin,
    prepared: input.prepared,
    build: input.build,
    styleSheet: input.styleSheet,
    onReset: input.onReset,
    resourceAddresses: [...new Set(addresses)],
    packageStyleSlot: input.packaged?.styleSlot,
    packageResourceAddresses: input.packaged?.resourceAddresses ?? [],
  }
}

/** Separates the CodPlay document from the stylesheet emitted beside it by a builder. */
function resolveSceneSource(source: SightySceneCatalog[string]): Readonly<{
  sceneDoc: SceneDoc<string>
  styleSheet: string
  onReset?: SightySceneResetHandler
}> {
  if ('sceneDoc' in source) {
    return {
      sceneDoc: source.sceneDoc,
      styleSheet: source.styleSheet ?? '',
      ...(source.onReset === undefined ? {} : { onReset: source.onReset }),
    }
  }
  return { sceneDoc: source, styleSheet: '' }
}

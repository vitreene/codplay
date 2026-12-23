import type { SightySceneResetHandler } from '../types'
import type { SightyPluginDefinition } from '../plugins/plugin-definition'
import type { SightyRuntimeBuild } from './types'

/** Derives the base CodPlay instance identifier of a scene from its scenario and its key. */
export function deriveSceneInstanceId(scenarioId: string | undefined, sceneKey: string): string {
  return `sighty-${encodeURIComponent(scenarioId ?? 'sighty-scenario')}-${encodeURIComponent(sceneKey)}`
}

/** Tells where the definition of a scene comes from. */
export type SceneOrigin = 'direct' | 'deferred' | 'package'

/**
 * Everything Sighty holds for one scene once its build exists: the compiled
 * build, its stylesheet and reset handler, the resource addresses it retains
 * and its version. An entry is a value: a replacement stores a new entry, it
 * never edits the previous one.
 */
export type SceneEntry<SceneKey extends string> = Readonly<{
  sceneKey: SceneKey
  /** Starts at 1 and increases by one at each replacement of the scene. */
  version: number
  origin: SceneOrigin
  /**
   * Whether the scene's libraries, resources and stylesheet are in place. A scene
   * added by `add-scene` waits unprepared, holding only its build, until a view
   * selects it; an unprepared entry retains no resource address.
   */
  prepared: boolean
  /** Compiled scene, functions and strap collections handed to CodPlay. */
  build: SightyRuntimeBuild
  /** Stylesheet installed in the `sighty-scene:<SceneKey>` slot; empty when the scene has none. */
  styleSheet: string
  /** Converts replay reset keys into one event for this scene, when it declares one. */
  onReset: SightySceneResetHandler | undefined
  /** Resource addresses this entry retains in the registry's address count once it is prepared. */
  resourceAddresses: readonly string[]
  /** CSS slot installed by the package loader for a package scene; undefined for other origins. */
  packageStyleSlot: string | undefined
  /** Addresses the package loader prepared for a package scene; empty for other origins. */
  packageResourceAddresses: readonly string[]
  /** Plugin type and perso id when this scene carries one registered plugin. */
  plugin?: SightyPluginSceneEntry
}>

/** Identifies the registered plugin component carried by one direct scene. */
export type SightyPluginSceneEntry = Readonly<{
  type: string
  persoId: string
  definition: SightyPluginDefinition
}>

/** Reports the addresses whose count crossed zero during one registry change. */
export type SceneRegistryChange = Readonly<{
  /** Addresses retained by no entry before the change and by one entry after it: to be loaded. */
  introduced: readonly string[]
  /** Addresses retained by an entry before the change and by none after it: to be released. */
  freed: readonly string[]
}>

/** Copy of the registry data, used to restore it after a failed attempt. */
export type SceneRegistrySnapshot<SceneKey extends string> = Readonly<{
  entries: ReadonlyMap<SceneKey, SceneEntry<SceneKey>>
  counts: ReadonlyMap<string, number>
}>

/**
 * Owns the scene entries of one runtime, indexed by scene key, together with
 * the CodPlay instance identifiers and the count of retained resource
 * addresses. It holds data only: loading, styling and instantiating a scene
 * are done by the classes that read it.
 *
 * Why a count per address: two scenes may use the same image. An address is
 * released when the last entry that retains it leaves, not before; the count
 * replaces recomputing the union of every scene's resources at each change.
 */
export class SceneRegistry<SceneKey extends string> {
  /** One entry per scene whose build exists. */
  private readonly entries = new Map<SceneKey, SceneEntry<SceneKey>>()
  /** Number of entries that retain each resource address. */
  private counts = new Map<string, number>()
  /** Base CodPlay instance identifier of each scene known to the runtime. */
  private readonly instanceIds: Map<SceneKey, string>
  /** Plugin definitions used to identify plugin scenes from compiled perso types. */
  private readonly pluginDefinitions: ReadonlyMap<string, SightyPluginDefinition>
  /** Ensures a stable plugin perso id identifies only one authored scene key. */
  private readonly pluginSceneKeyByPersoId = new Map<string, SceneKey>()

  /** Derives the identifier of a scene added after creation, which has none from the host. */
  private readonly deriveInstanceId: (sceneKey: SceneKey) => string

  /**
   * Creates a registry that knows the base instance identifier of each scene
   * declared at creation, and derives one for each scene added later.
   */
  constructor(
    instanceIds: Readonly<Record<SceneKey, string>>,
    deriveInstanceId: (sceneKey: SceneKey) => string,
    pluginDefinitions: ReadonlyMap<string, SightyPluginDefinition> = new Map(),
  ) {
    this.instanceIds = new Map(Object.entries(instanceIds) as [SceneKey, string][])
    this.deriveInstanceId = deriveInstanceId
    this.pluginDefinitions = pluginDefinitions
  }

  /** Returns the entry of one scene, or undefined while its build does not exist. */
  get(sceneKey: SceneKey): SceneEntry<SceneKey> | undefined {
    return this.entries.get(sceneKey)
  }

  /** Returns plugin metadata when one scene contains exactly one registered plugin perso. */
  getPluginScene(sceneKey: SceneKey): SightyPluginSceneEntry | undefined {
    return this.entries.get(sceneKey)?.plugin
  }

  /** Tells whether the scene has an entry. */
  has(sceneKey: SceneKey): boolean {
    return this.entries.has(sceneKey)
  }

  /** Lists the scene keys that have an entry, in insertion order. */
  keys(): readonly SceneKey[] {
    return [...this.entries.keys()]
  }

  /** Tells whether the scene's entry comes from a loaded package. */
  isPackaged(sceneKey: SceneKey): boolean {
    return this.entries.get(sceneKey)?.origin === 'package'
  }

  /** Returns the base CodPlay instance identifier of a scene, or undefined when none was supplied. */
  instanceIdFor(sceneKey: SceneKey): string | undefined {
    return this.instanceIds.get(sceneKey)
  }

  /**
   * Returns the base instance identifier of a scene, giving it a derived one
   * when it has none: the scene was added after creation.
   */
  assignInstanceId(sceneKey: SceneKey): string {
    const existing = this.instanceIds.get(sceneKey)
    if (existing !== undefined) return existing
    const derived = this.deriveInstanceId(sceneKey)
    this.instanceIds.set(sceneKey, derived)
    return derived
  }

  /**
   * Stores an entry in place of the one with the same scene key, if any, and
   * updates the address count: only prepared entries retain their addresses.
   */
  put(entry: SceneEntry<SceneKey>): SceneRegistryChange {
    const previous = this.entries.get(entry.sceneKey)
    const plugin = this.resolvePluginScene(entry)
    const duplicateSceneKey = plugin === undefined ? undefined : this.pluginSceneKeyByPersoId.get(plugin.persoId)
    if (plugin !== undefined && duplicateSceneKey !== undefined && duplicateSceneKey !== entry.sceneKey) {
      throw new Error(`Sighty plugin perso id ${plugin.persoId} is declared by both ${duplicateSceneKey} and ${entry.sceneKey}.`)
    }
    const storedEntry: SceneEntry<SceneKey> = plugin === undefined
      ? { ...entry, plugin: undefined }
      : { ...entry, plugin }
    const introduced: string[] = []
    if (storedEntry.prepared) {
      for (const address of storedEntry.resourceAddresses) {
        const count = this.counts.get(address) ?? 0
        if (count === 0) introduced.push(address)
        this.counts.set(address, count + 1)
      }
    }
    const freed = previous?.prepared === true ? this.decrement(previous.resourceAddresses) : []
    if (previous?.plugin !== undefined) this.pluginSceneKeyByPersoId.delete(previous.plugin.persoId)
    this.entries.set(entry.sceneKey, storedEntry)
    if (plugin !== undefined) this.pluginSceneKeyByPersoId.set(plugin.persoId, entry.sceneKey)
    return { introduced, freed }
  }

  /** Removes the entry of a scene and returns the addresses that no entry retains any more. */
  remove(sceneKey: SceneKey): readonly string[] {
    const previous = this.entries.get(sceneKey)
    if (previous === undefined) return []
    this.entries.delete(sceneKey)
    if (previous.plugin !== undefined) this.pluginSceneKeyByPersoId.delete(previous.plugin.persoId)
    return previous.prepared ? this.decrement(previous.resourceAddresses) : []
  }

  /** Tells whether at least one prepared entry retains the address. */
  isRetained(address: string): boolean {
    return this.counts.has(address)
  }

  /** Lists every address retained by at least one entry. */
  addresses(): readonly string[] {
    return [...this.counts.keys()]
  }

  /** Removes every entry and returns every address that was retained. */
  clear(): readonly string[] {
    const addresses = this.addresses()
    this.entries.clear()
    this.pluginSceneKeyByPersoId.clear()
    this.counts = new Map()
    return addresses
  }

  /** Copies the entries and the address count. */
  capture(): SceneRegistrySnapshot<SceneKey> {
    return { entries: new Map(this.entries), counts: new Map(this.counts) }
  }

  /** Puts back the entries and the address count of a snapshot. */
  restore(snapshot: SceneRegistrySnapshot<SceneKey>): void {
    this.entries.clear()
    this.pluginSceneKeyByPersoId.clear()
    for (const [sceneKey, entry] of snapshot.entries) {
      this.entries.set(sceneKey, entry)
      if (entry.plugin !== undefined) this.pluginSceneKeyByPersoId.set(entry.plugin.persoId, sceneKey)
    }
    this.counts = new Map(snapshot.counts)
  }

  /** Derives one plugin scene entry and enforces the helper's one-person scene shape. */
  private resolvePluginScene(entry: SceneEntry<SceneKey>): SightyPluginSceneEntry | undefined {
    if (this.pluginDefinitions.size === 0) return undefined
    const stories = Object.values(entry.build.compiledScene.scene.stories)
    const persos = stories.flatMap((story) => story.persos)
    const pluginPersos = persos.filter((perso) => this.pluginDefinitions.has(perso.type))
    if (pluginPersos.length === 0) return undefined
    if (stories.length !== 1 || persos.length !== 1 || pluginPersos.length !== 1) {
      throw new Error(`Sighty plugin scene ${entry.sceneKey} must contain one story and one plugin perso only.`)
    }
    const perso = pluginPersos[0]
    if (perso === undefined) return undefined
    const definition = this.pluginDefinitions.get(perso.type)
    if (definition === undefined) return undefined
    return { type: perso.type, persoId: perso.id, definition }
  }

  /** Lowers the count of each address and returns those that reached zero. */
  private decrement(addresses: readonly string[]): readonly string[] {
    const freed: string[] = []
    for (const address of addresses) {
      const count = (this.counts.get(address) ?? 0) - 1
      if (count > 0) {
        this.counts.set(address, count)
        continue
      }
      this.counts.delete(address)
      freed.push(address)
    }
    return freed
  }
}

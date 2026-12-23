import type { CodPlayResourceRegistration } from 'codplay'
import type { SceneRegistry, SceneEntry } from './scene-registry'
import type { RuntimeSceneStyles } from './scene-styles'
import type { SightyRuntimeState } from './state'
import type { RuntimeUndoLog } from './undo-log'

/**
 * Owns the resources of the scenes: it preloads the addresses their entries
 * declare, registers their ownership with CodPlay, and releases the addresses
 * no entry retains any more. Preloading stays a step apart from compiling a
 * scene and from creating its occurrence (plan d'unification, § 4.4).
 *
 * What it releases is recorded in the undo log: a release waits for the request
 * to succeed, and a failed request gets its addresses back.
 */
export class RuntimeSceneResources<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Undo log that holds the releases until the request succeeds. */
  private readonly log: RuntimeUndoLog
  /** Installs and clears the stylesheets of the scenes. */
  private readonly styles: RuntimeSceneStyles<SceneKey>

  /** Creates the resources service of one runtime over its registry. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    registry: SceneRegistry<SceneKey>,
    log: RuntimeUndoLog,
    styles: RuntimeSceneStyles<SceneKey>,
  ) {
    this.state = state
    this.registry = registry
    this.log = log
    this.styles = styles
  }

  /** Preloads the resources of the given entries and registers their ownership with CodPlay. */
  async preloadEntries(entries: readonly SceneEntry<SceneKey>[]): Promise<void> {
    const manifests = entries.map((entry) => entry.build.compiledScene.resources)
    const urls = [...new Set(manifests.flatMap((manifest) => manifest.entries.map((resource) => resource.url)))]
    if (urls.length === 0) return

    const result = await this.state.owner.preload.load({
      manifest: manifests,
      options: { mode: this.state.preloadMode, container: this.state.root },
    })
    if (!result.ok) throw new Error(`Le préchargement Sighty a échoué : ${result.error.message}`)

    const registration: CodPlayResourceRegistration = {
      loaded: result.data.loaded,
      skipped: result.data.skipped,
      metadata: result.data.metadata,
      ...(result.data.media === undefined ? {} : { media: result.data.media }),
    }
    this.state.owner.resources.register(registration)
  }

  /**
   * Cancels pending preloads and releases every retained address, leaving the
   * registry empty. When an attempt is open, its undo reloads the entries and
   * the addresses it released.
   */
  releaseAll(): void {
    const snapshot = this.log.isOpen ? this.registry.capture() : undefined
    this.state.owner.preload.cancel()
    this.state.owner.preload.release(this.registry.clear())
    if (snapshot === undefined) return
    this.log.record(async () => {
      this.state.owner.preload.cancel()
      const current = this.registry.addresses()
      if (current.length > 0) this.state.owner.preload.release(current)
      this.registry.restore(snapshot)
      await this.preloadEntries([...snapshot.entries.values()])
    })
  }

  /**
   * Holds until the attempt succeeds the release of what an entry left behind:
   * the addresses `freed` by the registry and those its package provided that
   * no entry retains, its package's stylesheet slot and, when `clearStyle` is
   * set, its own stylesheet slot.
   */
  releaseAfterCommit(entry: SceneEntry<SceneKey>, freed: readonly string[], clearStyle: boolean): void {
    this.log.onCommit(() => {
      const addresses = [...freed]
      for (const address of entry.packageResourceAddresses) {
        if (!this.registry.isRetained(address) && !addresses.includes(address)) addresses.push(address)
      }
      if (clearStyle) this.styles.clear(entry.sceneKey)
      if (entry.packageStyleSlot !== undefined) this.state.owner.preload.css.clear(entry.packageStyleSlot)
      if (addresses.length > 0) this.state.owner.preload.release(addresses)
    })
  }
}

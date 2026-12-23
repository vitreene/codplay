import type { CodPlay } from 'codplay'
import { sceneStyleSlot } from './host-styles'
import type { SceneEntry, SceneRegistry } from './scene-registry'

/**
 * Owns the stylesheets of the scenes, as opposed to the ones the host supplies
 * (`RuntimeHostStyles`) and the ones a scene package carries. Each stylesheet
 * lives in the stable `sighty-scene:<SceneKey>` slot of CodPlay's scoped CSS
 * channel; the class remembers the slots it filled, so that it clears exactly
 * those.
 */
export class RuntimeSceneStyles<SceneKey extends string> {
  /** CodPlay owner whose preload channel holds the stylesheet slots. */
  private readonly owner: CodPlay
  /** Root element the stylesheets are scoped to. */
  private readonly root: HTMLElement
  /** Registry of the scene entries, by scene key. */
  private readonly registry: SceneRegistry<SceneKey>
  /** Scene keys whose stylesheet is currently installed in a `sighty-scene:<key>` slot. */
  private readonly installed = new Set<SceneKey>()

  /** Creates the scene styles of one runtime over its registry. */
  constructor(owner: CodPlay, root: HTMLElement, registry: SceneRegistry<SceneKey>) {
    this.owner = owner
    this.root = root
    this.registry = registry
  }

  /** Installs one entry's stylesheet in its stable slot, scoped to the Sighty root. */
  install(entry: SceneEntry<SceneKey>): void {
    if (entry.origin === 'package' || entry.styleSheet.trim() === '') return
    this.owner.preload.css.set({
      slot: sceneStyleSlot(entry.sceneKey),
      cssText: entry.styleSheet,
      container: this.root,
    })
    this.installed.add(entry.sceneKey)
  }

  /**
   * Puts the stylesheet of an entry in the scene's slot, replacing what the slot
   * held, or clears the slot when the entry carries none. Called with no entry,
   * it clears the slot of `sceneKey`.
   */
  apply(entry: SceneEntry<SceneKey> | undefined, sceneKey = entry?.sceneKey): void {
    if (sceneKey === undefined) return
    if (entry !== undefined && entry.origin !== 'package' && entry.styleSheet.trim() !== '') {
      this.install(entry)
      return
    }
    this.clear(sceneKey)
  }

  /** Clears the slot of one scene's stylesheet, when this class installed it. */
  clear(sceneKey: SceneKey): void {
    if (this.installed.delete(sceneKey)) this.owner.preload.css.clear(sceneStyleSlot(sceneKey))
  }

  /**
   * Installs the stylesheet of every entry that has one, and clears the slots
   * of installed stylesheets whose entry is gone. Stylesheets of package scenes
   * belong to the package and are left alone.
   */
  installAll(): void {
    for (const sceneKey of [...this.installed]) {
      const entry = this.registry.get(sceneKey)
      if (entry !== undefined && entry.styleSheet !== '') continue
      this.clear(sceneKey)
    }
    for (const sceneKey of this.registry.keys()) {
      const entry = this.registry.get(sceneKey)
      if (entry !== undefined) this.install(entry)
    }
  }

  /** Clears the slots of the installed scene stylesheets, keeping the package-owned ones. */
  clearAll(): void {
    for (const sceneKey of this.installed) {
      this.owner.preload.css.clear(sceneStyleSlot(sceneKey))
    }
    this.installed.clear()
  }
}

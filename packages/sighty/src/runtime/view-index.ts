import { resolveInitialAnchor } from '../navigation/composition'
import { createViewIndex, getStartEntry } from '../navigation/graph-index'
import type { IndexedEntry, ViewIndex } from '../navigation/types'
import type { SightyViewGraph } from '../types'
import { collectSceneKeys } from './helpers'

/**
 * Everything the runtime derives from the views of the scenario, computed
 * together: it is published whole or not at all.
 */
export type RuntimeViewDerivation<SceneKey extends string, SlotName extends string> = Readonly<{
  /** Navigation index of the views. */
  index: ViewIndex<SceneKey, SlotName>
  /** Scenes the views designate, in declaration order. */
  sceneKeys: readonly SceneKey[]
  /** Starting view, which carries the layout scene and the slots; absent when the scenario has no view. */
  layoutEntry: IndexedEntry<SceneKey, SlotName> | undefined
  /** Deepest entry of the starting branch, where a composition begins; absent without a starting view. */
  initialAnchor: IndexedEntry<SceneKey, SlotName> | undefined
}>

/**
 * Owns the view index of the scenario and what is derived from it: the scenes
 * the views designate, the starting view and the initial anchor (spec § 2). The
 * index is computed from `scenario.views` and rebuilt after a request that
 * changed the views; it never is a second definition of the course.
 */
export class RuntimeViewIndex<SceneKey extends string, SlotName extends string> {
  /** Current derivation; replaced as one object by a rebuild or a restoration. */
  private derivation: RuntimeViewDerivation<SceneKey, SlotName>

  /** Derives the index of the views the scenario declares at construction. */
  constructor(views: SightyViewGraph<SceneKey, SlotName>) {
    this.derivation = this.derive(views)
  }

  /** Returns the navigation index of the views. */
  get index(): ViewIndex<SceneKey, SlotName> {
    return this.derivation.index
  }

  /** Returns the scenes the views designate, in declaration order. */
  get sceneKeys(): readonly SceneKey[] {
    return this.derivation.sceneKeys
  }

  /** Returns the starting view, when the scenario has one. */
  get layoutEntry(): IndexedEntry<SceneKey, SlotName> | undefined {
    return this.derivation.layoutEntry
  }

  /** Returns the deepest entry of the starting branch, when the scenario has a starting view. */
  get initialAnchor(): IndexedEntry<SceneKey, SlotName> | undefined {
    return this.derivation.initialAnchor
  }

  /** Returns the starting view, which a physical mounting requires. */
  requireLayoutEntry(): IndexedEntry<SceneKey, SlotName> {
    const entry = this.derivation.layoutEntry
    if (entry === undefined) throw new Error('Le fichier Sighty ne contient aucune vue layout.')
    return entry
  }

  /** Returns the initial anchor, which a composition requires. */
  requireInitialAnchor(): IndexedEntry<SceneKey, SlotName> {
    const anchor = this.derivation.initialAnchor
    if (anchor === undefined) throw new Error('Le fichier Sighty ne contient aucune vue layout.')
    return anchor
  }

  /** Returns the scene the starting view designates: the one that carries the slots. */
  layoutSceneKey(): SceneKey {
    const sceneKey = this.derivation.layoutEntry?.view.view.scene
    if (sceneKey === undefined) {
      throw new Error('La vue de départ du scénario doit désigner la scène qui porte ses slots.')
    }
    return sceneKey
  }

  /**
   * Derives the index again from the views the scenario now declares. The
   * starting view must still designate a scene; otherwise nothing is replaced.
   */
  rebuild(views: SightyViewGraph<SceneKey, SlotName>): void {
    const next = this.derive(views)
    if (next.layoutEntry?.view.view.scene === undefined) {
      throw new Error('La mutation Sighty doit conserver une scène sur la vue de départ.')
    }
    this.derivation = next
  }

  /** Returns the current derivation, to put back with `restore`. */
  capture(): RuntimeViewDerivation<SceneKey, SlotName> {
    return this.derivation
  }

  /** Puts back a derivation `capture` returned: the undo of a rebuild. */
  restore(captured: RuntimeViewDerivation<SceneKey, SlotName>): void {
    this.derivation = captured
  }

  /** Computes the index of the views and everything derived from it. */
  private derive(views: SightyViewGraph<SceneKey, SlotName>): RuntimeViewDerivation<SceneKey, SlotName> {
    const index = createViewIndex(views)
    const layoutEntry = getStartEntry(index, '')
    return {
      index,
      sceneKeys: collectSceneKeys(index),
      layoutEntry,
      initialAnchor: layoutEntry === undefined ? undefined : resolveInitialAnchor(index, layoutEntry),
    }
  }
}

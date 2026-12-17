import type { CodPlay } from 'codplay'
import type { SightyRuntimeStyle } from './types'

/** Prefix reserved for the stylesheets Sighty installs for scenes. */
export const SCENE_STYLE_SLOT_PREFIX = 'sighty-scene:'

/** Returns the stable CSS slot used for one scene's stylesheet. */
export function sceneStyleSlot(sceneKey: string): string {
  return `${SCENE_STYLE_SLOT_PREFIX}${sceneKey}`
}

/**
 * Owns the stylesheets supplied by the host application, as opposed to the ones
 * carried by scenes. They are installed through CodPlay's scoped CSS channel
 * before materialization, and replaced or cleared by `runtime.setStyle`.
 */
export class RuntimeHostStyles {
  /** CodPlay owner whose preload channel holds the stylesheet slots. */
  private readonly owner: CodPlay
  /** Root element that receives the host stylesheets. */
  private readonly root: HTMLElement
  /** CSS text of each host slot, by slot name. */
  private readonly styles: Map<string, string>
  /** Tells whether the runtime is initialized: a slot change is applied at once only then. */
  private readonly isInitialized: () => boolean

  /** Creates the host styles of one runtime from its configured styles. */
  constructor(
    owner: CodPlay,
    root: HTMLElement,
    styles: readonly SightyRuntimeStyle[],
    isInitialized: () => boolean,
  ) {
    this.owner = owner
    this.root = root
    this.styles = new Map(styles.map(({ slot, cssText }) => [slot, cssText]))
    this.isInitialized = isInitialized
  }

  /** Installs every host stylesheet in its slot, scoped to the runtime root. */
  install(): void {
    for (const [slot, cssText] of this.styles) {
      this.owner.preload.css.set({ slot, cssText, container: this.root })
    }
  }

  /** Clears every host stylesheet slot. */
  clear(): void {
    for (const slot of this.styles.keys()) this.owner.preload.css.clear(slot)
  }

  /** Replaces or removes one host stylesheet; `null` or blank CSS removes it. */
  set(slot: string, cssText: string | null): void {
    if (slot.length === 0 || slot.startsWith(SCENE_STYLE_SLOT_PREFIX)) {
      throw new Error('Un slot de style applicatif Sighty non vide et hors du préfixe de scène est requis.')
    }
    if (cssText === null || cssText.trim() === '') {
      this.styles.delete(slot)
      if (this.isInitialized()) this.owner.preload.css.clear(slot)
      return
    }
    this.styles.set(slot, cssText)
    if (this.isInitialized()) this.owner.preload.css.set({ slot, cssText, container: this.root })
  }
}

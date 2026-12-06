import { createActor } from 'xstate'
import { decorEditorMachine, resolveAttachedDecor } from './machine'
import type { AttachedItem, DecorEditorMachineContext } from './machine'
import { panelsForTypes } from './palette-panel'
import type { PaletteConfig, PanelId } from './palette-panel'
import { resolveFieldAcrossItems } from './field-state'
import type { FieldState } from './field-state'
import { hasExplicitPlacementGeometry } from '../app/commands/offset-placement'
import { buildPatchFromPath } from './path-patch'
import type {
  DecorPatch, DecorPreset, ItemIdentity, ItemMediaFile, ItemPoseState, ItemType, ResolvedDecor,
} from './types'

// ─── Public snapshot type ────────────────────────────────────────────────────

export type DecorEditorSnapshot = {
  context: DecorEditorMachineContext
  value: string
}

export type Unsubscribe = () => void

/** Un écart par item affecté par la mutation courante (item unique = tableau à 1 élément). */
export type DecorChangeEntry = { itemId: string; patch: DecorPatch }

// ─── Options ─────────────────────────────────────────────────────────────────

export interface DecorEditorCatalogs {
  presets: DecorPreset[]
  palette: PaletteConfig
}

export interface AttachItemInput {
  itemId: string
  itemType: ItemType
  defaults: ResolvedDecor
  chain: DecorPatch[]
  patch: DecorPatch
  isTemporary?: boolean
  /** Property paths changed by the user for the currently displayed target. */
  modifiedProperties?: readonly string[]
  identity?: ItemIdentity
  pose?: ItemPoseState
  mediaFile?: ItemMediaFile
  autoStyle?: Readonly<Record<string, string | number>>
}

// ─── Controller ──────────────────────────────────────────────────────────────

export class DecorEditorController {
  private actor: ReturnType<typeof createActor<typeof decorEditorMachine>>
  private catalogs: DecorEditorCatalogs
  private decorChangeCallbacks = new Set<(entries: DecorChangeEntry[]) => void>()
  private interactionEndCallbacks = new Set<() => void>()
  private zonePlacementCallbacks = new Set<(useZone: boolean) => void>()
  private removeTrajectoryCallbacks = new Set<() => void>()

  constructor(catalogs: DecorEditorCatalogs) {
    this.catalogs = catalogs
    this.actor = createActor(decorEditorMachine, { input: {} })
    this.actor.start()
  }

  destroy(): void {
    this.actor.stop()
    this.decorChangeCallbacks.clear()
    this.interactionEndCallbacks.clear()
    this.zonePlacementCallbacks.clear()
  }

  // ── Subscription ────────────────────────────────────────────────────────────

  subscribe(callback: (snapshot: DecorEditorSnapshot) => void): Unsubscribe {
    callback(this.getSnapshot())
    const sub = this.actor.subscribe(s => {
      callback({ context: s.context, value: String(s.value) })
    })
    return () => sub.unsubscribe()
  }

  getSnapshot(): DecorEditorSnapshot {
    const s = this.actor.getSnapshot()
    return { context: s.context, value: String(s.value) }
  }

  private send(event: Parameters<typeof this.actor.send>[0]): void {
    this.actor.send(event)
  }

  private getItems(): AttachedItem[] {
    return this.actor.getSnapshot().context.items
  }

  // ── Item lifecycle ──────────────────────────────────────────────────────────

  /** Item unique = tableau à un élément — pas d'API séparée pour la sélection simple. */
  attachItems(inputs: AttachItemInput[]): void {
    const initialPanelId = panelsForTypes(inputs.map(i => i.itemType), this.catalogs.palette)[0] ?? ''
    this.send({
      type: 'ITEMS.ATTACH',
      items: inputs.map(input => ({
        itemId: input.itemId,
        itemType: input.itemType,
        defaults: input.defaults,
        chain: input.chain,
        patch: input.patch,
        isTemporary: input.isTemporary,
        modifiedProperties: input.modifiedProperties,
        identity: input.identity,
        pose: input.pose,
        mediaFile: input.mediaFile,
        autoStyle: input.autoStyle,
      })),
      initialPanelId,
    })
  }

  detach(): void {
    this.send({ type: 'ITEMS.DETACH' })
  }

  // ── Panel / modes ────────────────────────────────────────────────────────────

  selectPanel(panelId: PanelId): void {
    this.send({ type: 'PANEL.SELECT', panelId })
  }

  /** Intersection des panneaux pertinents pour tous les items attachés (contrat de multi-sélection). */
  getPanelsForCurrentItems(): PanelId[] {
    const items = this.getItems()
    if (items.length === 0) return []
    return panelsForTypes(items.map(i => i.itemType), this.catalogs.palette)
  }

  getPaletteConfig(): PaletteConfig {
    return this.catalogs.palette
  }

  getPresets(): DecorPreset[] {
    return this.catalogs.presets
  }

  /** Requests the host to store or clear the current item's explicit geometry. */
  requestZonePlacement(useZone: boolean): void {
    for (const callback of this.zonePlacementCallbacks) callback(useZone)
  }

  /** Subscribes to the host operation behind the derived zone placement checkbox. */
  onZonePlacementRequest(callback: (useZone: boolean) => void): Unsubscribe {
    this.zonePlacementCallbacks.add(callback)
    return () => this.zonePlacementCallbacks.delete(callback)
  }

  /** Reports whether the attached single item currently follows its zone or explicit geometry. */
  getZonePlacementMode(): 'zone' | 'geometry' | null {
    const items = this.getItems()
    if (items.length !== 1) return null
    const decor = resolveAttachedDecor(items[0]!)
    if (typeof decor.zoneId !== 'string' || decor.zoneId.length === 0) return null
    return hasExplicitPlacementGeometry(decor.offset) ? 'geometry' : 'zone'
  }

  // ── Decor editing ───────────────────────────────────────────────────────────

  /** Appliqué à chaque item attaché, identiquement (contrat de multi-sélection). */
  applyPatch(patch: DecorPatch): void {
    this.send({ type: 'PATCH.APPLY', patch })
    this.emitDecorChange()
  }

  /**
   * Construit un écart à partir d'un chemin générique ("groupe.propriete", ou racine) et
   * l'applique — même règle que `applyPatch` (contrat de multi-sélection). Le rendu appelle cette méthode
   * sans connaître la structure du décor, symétrique de `resolveField`/`hasOwnPatch` en
   * lecture : aucune limitation du rendu à `style.*`.
   */
  applyPathPatch(path: string, value: unknown): void {
    this.applyPatch(buildPatchFromPath(path, value))
  }

  /** Contrôle « hériter » — masqué en multi-sélection : no-op tant que plusieurs items sont attachés. */
  stripInherited(path: string): void {
    if (this.getItems().length > 1) return
    this.send({ type: 'PATCH.STRIP', path })
    this.emitDecorChange()
  }

  /** Replaces the open modified-property projection used by the palette rendering layer. */
  setModifiedProperties(itemId: string, paths: readonly string[]): void {
    this.send({ type: 'MODIFIED.SET', itemId, paths: [...new Set(paths)] })
  }

  applyPreset(name: string): void {
    const preset = this.catalogs.presets.find(p => p.name === name)
    if (!preset) return
    this.send({ type: 'PRESET.APPLY', patch: preset.patch })
    this.emitDecorChange()
  }

  // ── Field resolution (multi-sélection) ──────────────────────────────────────

  /** État d'un champ à travers tous les items attachés — valeur commune, ou mixte (contrat de multi-sélection). */
  resolveField<T>(path: string): FieldState<T> {
    const decors = this.getItems().map(resolveAttachedDecor)
    return resolveFieldAcrossItems<T>(decors, path)
  }

  /**
   * Vrai si l'item unique attaché porte un écart explicite sur cette propriété
   * (distinct de la valeur résolue — sert au marqueur « hériter »). Toujours
   * faux en multi-sélection (le contrôle n'existe pas dans ce cas, multi-sélection).
   */
  hasOwnPatch(path: string): boolean {
    const items = this.getItems()
    if (items.length !== 1) return false
    const segments = path.split('.')
    let current: unknown = items[0]!.patch
    for (const segment of segments) {
      if (current === null || typeof current !== 'object' || !(segment in current)) return false
      current = (current as Record<string, unknown>)[segment]
    }
    return true
  }

  /** Returns whether the current single item has a user modification on this property path. */
  isPropertyModified(path: string): boolean {
    const items = this.getItems()
    return items.length === 1 && items[0]!.modifiedProperties.includes(path)
  }

  /** Returns the current modified-property paths for the single attached item. */
  getModifiedProperties(): string[] {
    const items = this.getItems()
    return items.length === 1 ? [...items[0]!.modifiedProperties] : []
  }

  /**
   * Vrai si l'item unique attaché affiche un décor temporaire (état live au playhead, jamais
   * enregistré) plutôt qu'un décor réel — voir `specs/editor-v2-integration-spec.md`. Piloté en
   * DONNÉE ; le rendu décide seul comment le signaler visuellement. Toujours faux en multi-
   * sélection (même garde que `hasOwnPatch`).
   */
  /** The file of the single media item shown, when the host knows it. */
  getMediaFile(): ItemMediaFile | undefined {
    const items = this.getItems()
    return items.length === 1 ? items[0]!.mediaFile : undefined
  }

  /** What the pose tab can do for the single item shown: edit here or not, and whether the item moves. */
  getPoseState(): ItemPoseState | undefined {
    const items = this.getItems()
    return items.length === 1 ? items[0]!.pose : undefined
  }

  /** The pre-designed animation the single keyframe shown carries: its own, never inherited. */
  getOwnAnimation(): Readonly<{ name: string; repetitions: number; cycleMs?: number }> | undefined {
    const items = this.getItems()
    return items.length === 1 ? items[0]!.patch.animation : undefined
  }

  /** Asks the host to stop the item moving; the palette writes no document itself. */
  requestRemoveTrajectory(): void {
    for (const callback of this.removeTrajectoryCallbacks) callback()
  }

  /** The host listens to the request to remove the trajectory of the item shown. */
  onRemoveTrajectoryRequest(callback: () => void): Unsubscribe {
    this.removeTrajectoryCallbacks.add(callback)
    return () => this.removeTrajectoryCallbacks.delete(callback)
  }

  /** The style the automatic text size computes for the single item shown, when it has one. */
  getAutoStyle(): Readonly<Record<string, string | number>> | undefined {
    const items = this.getItems()
    return items.length === 1 ? items[0]!.autoStyle : undefined
  }

  isTemporary(): boolean {
    const items = this.getItems()
    return items.length === 1 && items[0]!.isTemporary === true
  }

  // ── Read access ──────────────────────────────────────────────────────────────

  /** Écart de chaque item attaché (item unique = tableau à 1 élément). */
  getPatches(): DecorChangeEntry[] {
    return this.getItems().map(item => ({ itemId: item.itemId, patch: item.patch }))
  }

  // ── Change notifications ─────────────────────────────────────────────────────

  onDecorChange(cb: (entries: DecorChangeEntry[]) => void): Unsubscribe {
    this.decorChangeCallbacks.add(cb)
    return () => this.decorChangeCallbacks.delete(cb)
  }

  /**
   * Signal de bord "l'utilisateur vient de terminer une interaction sur un champ" — le rendu
   * l'appelle sur l'événement natif `'change'` des contrôles continus (couleur, curseur : `'input'`
   * n'a pas de fin détectable), ou juste après le patch d'un contrôle déjà discret (nombre,
   * sélection, texte — sa propre fin de geste). Généralise le flush de fin de phase au-delà du seul
   * CS : dedit ne
   * décide pas lui-même de la cadence de commit (contrat de phase — jamais de debounce ici), il ne fait
   * que relayer ce signal à l'hôte, qui en reste seul juge.
   */
  onInteractionEnd(cb: () => void): Unsubscribe {
    this.interactionEndCallbacks.add(cb)
    return () => this.interactionEndCallbacks.delete(cb)
  }

  notifyInteractionEnd(): void {
    for (const cb of this.interactionEndCallbacks) cb()
  }

  private emitDecorChange(): void {
    const entries = this.getPatches()
    if (entries.length === 0) return
    for (const cb of this.decorChangeCallbacks) cb(entries)
  }

}

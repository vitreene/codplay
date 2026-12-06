import type { ItemType } from './types'
import type { IconName } from '../ui/icons'

// ─── Panel configuration — fournie par l'hôte, jamais câblée en dur dans dedit ────
//
// Sépare strictement le CONTRAT (décor, résolution d'héritage, multi-sélection —
// aucune notion de panneau) de la couche de RENDU (dupliquable/adaptable sans
// toucher au contrat). Voir `specs/editor-v2-integration-spec.md`.

export type PanelId = string

export type PanelFieldKind = 'color' | 'number' | 'slider' | 'boolean' | 'select' | 'icon-select' | 'text' | 'font'

export interface IconOption {
  value: string
  icon: IconName
  /** Libellé sous le picto : l'option devient une tuile (picto 18 px, libellé 11 px). */
  label?: string
}

export interface PanelField {
  /** Chemin dans DecorPatch : "style.background-color", "style.font-size", "custom"… */
  path: string
  kind: PanelFieldKind
  label: string
  /** Pour kind: 'select' uniquement. */
  options?: string[]
  /** Pour kind: 'select' uniquement — libellé affiché d'une option dont la valeur n'est pas lisible telle quelle. */
  optionLabels?: Record<string, string>
  /** Pour kind: 'icon-select' uniquement — boutons icônes, sans label (ex. alignement) ou en tuiles avec `label`. */
  iconOptions?: IconOption[]
  /**
   * Pour kind: 'boolean' uniquement — valeur écrite pour actif/inactif. Le plus souvent
   * une valeur CSS (ex. "bold"/"normal") pour un champ sous `style.*`, mais un module hors
   * `style` (ex. `textAutoSize.enabled`) porte un vrai booléen TypeScript, pas une chaîne —
   * le rendu n'a pas à imposer un format de valeur au décor (selon le moteur de panneaux).
   */
  trueValue?: string | boolean
  falseValue?: string | boolean
  /** Pour kind: 'boolean' uniquement — icône affichée à la place du label texte (ex. B/I). */
  icon?: IconName
  /** Pour kind: 'boolean' uniquement — lettre affichée à la place de l'icône (gras : B, italique : I), `glyphStyle` en précise la fonte. */
  glyph?: string
  glyphStyle?: 'bold' | 'italic'
  /** Pour kind: 'slider' uniquement — bornes de la plage (valeurs saisies, avant échelle). */
  min?: number
  max?: number
  step?: number
  /** Pour kind: 'slider' uniquement — valeur affichée tant que la propriété n'est pas posée (sa valeur par défaut). */
  fallback?: number
  /** Pour kind: 'slider' uniquement — unité affichée après la valeur lue à côté du curseur (ex. "%"). */
  unit?: string
  /** Titre de section affiché avant ce champ quand il diffère de celui du champ précédent. */
  section?: string
  /** Aide du champ, en `title` (aucune phrase d'aide sous l'action). */
  help?: string
  /** Pour kind: 'slider' uniquement — la valeur est un nombre simple écrit tel quel à `path` (un module hors `style`, comme `offset`). */
  plain?: boolean
  /** Pour kind: 'slider' uniquement — la pastille de valeur se tape : le curseur règle, la saisie aussi. */
  editable?: boolean
  /** Pour un curseur `plain` : la valeur affichée est la valeur écrite × `factor` (l'échelle 1,5 se lit 150 %), en nombres entiers. */
  factor?: number
  /** Pour kind: 'slider' uniquement — autres chemins écrits avec la même valeur (l'échelle uniforme écrit `scale.x` et `scale.y`). */
  mirrorPaths?: string[]
  /** Sur le premier champ d'une section — chemins que le « RAZ » de la section retire du décor. */
  sectionReset?: string[]
  /** Pour un curseur `plain` — chemins que le « RAZ » au bout de sa ligne retire du décor (un champ sans titre de section). */
  rowReset?: string[]
  /** Le champ ne se règle que sur un keyframe de pose (ou l'état initial) ; grisé ailleurs, avec la raison. */
  needsPose?: boolean
  /** Le champ n'est pas offert quand l'item suit la tangente de sa trajectoire (sa rotation est celle du chemin). */
  hiddenOnTangent?: boolean
  /** Pour kind: 'slider' uniquement — chemin d'un champ booléen qui, actif, fait calculer cette valeur : le curseur est grisé et lit la valeur calculée. */
  automaticWhen?: string
  /** Pour kind: 'icon-select' uniquement — option montrée active tant que la propriété n'est pas posée (sa valeur par défaut). */
  fallbackValue?: string
}

/** Zone placement selector whose state is derived from Decor, not stored as a second mode field. */
export interface ZonePlacementField {
  kind: 'zone-placement'
  label: string
  section?: string
  help?: string
}

/** An action of the panel rather than a property: a link that asks the host, or returns properties to inheritance. */
export interface ActionField {
  kind: 'action'
  label: string
  action: 'remove-trajectory' | 'reset-pose'
  help?: string
  /** For `reset-pose`: the paths returned to inheritance. */
  paths?: string[]
}

/** A fact about the item shown, read-only: the name or the size of its media file. */
export interface InfoField {
  kind: 'info'
  label: string
  show: 'file-name' | 'file-dimensions'
  section?: string
}

/**
 * The pre-designed animation of the keyframe shown (`Decor.animation`), played up to the next pose
 * keyframe: its choice, its repetitions and the duration of one cycle (stretched when empty).
 */
export interface ItemAnimationField {
  kind: 'item-animation'
  label: string
  section?: string
  help?: string
  /** The animations offered, by name, with their label. */
  choices: ReadonlyArray<Readonly<{ name: string; label: string }>>
  /** Label of the choice that removes the animation. */
  none: string
  /** Highest number of repetitions offered. */
  maxRepetitions: number
}

export type PaletteField = PanelField | ZonePlacementField | InfoField | ItemAnimationField

export type PalettePanel =
  | { id: PanelId; label: string; icon?: IconName; kind?: undefined; fields: PaletteField[]; needsPose?: boolean; actions?: ActionField[] }
  /** Cas spécial : mini-éditeur de code libre (contrat de palette), un seul contrôle, pas une liste de champs. */
  | { id: PanelId; label: string; icon?: IconName; kind: 'custom-code' }
  /** Cas spécial : liste des presets du catalogue (contrat de palette) — une action (fusion d'un
   *  patch complet), pas une propriété à éditer, donc pas un PanelField classique. */
  | { id: PanelId; label: string; icon?: IconName; kind: 'preset-list' }

export interface PaletteConfig {
  panels: PalettePanel[]
  /** Ids de panneaux visibles par type d'item — pas de filtrage par champ (panneaux par type). */
  panelsByItemType: Record<ItemType, PanelId[]>
}

export function panelsForType(itemType: ItemType, config: PaletteConfig): PanelId[] {
  return config.panelsByItemType[itemType] ?? []
}

/** Intersection des panneaux visibles pour plusieurs types (multi-sélection, contrat de multi-sélection). */
export function panelsForTypes(itemTypes: ItemType[], config: PaletteConfig): PanelId[] {
  if (itemTypes.length === 0) return []
  return itemTypes
    .map(type => panelsForType(type, config))
    .reduce((acc, ids) => acc.filter(id => ids.includes(id)))
}

export function findPanel(config: PaletteConfig, id: PanelId): PalettePanel | undefined {
  return config.panels.find(p => p.id === id)
}

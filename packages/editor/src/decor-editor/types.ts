import type { SelectionFrameValue as SelectionFrameV2Value } from '@codplay/selection-frame/v2'

/** V2 class value accepted by the className service. */
export type ClassNameValue = string | { add?: string; remove?: string }

// ─── Item ───────────────────────────────────────────────────────────────────

export type ItemType = 'bloc' | 'text' | 'image' | 'media' | 'video' | 'capsule' | 'story'

// ─── Flex anchor (position d'appui — résolu par l'outil attache-flex) ──────

export interface FlexAnchor {
  alignSelf: 'start' | 'center' | 'end' | 'stretch'
  justifySelf: 'start' | 'center' | 'end' | 'stretch'
}

// ─── Offset (module non-CSS, transposé en aval — conversion d’unités) ──────────────────
//
// Décalage libre (transform + dimensions), distinct de la future `position` (placement dans la
// grille d'une capsule, pas encore construite) — nommage précisé par l'auteur pour ne pas les
// confondre une fois `position` construite : ce module ne porte jamais de placement de grille.

export interface OffsetPatch {
  x?: number | null // cqw; null clears inherited placement geometry
  y?: number | null // cqw
  width?: number | null // cqw
  height?: number | null // cqw
  ratio?: number | null // contrainte l/h ; null = libre
  anchor?: FlexAnchor
  translate?: { x?: number | null; y?: number | null } // cqw
  rotate?: number // degrés
  /**
   * Whole turns added to the rotation of the segment ending here, signed (positive: clockwise);
   * local to that segment, never cascaded (`plan/2026-12-02-boucle-de-tween-plan.md`, L-11).
   */
  turns?: number
  /**
   * Tangent item only: the rotation offset, in degrees, the item still carries at this keyframe beyond
   * its initial angle — what remained of a join when a cut split its segment. The segment ending here
   * ends at it, the next one starts from it; local to this keyframe, never cascaded.
   */
  tangentJoin?: number
  scale?: { x: number; y: number }
  /** Rotation axis in local-box fractions; omitted means the box center. */
  rotationOrigin?: { fx: number; fy: number }
}

// ─── Text auto-size (module non-CSS, transposé en aval — spec text-auto-size §5) ──
//
// La coche « auto » ne peut pas vivre dans `style` (valeurs CSS finales uniquement) :
// elle vit dans ce module à part, comme `offset`. Le calcul lui-même (taille de police,
// line-height) est produit par `@codplay/text-auto-size`, jamais stocké ici — seule
// l'intention (`enabled`) est persistée dans l'écart.

export interface TextAutoSizePatch {
  enabled: boolean
}

// ─── Decor patch (écart) ────────────────────────────────────────────────────
//
// `style` est une carte OUVERTE de propriétés CSS : le domaine ne connaît
// aucune propriété nommée en dur (il y en a 900+, la palette n'en couvre
// qu'une fraction croissante). Chaque valeur est une chaîne CSS déjà finale —
// une saisie via curseur/champ sans unité est résolue par la palette AVANT
// d'être écrite ici, jamais stockée comme valeur intermédiaire à convertir.
// La couleur suit la même règle (chaîne CSS, ex. "oklch(...)" ou un
// "linear-gradient(...)") ; elle pourra devenir un module dédié plus tard,
// comme `offset`, si son édition a besoin d'un état structuré propre.
//
// Seuls les modules qui produisent du CSS via une interface intermédiaire
// (offset aujourd'hui ; d'autres demain — bordures par côté, clip-path…)
// sortent de `style` : leurs données ne sont pas elles-mêmes des valeurs CSS.

export interface DecorPatch {
  style?: Record<string, string>
  /** Même modèle que le runtime codplay (add/remove sur chaînes espacées, ou remplacement total). */
  classes?: ClassNameValue
  offset?: OffsetPatch
  zoneId?: string | null // identifiant stable ; null = surface de la capsule
  cell?: { row: number; col: number } | null // zone implicite : une case de la grille de la capsule
  text?: string // contenu textuel (saisie dans dedit)
  textAutoSize?: TextAutoSizePatch // items texte uniquement (spec text-auto-size §5)
  /** Cadrage d'une image ou d'une vidéo : propre au contenu de l'item, donc identique à tous ses KF. */
  mediaFit?: 'cover' | 'contain'
  custom?: string // mini-éditeur de code : CSS libre, responsabilité auteur
  /** Optional CodPlay V2 SVG path for the incoming segment; absent means straight and never cascades. */
  path?: string
  /** Repetition of the properties whose segment ends at this keyframe (L-6); never cascaded. */
  loop?: Record<string, { loop: number; alternate?: boolean }>
  /** Pre-designed animation played from this keyframe to the next pose keyframe; never cascaded. */
  animation?: { name: string; repetitions: number; cycleMs?: number }
  /**
   * Open extension surface for Decor modules not yet described by this editor version. The bridge
   * transports unknown properties by path instead of silently dropping them at the type boundary.
   */
  [property: string]: unknown
}

/** Décor entièrement résolu (repli complet de la chaîne d'héritage). Même forme que DecorPatch. */
export type ResolvedDecor = DecorPatch

// ─── Decor preset ───────────────────────────────────────────────────────────

export interface DecorPreset {
  name: string
  /** Jamais `offset` ni `zoneId` — cf contrat de palette. */
  patch: DecorPatch
}

// ─── Selection Frame value (px, interface de decor-editor) ───────────────

/** Where the palette edits: the keyframe it edits, or the playhead instant of a temporary decor. */
export interface ItemIdentity {
  /** 1-based rank of the edited keyframe among the item's keyframes, by time; null when the target is no keyframe. */
  keyframeNumber: number | null
  timeMs: number
}

/** What the pose tab can do for the item shown: edit the pose here (or why not), and whether the item moves. */
export interface ItemPoseState {
  editable: boolean
  /** Why the pose cannot be edited here; null when it can. */
  reason: string | null
  /** The item moves: its poses are at different places, or a segment follows a curve. */
  trajectory: boolean
  /** The item follows the tangent of its trajectory: its rotation is the trajectory's. */
  tangent: boolean
}

/** The file of a media item, as the panel tells it: its name and its size in pixels when known. */
export interface ItemMediaFile {
  name: string
  width: number | null
  height: number | null
}

export type SelectionFrameValue = SelectionFrameV2Value
export type Unsubscribe = () => void

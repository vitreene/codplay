/**
 * Le document d'ed2 — modèle NORMATIF, `specs/editor-document-model-spec.md`. Seul ce modèle
 * fait foi ; `sequence-editor/types.ts` le réexporte, ne le redéclare jamais.
 */

import type { AutoCapsuleType } from '@codplay/capsule-automation'
import type { Waveform } from '@codplay/takes'

export type { Waveform }

// ─── Transitions ────────────────────────────────────────────────────────────

export type TransitionKey =
  | '--'
  | 'cut'
  | 'fade'
  | 'swipe-left'
  | 'swipe-right'
  | 'swipe-top'
  | 'swipe-down'
  | 'zoom'

/**
 * An ACE easing string, given to CodPlay as it is: `inOut`, `out(3)`, `inQuad`, `cubicBezier(.4,0,.2,1)`…
 * Editor defines no easing of its own; the Builder rejects a name ACE does not resolve.
 */
export type Easing = string

export type Transition =
  | { kind: 'named'; name: TransitionKey; durationMs: number }
  | {
      kind: 'interpolated'
      durationMs: number
      easing: Easing
      /**
       * Raccourcissement d'une transition d'état de décor entre deux kf internes quelconques
       * `'before'` la fait se terminer AU kf
       * destination (même logique de recul qu'une `transitionIn` nommée) ; `'after'` (défaut) la
       * fait démarrer AU kf source, comportement historique inchangé.
       */
      direction?: 'before' | 'after'
    }

// ─── Item ───────────────────────────────────────────────────────────────────

/**
 * `bloc` = le type fondateur, sans contenu (tout item naît `bloc` puis se différencie —
 * document-model, le modèle du document). Les futurs types média
 * (story-média, lottie, rive…) s'ajoutent ici à la disponibilité de leur composant Codplay —
 * jamais fusionnés sous un `media` générique (le modèle du document).
 */
export type ItemType = 'bloc' | 'text' | 'image' | 'media' | 'video' | 'capsule' | 'story'

/** Root placement scheme represented by the implicit capsule's grid dimensions. */
export type RootPlacementMode = 'transform' | 'fine-grid'

/**
 * Types de capsule d'ed2 : ceux de Capsule Automation, plus la colonne. Une rangée et une colonne
 * sont des lignes de cases que Capsule Automation reçoit comme une `grille` d'une ligne ou d'une
 * colonne (`capsule-editor/capsule-kinds.ts`, seule correspondance). `sequence-editor/types.ts`
 * le réexporte, ne le redéclare jamais.
 */
export type CapsuleKind = AutoCapsuleType | 'colonne'

export interface CapsuleDef {
  kind: CapsuleKind
  /** How the capsule divides its interval; `childDurationMs` (sequential) replaces the equal shares. */
  distribution: { mode: 'sequential' | 'stagger'; staggerInMs?: number; staggerOutMs?: number; childDurationMs?: number }
  grid?: { rows: number; cols: number; gap?: { row: number; col: number } }
  defaultTransitionIn?: string
  defaultTransitionOut?: string
  behavior?: string
}

/** Timeline channel owning a keyframe's temporal meaning. */
export type KeyframeChannel = 'pose' | 'decor'

export interface Keyframe {
  id: string
  timeMs: number
  decorId: string
  /** Explicit channel for new documents; omitted legacy records are read as pose. */
  channel?: KeyframeChannel
  transitionIn?: Transition
  transitionOut?: Transition
  name?: string
  /**
   * The time reference this keyframe applies: a marker (its id) or the end of a story instance (`end:<blockId>`,
   * `story-model/time-references.ts`). The keyframe takes its instant.
   */
  referenceId?: string
  /**
   * Linked bound: this pose keyframe is the item's intro or outro, owns its decor and transition,
   * while its instant stays computed by the parent capsule; `timeMs` is that instant's projection,
   * rewritten after each command. Absent: an ordinary keyframe, which locks its bound.
   */
  autoBound?: 'intro' | 'outro'
}

/** Resolves the channel of a keyframe while keeping legacy documents readable. */
export function resolveKeyframeChannel(keyframe: Pick<Keyframe, 'channel'>): KeyframeChannel {
  return keyframe.channel ?? 'pose'
}

export interface Item {
  id: string
  type: ItemType
  /** Libellé d'affichage libre (timeline) — PAS le contenu, cf. `Content.text`. Absent : l'éditeur dérive un affichage par défaut. */
  label?: string
  parentId: string | null
  order: string
  visible: boolean
  contentId: string | null
  initialDecorId: string
  /** One orientation policy for the complete pose chain; omitted means manual. */
  rotationMode?: 'manual' | 'tangent'
  keyframes: Keyframe[]
  capsule?: CapsuleDef
  /** First-level items only (`parentId === null`): the story that owns them. Deeper items follow their ancestor. */
  storyId?: string
  /** Present exactly when `type === 'story'`: the container of a nested story. */
  storyBlock?: StoryBlockDef
}

/** A story of the scene, which exists apart from the blocks that contain it. `scene-layout` is implicit. */
export interface StoryDef {
  id: string
  label: string
  /** Placement and distribution settings of the story's root (the layout's are `EditorScene.rootCapsule`). */
  rootCapsule?: CapsuleDef
  /**
   * What a length in cqw means inside the story. `scene` (default): the scene's width, whatever the frame its block
   * gives it (a slide of a presentation). `frame`: the width of that frame, a sizing context of its own (an asset).
   * `temp`: the names are provisional.
   */
  sizing?: StorySizing
}

/** How a story sizes its content: by the scene (`scene`) or by the frame of its block (`frame`). */
export type StorySizing = 'scene' | 'frame'

/** The container of a nested story: always as large as its block, it passes it its visibility bounds. */
export interface StoryBlockDef {
  /** The attached story, or null while the block holds none. */
  storyId: string | null
}

// ─── Content ────────────────────────────────────────────────────────────────


export interface Cue {
  id: string
  timeMs: number
  text: string
}

/** How an image or a video fills the frame of its item: `cover` crops it, `contain` shows it whole. */
export type MediaFit = 'cover' | 'contain'

export interface Content {
  id: string
  type: ItemType
  source?: string
  /** Stable local media resource id; presentation URLs are resolved by the local server. */
  mediaId?: string
  /** Framing of an image or a video, the same during the whole item (it cannot be interpolated). Absent: `DEFAULT_MEDIA_FIT`. */
  mediaFit?: MediaFit
  text?: string
  textAutoSize?: { enabled: boolean }
  lang?: string
  cues?: Cue[]
}

// ─── Decor ──────────────────────────────────────────────────────────────────

/**
 * Décalage libre (transform + dimensions) — distinct de la future notion de `position` (placement
 * dans la grille d'une capsule, pas encore construite). Nommage précisé par l'auteur : ce que ce
 * type porte (translate/rotate/scale/x/y/width/height) est un OFFSET par rapport à l'état résolu
 * normalement (zone/placement automatique), jamais une position de grille — `position` reste
 * réservé à ce concept futur, pour ne pas les confondre une fois construit.
 */
/**
 * A pre-designed animation on a keyframe: its name in the catalogue (`app/config/item-animations.ts`),
 * its repetitions, and the duration of one cycle, stretched over the interval when absent.
 */
export type KeyframeAnimation = Readonly<{ name: string; repetitions: number; cycleMs?: number }>

/** The repetition of one property over its segment: `loop` passes after the first, back and forth or not. */
export type SegmentLoop = Readonly<{ loop: number; alternate?: boolean }>

export interface OffsetData {
  x?: number | null
  y?: number | null
  width?: number | null
  height?: number | null
  anchor?: { alignSelf?: string; justifySelf?: string }
  translate?: { x?: number | null; y?: number | null }
  rotate?: number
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
  ratio?: number | null
  /** Rotation axis in local-box fractions; omitted means the box center. */
  rotationOrigin?: { fx: number; fy: number }
}

/** Complete free placement of an item at one pose: a pose keyframe, or its initial state (`null`). */
export type FreePose = Readonly<{ keyframeId: string | null; offset: OffsetData }>

export type ClassNameValue = string | string[]

export interface Decor {
  id: string
  style?: Record<string, string>
  classes?: ClassNameValue
  offset?: OffsetData
  zoneId?: string | null
  /** Implicit zone: one cell (1-based) of the parent capsule's grid. Excludes `zoneId` (writing one
   * sets the other to null); with neither, the capsule places the item by rank (`capsule-placement.ts`). */
  cell?: { row: number; col: number } | null
  /** CSS libre, responsabilité auteur (`decor-editor/types.ts`'s `DecorPatch.custom`, panneau
   * « Custom ») — même traitement qu'`offset` : un champ structuré côté document, résolu en
   * propriétés de style au build (`build-scene.ts::resolveCustomAsStyle`), bien plus simple
   * (une chaîne à parser, pas plusieurs champs à convertir) mais de même nature. */
  custom?: string
  /**
   * Story block only. Where its story lies in the frame the decor gives it: the offset, in cqw, of the center of the
   * story canvas from the center of the frame (absent: centered). Moving the frame carries the story; resizing it
   * leaves the story where it is, so the frame crops (`story-model/story-frame.ts`). It is part of the decor, which the
   * document stores whole.
   */
  contentOffset?: Readonly<{ x: number; y: number }>
  /** Optional CodPlay V2 SVG path for the incoming segment; absent means straight and never cascades. */
  path?: string
  /**
   * Repetition of the properties whose segment ends at this keyframe (`plan/2026-12-02-boucle-de-tween-plan.md`,
   * L-6): by property (a style property, `rotate` or `scale`), the passes after the first and the
   * back-and-forth. Local to those segments, never cascaded.
   */
  loop?: Record<string, SegmentLoop>
  /**
   * Pre-designed animation played from this keyframe to the next pose keyframe
   * (`plan/2026-12-05-animations-preconcues-plan.md`); never cascaded.
   */
  animation?: KeyframeAnimation
  /**
   * Open extension surface for Decor capabilities that are specified later. The editor bridge
   * preserves these own properties structurally; a future builder tranche must define how each
   * capability is projected before it can become a CodPlay perso field.
   */
  [property: string]: unknown
}

// ─── Zone ───────────────────────────────────────────────────────────────────

export type Orientation = 'portrait' | 'landscape'

export interface ZoneRect {
  row: number
  col: number
  rowSpan: number
  colSpan: number
}

export interface ZoneContainer {
  grid: { rows: number; cols: number; gap?: { row: number; col: number } }
  children: ZoneRect[]
}

export interface Zone {
  id: string
  /** Parent capsule item id; null means the scene's implicit root capsule. */
  capsuleId: string | null
  /** Root zones only (`capsuleId === null`): the story whose root they belong to. */
  storyId?: string
  name: string
  surfaces: Record<Orientation, ZoneRect>
  container?: ZoneContainer
}

// ─── MarkerTrack ────────────────────────────────────────────────────────────

/** Repère temporel ponctuel, libre — posé par l'auteur sur la timeline, sans rattachement à un média (à la différence de `Cue`, qui vit dans `Content` d'une source). */
export interface Marker {
  id: string
  timeMs: number
  label: string
  color?: string
}

/** Table indépendante des items (même patron que `zones`) — regroupement visuel de marqueurs dans la timeline. */
export interface MarkerTrack {
  id: string
  label: string
  color?: string
  visible: boolean
  markers: Marker[]
}

// ─── Scene ──────────────────────────────────────────────────────────────────

/** Where the duration of the scene comes from: the master track when there is one, else the author. */
export type DurationSource = 'arbitrary' | 'audio-primary'

export interface SceneMeta {
  title: string
  /** The duration of the scene: the end of the master range when there is one, else `authorDurationMs`. */
  durationMs: number
  durationSource: DurationSource
  /** The duration the author set; it holds again when the master is cleared. Present while a master takes the duration. */
  authorDurationMs?: number
  timeUnit: 's' | 'ms'
  capsuleOrder: 'forward' | 'backward'
  sceneState?: Record<string, unknown>
  hooks?: { onStart?: string; onSequenceEnd?: string }
}

export interface EditorScene {
  id: string
  meta: SceneMeta
  items: Item[]
  contents: Record<string, Content>
  decors: Record<string, Decor>
  zones: Record<string, Zone>
  /** Marqueurs libres sur la timeline, indépendants de tout item/média (même patron que `zones`). */
  markerTracks: Record<string, MarkerTrack>
  /** Décor de la capsule racine IMPLICITE (jamais un item) — posé une fois, jamais keyframé. */
  rootDecorId?: string
  /** Settings for the implicit root capsule; absent in older authored documents. */
  rootCapsule?: CapsuleDef
  /**
   * The content stories, by id (`scene-layout` is implicit). `temp`: absent in a scene of the model
   * before stories; required once the Builder compiles story blocks (`story-model/story-validation.ts`).
   */
  stories?: Record<string, StoryDef>
  /** The master sound of the scene, carried by the layout; a sound is not an item. */
  masterTrack?: MasterTrack
  /** `temp`: the master video, an item of the layout, until the video master joins the master track. */
  masterItemId?: string
}

/** One sound laid on the master track, from its start in scene time. */
export interface MasterRange {
  id: string
  /** Stable local media resource id; the analysis of the sound (waveform, ...) is attached to this media. */
  mediaId: string
  /** Same-origin URL of the media, as `Content.source` is for an item. */
  source: string
  startMs: number
  durationMs: number
}

/** The master sounds of the scene, in the order they play. The first state holds at most one range. */
export interface MasterTrack {
  ranges: MasterRange[]
}

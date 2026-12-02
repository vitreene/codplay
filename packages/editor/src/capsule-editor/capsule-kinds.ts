import { CAPSULE_TYPE, DEFAULT_AUTO_CAPSULE_CONFIG, GRID_MODE, type AutoCapsuleType } from '@codplay/capsule-automation'
import type { CapsuleKind } from '../app/commands/types'

/**
 * Editor capsule kinds and the Capsule Automation types that lay them out and time them. A row
 * (`rangee`) and a column (`colonne`) are lines of cells counted by the author: Capsule Automation
 * lays them out as a one-line `grille`, which places its children by rank and cycles past the last
 * cell, and times them with the row's transitions (entry fade, no generated exit).
 */

/** Kind of the column capsule, an Editor kind that Capsule Automation does not define. */
export const COLUMN_CAPSULE_KIND = 'colonne'

/** Kinds offered to the author, in the order of the Capsule tab. */
export const EDITOR_CAPSULE_KINDS: readonly CapsuleKind[] = [
  CAPSULE_TYPE.carousel,
  CAPSULE_TYPE.rangee,
  COLUMN_CAPSULE_KIND,
  CAPSULE_TYPE.liste,
  CAPSULE_TYPE.grille,
  CAPSULE_TYPE.card,
]

/** Author-facing name of each capsule kind. */
export const CAPSULE_KIND_LABELS: Record<CapsuleKind, string> = {
  [CAPSULE_TYPE.carousel]: 'Carrousel',
  [CAPSULE_TYPE.rangee]: 'Rangée',
  [COLUMN_CAPSULE_KIND]: 'Colonne',
  [CAPSULE_TYPE.liste]: 'Liste',
  [CAPSULE_TYPE.grille]: 'Grille',
  [CAPSULE_TYPE.card]: 'Carte',
}

/** Reports a line capsule: a row or a column of cells. */
export function isLineCapsuleKind(kind: CapsuleKind): kind is typeof CAPSULE_TYPE.rangee | typeof COLUMN_CAPSULE_KIND {
  return kind === CAPSULE_TYPE.rangee || kind === COLUMN_CAPSULE_KIND
}

/** Capsule Automation type laying out one Editor capsule. */
export function layoutCapsuleType(kind: CapsuleKind): AutoCapsuleType {
  return isLineCapsuleKind(kind) ? CAPSULE_TYPE.grille : kind
}

/** Capsule Automation type whose distribution and default transitions time one Editor capsule. */
export function timingCapsuleType(kind: CapsuleKind): AutoCapsuleType {
  return isLineCapsuleKind(kind) ? CAPSULE_TYPE.rangee : kind
}

/** Reports whether the capsule's grid defines implicit zones: every kind but the list. */
export function capsuleKindDefinesImplicitZones(kind: CapsuleKind): boolean {
  return kind !== CAPSULE_TYPE.liste
}

/** Reports whether the capsule places its children by rank in several cells: a card shows each one full-surface. */
export function capsuleKindPlacesByRank(kind: CapsuleKind): boolean {
  return kind !== CAPSULE_TYPE.card && DEFAULT_AUTO_CAPSULE_CONFIG.types[layoutCapsuleType(kind)].gridMode === GRID_MODE.manual
}

import type { CapsuleDef } from '../app/commands/types'

/** Author-facing names of the ways a capsule divides its time. */
export const DISTRIBUTION_MODE_LABELS: Record<CapsuleDef['distribution']['mode'], string> = {
  sequential: 'L’un après l’autre',
  stagger: 'Décalé',
}

/** Author-facing names of the two child durations of a sequential capsule. */
export const CHILD_DURATION_LABELS = {
  automatic: 'Automatique (parts égales)',
  fixed: 'Fixe',
} as const

/** Author-facing names of the catalog transitions; a transition added to it keeps its own name. */
export const TRANSITION_LABELS: Readonly<Record<string, string>> = {
  cut: 'Aucune (coupe)',
  fade: 'Fondu',
  'swipe-left': 'Glissé vers la gauche',
  'swipe-right': 'Glissé vers la droite',
  'swipe-top': 'Glissé vers le haut',
  'swipe-down': 'Glissé vers le bas',
  zoom: 'Zoom',
}

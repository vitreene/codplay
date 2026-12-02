import { DEFAULT_AUTO_CAPSULE_EVENT_DEFINITIONS } from '@codplay/capsule-automation'
import type { TransitionKey } from '../commands/types'

/** Transitions an author can choose: all the named ones but the placeholder `--`. */
export type ChoosableTransitionKey = Exclude<TransitionKey, '--'>

/** Transitions an author can give to the entry or the exit of an item, with their label. */
export const ITEM_TRANSITION_CHOICES: ReadonlyArray<Readonly<{ name: ChoosableTransitionKey; label: string }>> = [
  { name: 'cut', label: 'Coupe' },
  { name: 'fade', label: 'Fondu' },
  { name: 'swipe-left', label: 'Glissé vers la gauche' },
  { name: 'swipe-right', label: 'Glissé vers la droite' },
  { name: 'swipe-top', label: 'Glissé vers le haut' },
  { name: 'swipe-down', label: 'Glissé vers le bas' },
  { name: 'zoom', label: 'Zoom' },
]

/** Label of the choice that removes the item's own transition: what its parent gives it applies. */
export const DEFAULT_TRANSITION_LABEL = 'Par défaut'

/** Duration the capsule library gives a transition; the author does not choose it yet. */
export function itemTransitionDurationMs(name: ChoosableTransitionKey): number {
  return DEFAULT_AUTO_CAPSULE_EVENT_DEFINITIONS[name]?.durationMs ?? 0
}

/** Size of the control that opens the choice, in scene pixels. */
export const TRANSITION_CONTROL_SIZE_PX = 22

/** Gap between a trajectory end and its control: the entry sits to its left, the exit to its right, on its line. */
export const TRANSITION_CONTROL_OFFSET_PX = 8

/** Labels and titles of the two controls. */
export const TRANSITION_CONTROL_LABELS = {
  intro: 'Transition d’entrée',
  outro: 'Transition de sortie',
} as const

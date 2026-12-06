/**
 * Pre-designed animations an author gives a keyframe (`plan/2026-12-05-animations-preconcues-plan.md`):
 * from that keyframe to the next pose keyframe, repeated. Each entry describes one cycle; add an entry
 * to enrich the catalogue.
 *
 * - `style`: what each property reaches during the cycle, from the item's own value. The transforms
 *   (`x`, `y` in cqw, `rotate` in degrees, `scale`) are added to the item's pose; the other properties
 *   replace its value while the animation runs.
 * - `alternate`: the cycle goes there and back, so the item returns to its value.
 * - `ease`: the easing of each half (or of the whole cycle without back and forth), in ACE terms.
 */
export type ItemAnimationDefinition = Readonly<{
  label: string
  style: Readonly<Record<string, Readonly<{ to: number }>>>
  alternate: boolean
  ease: string
}>

/** The catalogue of pre-designed animations, by name. */
export const ITEM_ANIMATIONS: Readonly<Record<string, ItemAnimationDefinition>> = {
  blink: { label: 'Clignotement', style: { opacity: { to: 0 } }, alternate: true, ease: 'inOut(2)' },
  pulse: { label: 'Pulsation', style: { scale: { to: 1.2 }, opacity: { to: 0.6 } }, alternate: true, ease: 'inOut(2)' },
  shake: { label: 'Secousse', style: { rotate: { to: 6 } }, alternate: true, ease: 'inOut(2)' },
  bounce: { label: 'Rebond', style: { y: { to: -3 } }, alternate: true, ease: 'out(2)' },
}

/** Label of the choice that removes the keyframe's animation. */
export const NO_ANIMATION_LABEL = 'Aucune'

/** Highest number of repetitions the palette offers. */
export const MAX_ANIMATION_REPETITIONS = 20

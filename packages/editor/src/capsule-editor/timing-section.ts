import type { CapsuleDef } from '../app/commands/types'
import { CAPSULE_TIME_FIELD_STEP_MS } from '../app/config/capsule-defaults'
import { createDropdownField, createSection, createSegmentedField, createSliderField, type FieldOption } from '../ui/fields'
import { CHILD_DURATION_HINTS, CHILD_DURATION_LABELS, DISTRIBUTION_MODE_HINTS, DISTRIBUTION_MODE_LABELS, TRANSITION_LABELS } from './capsule-timing-labels'
import { CAPSULE_TRANSITIONS, capsuleTimingRules, distributionOfMode, sequentialDistribution } from './capsule-timing-rules'

/** The longest time the sliders of the Lecture tab offer (ms). */
const MAX_DELAY_MS = 5_000

/** Renders how one capsule shows its children over time, with the settings its kind allows. */
export function createCapsuleTimingSection(
  capsule: CapsuleDef,
  onPatch: (patch: Partial<CapsuleDef>) => void,
): HTMLElement[] {
  const { distribution } = capsule
  const rules = capsuleTimingRules(capsule.kind)
  // A stored mode its kind no longer offers stays visible: the tab shows what is really applied.
  const modes = rules.modes.includes(distribution.mode) ? rules.modes : [...rules.modes, distribution.mode]

  const content = [
    createSegmentedField({
      label: 'Répartition',
      options: modes.map((mode) => ({ value: mode, label: DISTRIBUTION_MODE_LABELS[mode], title: DISTRIBUTION_MODE_HINTS[mode] })),
      selected: distribution.mode,
      onSelect: (mode) => onPatch({ distribution: distributionOfMode(mode as typeof distribution.mode) }),
    }),
    ...(distribution.mode === 'sequential' ? createDurationFields(distribution, onPatch) : [
      createDelayField('Décalage d’entrée', distribution.staggerInMs ?? 0, 0, (staggerInMs) => {
        onPatch({ distribution: { ...distribution, staggerInMs } })
      }),
      createDelayField('Décalage de sortie', distribution.staggerOutMs ?? 0, 0, (staggerOutMs) => {
        onPatch({ distribution: { ...distribution, staggerOutMs } })
      }),
    ]),
  ]
  const transitions = [
    createDropdownField({
      label: 'Entrée',
      ariaLabel: 'Transition d’entrée',
      options: transitionOptions(rules.defaultTransitionIn),
      selected: capsule.defaultTransitionIn ?? '',
      onSelect: (ref) => onPatch({ defaultTransitionIn: ref === '' ? undefined : ref }),
    }),
    ...(rules.defaultTransitionOut === null ? [] : [createDropdownField({
      label: 'Sortie',
      ariaLabel: 'Transition de sortie',
      options: transitionOptions(rules.defaultTransitionOut),
      selected: capsule.defaultTransitionOut ?? '',
      onSelect: (ref) => onPatch({ defaultTransitionOut: ref === '' ? undefined : ref }),
    })]),
  ]
  return [createSection('Affichage du contenu', content), createSection('Transitions', transitions)]
}

/** Renders the duration of the children shown one after the other: equal shares, or a fixed value. */
function createDurationFields(
  distribution: CapsuleDef['distribution'],
  onPatch: (patch: Partial<CapsuleDef>) => void,
): HTMLElement[] {
  const { childDurationMs } = distribution
  const options = Object.entries(CHILD_DURATION_LABELS).map(([value, label]) => ({
    value,
    label,
    title: CHILD_DURATION_HINTS[value as keyof typeof CHILD_DURATION_HINTS],
  }))
  return [
    createSegmentedField({
      label: 'Durée de chaque élément',
      options,
      selected: childDurationMs === undefined ? 'automatic' : 'fixed',
      onSelect: (value) => onPatch({ distribution: sequentialDistribution(value === 'fixed') }),
    }),
    ...(childDurationMs === undefined ? [] : [
      createDelayField('Durée', childDurationMs, CAPSULE_TIME_FIELD_STEP_MS, (value) => {
        onPatch({ distribution: { ...distribution, childDurationMs: value } })
      }, 'Durée de chaque élément (ms)'),
    ]),
  ]
}

/** Lists the kind default, then every catalog transition. */
function transitionOptions(defaultRef: string | null): FieldOption[] {
  const labelOf = (ref: string) => TRANSITION_LABELS[ref] ?? ref
  return [
    { value: '', label: defaultRef === null ? 'Par défaut' : `Par défaut (${labelOf(defaultRef)})` },
    ...CAPSULE_TRANSITIONS.map((ref) => ({ value: ref, label: labelOf(ref) })),
  ]
}

/** A time in milliseconds as a slider with its value in a pill; a stored value beyond the usual range stays reachable. */
function createDelayField(label: string, current: number, min: number, onCommit: (value: number) => void, ariaLabel = `${label} (ms)`): HTMLElement {
  return createSliderField({ label, ariaLabel, unit: 'ms', value: current, min, max: Math.max(MAX_DELAY_MS, current), step: CAPSULE_TIME_FIELD_STEP_MS, onCommit })
}

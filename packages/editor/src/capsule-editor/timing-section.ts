import type { CapsuleDef } from '../app/commands/types'
import { CAPSULE_TIME_FIELD_STEP_MS } from '../app/config/capsule-defaults'
import { CHILD_DURATION_LABELS, DISTRIBUTION_MODE_LABELS, TRANSITION_LABELS } from './capsule-timing-labels'
import { CAPSULE_TRANSITIONS, capsuleTimingRules, distributionOfMode, sequentialDistribution } from './capsule-timing-rules'

type Option = Readonly<{ value: string; label: string }>

/** Renders how one capsule shows its children over time, with the settings its kind allows. */
export function createCapsuleTimingSection(
  capsule: CapsuleDef,
  onPatch: (patch: Partial<CapsuleDef>) => void,
): HTMLElement[] {
  const { distribution } = capsule
  const rules = capsuleTimingRules(capsule.kind)
  // A stored mode its kind no longer offers stays visible: the tab shows what is really applied.
  const modes = rules.modes.includes(distribution.mode) ? rules.modes : [...rules.modes, distribution.mode]
  const title = document.createElement('p')
  title.className = 'capsule-editor__label'
  title.textContent = 'Affichage du contenu'

  return [
    title,
    createSelect('Répartition', modes.map((mode) => ({ value: mode, label: DISTRIBUTION_MODE_LABELS[mode] })), distribution.mode, (mode) => {
      onPatch({ distribution: distributionOfMode(mode as typeof distribution.mode) })
    }),
    ...(distribution.mode === 'sequential' ? createDurationFields(distribution, onPatch) : [
      createTimeField('Décalage d’entrée (ms)', distribution.staggerInMs ?? 0, 0, (staggerInMs) => {
        onPatch({ distribution: { ...distribution, staggerInMs } })
      }),
      createTimeField('Décalage de sortie (ms)', distribution.staggerOutMs ?? 0, 0, (staggerOutMs) => {
        onPatch({ distribution: { ...distribution, staggerOutMs } })
      }),
    ]),
    createSelect('Transition d’entrée', transitionOptions(rules.defaultTransitionIn), capsule.defaultTransitionIn ?? '', (ref) => {
      onPatch({ defaultTransitionIn: ref === '' ? undefined : ref })
    }),
    ...(rules.defaultTransitionOut === null ? [] : [
      createSelect('Transition de sortie', transitionOptions(rules.defaultTransitionOut), capsule.defaultTransitionOut ?? '', (ref) => {
        onPatch({ defaultTransitionOut: ref === '' ? undefined : ref })
      }),
    ]),
  ]
}

/** Renders the duration of the children shown one after the other: equal shares, or a fixed value. */
function createDurationFields(
  distribution: CapsuleDef['distribution'],
  onPatch: (patch: Partial<CapsuleDef>) => void,
): HTMLElement[] {
  const { childDurationMs } = distribution
  const options = Object.entries(CHILD_DURATION_LABELS).map(([value, label]) => ({ value, label }))
  return [
    createSelect('Durée des éléments', options, childDurationMs === undefined ? 'automatic' : 'fixed', (value) => {
      onPatch({ distribution: sequentialDistribution(value === 'fixed') })
    }),
    ...(childDurationMs === undefined ? [] : [
      createTimeField('Durée de chaque élément (ms)', childDurationMs, 1, (value) => {
        onPatch({ distribution: { ...distribution, childDurationMs: value } })
      }),
    ]),
  ]
}

/** Lists the kind default, then every catalog transition. */
function transitionOptions(defaultRef: string | null): Option[] {
  const labelOf = (ref: string) => TRANSITION_LABELS[ref] ?? ref
  return [
    { value: '', label: defaultRef === null ? 'Par défaut' : `Par défaut (${labelOf(defaultRef)})` },
    ...CAPSULE_TRANSITIONS.map((ref) => ({ value: ref, label: labelOf(ref) })),
  ]
}

/** Creates one labelled choice. */
function createSelect(label: string, options: readonly Option[], selected: string, onChange: (value: string) => void): HTMLElement {
  const row = createRow(label)
  const select = document.createElement('select')
  select.setAttribute('aria-label', label)
  select.append(...options.map(({ value, label: text }) => new Option(text, value, value === selected, value === selected)))
  select.addEventListener('change', () => onChange(select.value))
  row.appendChild(select)
  return row
}

/** Creates one field in milliseconds; an invalid or too small value restores the current one. */
function createTimeField(label: string, current: number, min: number, onChange: (value: number) => void): HTMLElement {
  const row = createRow(label)
  const input = document.createElement('input')
  input.className = 'capsule-editor__number-field'
  input.type = 'number'
  // The arrows count their steps from this minimum: from 0, 2000 moves to 2100.
  input.min = '0'
  input.step = String(CAPSULE_TIME_FIELD_STEP_MS)
  input.value = String(current)
  input.setAttribute('aria-label', label)
  input.addEventListener('change', () => {
    const value = input.value === '' ? Number.NaN : Number(input.value)
    if (Number.isFinite(value) && value >= min) onChange(value)
    else input.value = String(current)
  })
  row.appendChild(input)
  return row
}

/** Creates the row shared by every setting of the Capsule tab. */
function createRow(label: string): HTMLLabelElement {
  const row = document.createElement('label')
  row.className = 'capsule-editor__field'
  row.textContent = label
  return row
}

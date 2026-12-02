import './ui.css'
import { iconSvg } from './icons'

/*
 * Labelled fields of the panels, in the format of the canvases: a label over its control, the
 * control a slider with its value in a pill, a choice in one box, or a dropdown. The caller owns
 * what a field writes; each reports the author's choice once, when it is made.
 */

export type FieldOption = Readonly<{ value: string; label: string; title?: string }>

/** A field: its label (muted, 12 px) over its control. */
export function createField(label: string, control: HTMLElement): HTMLElement {
  const field = document.createElement('div')
  field.classList.add('ui-field')
  const caption = document.createElement('span')
  caption.classList.add('ui-field__label')
  caption.textContent = label
  field.append(caption, control)
  return field
}

/** A section of a panel: its title in small capitals, then its fields. */
export function createSection(title: string, children: readonly HTMLElement[]): HTMLElement {
  const section = document.createElement('section')
  section.classList.add('ui-section')
  const heading = document.createElement('h3')
  heading.classList.add('ui-section-title')
  heading.textContent = title
  section.append(heading, ...children)
  return section
}

/** The body of a panel: its sections, spaced. */
export function createPanelBody(sections: readonly HTMLElement[]): HTMLElement {
  const body = document.createElement('div')
  body.classList.add('ui-panel-body')
  body.append(...sections)
  return body
}

/** A slider with its label and its value in a pill; the value is committed when the author lets go. */
export function createSliderField(spec: Readonly<{
  label: string
  /** The accessible name when it says more than the visible label. */
  ariaLabel?: string
  /** A unit written after the value in the pill (`ms`). */
  unit?: string
  value: number
  min: number
  max: number
  step: number
  onCommit: (value: number) => void
}>): HTMLElement {
  const { label, ariaLabel, unit, value, min, max, step, onCommit } = spec
  const row = document.createElement('div')
  row.classList.add('ui-slider')
  const caption = document.createElement('span')
  caption.classList.add('ui-slider__label')
  caption.textContent = label
  const pill = document.createElement('output')
  pill.classList.add('ui-pill')
  const range = document.createElement('input')
  range.type = 'range'
  range.classList.add('ui-range')
  range.min = String(min)
  range.max = String(max)
  range.step = String(step)
  range.value = String(value)
  range.setAttribute('aria-label', ariaLabel ?? label)
  const show = (): void => {
    pill.textContent = unit === undefined ? String(Number(range.value)) : `${Number(range.value)} ${unit}`
    range.style.setProperty('--fill', String((Number(range.value) - min) / (max - min)))
  }
  show()
  range.addEventListener('input', show)
  range.addEventListener('change', () => onCommit(Number(range.value)))
  row.append(caption, pill, range)
  return row
}

/** A choice among a few options as underlined words, each with its hint. */
export function createSegmentedField(spec: Readonly<{
  label: string
  options: readonly FieldOption[]
  selected: string
  onSelect: (value: string) => void
}>): HTMLElement {
  const { label, options, selected, onSelect } = spec
  const group = document.createElement('div')
  group.classList.add('ui-choice')
  group.setAttribute('role', 'group')
  group.setAttribute('aria-label', label)
  for (const option of options) {
    const button = document.createElement('button')
    button.type = 'button'
    button.classList.add('ui-choice__option')
    button.dataset.value = option.value
    button.textContent = option.label
    if (option.title !== undefined) button.title = option.title
    button.setAttribute('aria-pressed', String(option.value === selected))
    button.addEventListener('click', () => onSelect(option.value))
    group.appendChild(button)
  }
  return createField(label, group)
}

/** A dropdown that shows its value, then a chevron. */
export function createDropdownField(spec: Readonly<{
  label: string
  /** The accessible name when it says more than the visible label. */
  ariaLabel?: string
  options: readonly FieldOption[]
  selected: string
  onSelect: (value: string) => void
}>): HTMLElement {
  const { label, ariaLabel, options, selected, onSelect } = spec
  const frame = document.createElement('div')
  frame.classList.add('ui-select')
  const select = document.createElement('select')
  select.setAttribute('aria-label', ariaLabel ?? label)
  select.append(...options.map(({ value, label: text }) => new Option(text, value, value === selected, value === selected)))
  select.addEventListener('change', () => onSelect(select.value))
  const chevron = document.createElement('span')
  chevron.classList.add('ui-select__chevron')
  chevron.innerHTML = iconSvg('chevron-down')
  frame.append(select, chevron)
  return createField(label, frame)
}

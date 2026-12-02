import './font-picker.css'
import { iconSvg } from '../../ui/icons'
import { matchesSearch } from '../../ui/text-search'

export type FontPickerOptions = Readonly<{
  families: readonly string[]
  /** The family the property has now; undefined when it has none, or when the selection does not share one. */
  current: string | undefined
  /** The text drawn in the preview: the content of the item. */
  sample: string
  onChoose: (family: string) => void
  onClose: () => void
}>

/**
 * The font picker, a layer over the palette: its title and a close button, a search, one row per
 * family (« Aa » and the name, each in its own font; a tick on the current one) and a preview of
 * the sample in the font under the pointer or the focus, the current one otherwise.
 */
export function createFontPicker(options: FontPickerOptions): HTMLElement {
  const { families, current, sample, onChoose, onClose } = options
  const picker = document.createElement('div')
  picker.classList.add('font-picker')
  picker.setAttribute('role', 'dialog')
  picker.setAttribute('aria-label', 'Police')

  const header = document.createElement('div')
  header.classList.add('font-picker__header')
  const title = document.createElement('div')
  title.classList.add('font-picker__title')
  title.textContent = 'Police'
  const close = document.createElement('button')
  close.type = 'button'
  close.classList.add('font-picker__close')
  close.setAttribute('aria-label', 'Fermer')
  close.innerHTML = iconSvg('x')
  close.addEventListener('click', onClose)
  header.append(title, close)

  const search = document.createElement('div')
  search.classList.add('font-picker__search')
  const label = document.createElement('label')
  label.classList.add('ui-visually-hidden')
  label.htmlFor = 'font-picker-search'
  label.textContent = 'Rechercher une police'
  const lens = document.createElement('span')
  lens.classList.add('font-picker__lens')
  lens.innerHTML = iconSvg('search')
  const field = document.createElement('input')
  field.id = 'font-picker-search'
  field.type = 'text'
  field.placeholder = 'Rechercher une police'
  field.classList.add('font-picker__field')
  search.append(label, lens, field)

  const list = document.createElement('div')
  list.classList.add('font-picker__list')

  const preview = document.createElement('div')
  preview.classList.add('font-picker__preview')
  const previewTitle = document.createElement('div')
  previewTitle.classList.add('ui-section-title')
  previewTitle.textContent = 'Aperçu'
  const previewText = document.createElement('div')
  previewText.classList.add('font-picker__sample')
  previewText.textContent = sample
  preview.append(previewTitle, previewText)
  preview.hidden = sample === ''

  const showPreview = (family: string | undefined): void => {
    previewText.style.fontFamily = family === undefined ? '' : `'${family}'`
  }
  showPreview(current)

  const rows = families.map((family) => {
    const row = document.createElement('button')
    row.type = 'button'
    row.classList.add('font-picker__row')
    row.setAttribute('aria-pressed', String(family === current))
    row.title = family
    const specimen = document.createElement('span')
    specimen.classList.add('font-picker__specimen')
    specimen.style.fontFamily = `'${family}'`
    specimen.textContent = 'Aa'
    const name = document.createElement('span')
    name.classList.add('font-picker__name')
    name.style.fontFamily = `'${family}'`
    name.textContent = family
    row.append(specimen, name)
    if (family === current) {
      const tick = document.createElement('span')
      tick.classList.add('font-picker__tick')
      tick.innerHTML = iconSvg('check')
      row.appendChild(tick)
    }
    row.addEventListener('click', () => onChoose(family))
    row.addEventListener('pointerenter', () => showPreview(family))
    row.addEventListener('focus', () => showPreview(family))
    row.addEventListener('pointerleave', () => showPreview(current))
    return { row, family }
  })
  list.append(...rows.map(({ row }) => row))

  field.addEventListener('input', () => {
    for (const { row, family } of rows) row.hidden = !matchesSearch(family, field.value)
  })
  picker.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') onClose()
  })

  picker.append(header, search, list, preview)
  return picker
}

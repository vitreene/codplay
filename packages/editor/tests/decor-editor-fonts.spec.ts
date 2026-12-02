// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { FONT_FAMILIES, fontFaceCss, installFonts } from '../src/decor-editor/fonts/font-catalogue'
import { createFontPicker } from '../src/decor-editor/fonts/font-picker'

describe('font catalogue', () => {
  afterEach(() => document.getElementById('editor-fonts')?.remove())

  it('proposes a list of families, among them Inter and Montserrat', () => {
    expect(FONT_FAMILIES.length).toBeGreaterThan(8)
    expect(FONT_FAMILIES).toEqual(expect.arrayContaining(['Inter', 'Montserrat']))
  })

  const facesOf = (family: string) => fontFaceCss().split('\n')
    .filter((rule) => rule.includes(`font-family: '${family}'`))
    .map((rule) => /font-style: (\w+); font-weight: (\d+)/.exec(rule)?.slice(1).join(' '))
    .sort()

  it('declares at least the regular face of every family', () => {
    for (const family of FONT_FAMILIES) expect(facesOf(family)).toContain('normal 400')
  })

  it('declares the four faces of a family that has them: normal and italic, regular and bold', () => {
    expect(facesOf('Inter')).toEqual(['italic 400', 'italic 700', 'normal 400', 'normal 700'])
  })

  it('points every face to a file', () => {
    expect(fontFaceCss().split('\n').every((rule) => /src: url\('[^']+\.ttf[^']*'\) format\('truetype'\)/.test(rule))).toBe(true)
  })

  it('installs its rules in the page once', () => {
    installFonts()
    installFonts()
    expect(document.querySelectorAll('#editor-fonts')).toHaveLength(1)
    expect(document.getElementById('editor-fonts')?.textContent).toContain('@font-face')
  })
})

describe('font picker', () => {
  const FAMILIES = ['Inter', 'Merriweather', 'Open Sans']

  function open(overrides: Partial<Parameters<typeof createFontPicker>[0]> = {}) {
    const chosen: string[] = []
    let closed = 0
    const picker = createFontPicker({ families: FAMILIES, current: 'Merriweather', sample: 'Rapport de chantier', onChoose: (family) => chosen.push(family), onClose: () => { closed += 1 }, ...overrides })
    document.body.appendChild(picker)
    return { picker, chosen, closed: () => closed }
  }
  const rows = (picker: HTMLElement) => [...picker.querySelectorAll<HTMLButtonElement>('.font-picker__row')]

  afterEach(() => { document.body.innerHTML = '' })

  it('draws a row for each family, « Aa » and the name each in its own font', () => {
    const { picker } = open()
    expect(rows(picker).map((row) => row.querySelector('.font-picker__name')?.textContent)).toEqual(FAMILIES)
    const [inter] = rows(picker)
    expect(inter!.querySelector<HTMLElement>('.font-picker__specimen')?.textContent).toBe('Aa')
    expect(inter!.querySelector<HTMLElement>('.font-picker__specimen')?.style.fontFamily).toContain('Inter')
    expect(inter!.querySelector<HTMLElement>('.font-picker__name')?.style.fontFamily).toContain('Inter')
  })

  it('ticks the current family only', () => {
    const { picker } = open()
    expect(rows(picker).map((row) => [row.getAttribute('aria-pressed'), row.querySelector('.font-picker__tick') !== null])).toEqual([['false', false], ['true', true], ['false', false]])
  })

  it('tells which family was chosen', () => {
    const { picker, chosen } = open()
    rows(picker)[2]!.click()
    expect(chosen).toEqual(['Open Sans'])
  })

  it('narrows the rows to the families matching the search, ignoring case', () => {
    const { picker } = open()
    const field = picker.querySelector<HTMLInputElement>('.font-picker__field')!
    field.value = 'OPEN'
    field.dispatchEvent(new Event('input'))
    expect(rows(picker).map((row) => row.hidden)).toEqual([true, true, false])
    field.value = ''
    field.dispatchEvent(new Event('input'))
    expect(rows(picker).every((row) => !row.hidden)).toBe(true)
  })

  it('closes with its button and with Escape', () => {
    const { picker, closed } = open()
    picker.querySelector<HTMLButtonElement>('.font-picker__close')!.click()
    picker.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(closed()).toBe(2)
  })

  it('previews the sample in the family under the pointer, then in the current one', () => {
    const { picker } = open()
    const sample = picker.querySelector<HTMLElement>('.font-picker__sample')!
    expect(sample.textContent).toBe('Rapport de chantier')
    expect(sample.style.fontFamily).toContain('Merriweather')
    rows(picker)[0]!.dispatchEvent(new Event('pointerenter'))
    expect(sample.style.fontFamily).toContain('Inter')
    rows(picker)[0]!.dispatchEvent(new Event('pointerleave'))
    expect(sample.style.fontFamily).toContain('Merriweather')
  })

  it('shows no preview when there is no sample text', () => {
    const { picker } = open({ sample: '' })
    expect(picker.querySelector<HTMLElement>('.font-picker__preview')!.hidden).toBe(true)
  })
})

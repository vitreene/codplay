// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { createDecorEditorPalette } from '../src/decor-editor/render'
import { DecorEditorController } from '../src/decor-editor/controller'
import type { DecorEditorCatalogs, AttachItemInput } from '../src/decor-editor/controller'
import type { PaletteConfig } from '../src/decor-editor/palette-panel'
import type { ResolvedDecor } from '../src/decor-editor/types'

function paletteConfig(): PaletteConfig {
  return {
    panels: [{ id: 'shape', label: 'Forme', fields: [{ path: 'style.background-color', kind: 'color', label: 'Fond' }] }],
    panelsByItemType: { bloc: ['shape'], text: ['shape'], image: ['shape'], media: ['shape'], video: ['shape'], capsule: ['shape'] },
  }
}

function catalogs(): DecorEditorCatalogs {
  return { presets: [], palette: paletteConfig() }
}

const DEFAULTS: ResolvedDecor = {}

function attachInput(overrides: Partial<AttachItemInput> = {}): AttachItemInput {
  return { itemId: 'item-1', itemType: 'text', defaults: DEFAULTS, chain: [], patch: {}, ...overrides }
}

describe('createDecorEditorPalette — champ couleur, rafraîchissement après perte de focus', () => {
  it('signale la fin d’interaction au retrait d’une valeur héritée', () => {
    const ctrl = new DecorEditorController(catalogs())
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([attachInput({ patch: { style: { 'background-color': 'oklch(0.6 0.24 25)' } } })])
    palette.render()
    let interactionEnds = 0
    const unsubscribe = ctrl.onInteractionEnd(() => { interactionEnds += 1 })

    palette.element.querySelector<HTMLButtonElement>('.dedit-strip-btn')!.click()

    expect(interactionEnds).toBe(1)
    expect(ctrl.hasOwnPatch('style.background-color')).toBe(false)
    unsubscribe()
    palette.destroy()
    ctrl.destroy()
  })

  it('un patch externe reçu pendant que le champ est focus est appliqué au blur', () => {
    const ctrl = new DecorEditorController(catalogs())
    const palette = createDecorEditorPalette(ctrl)
    document.body.appendChild(palette.element)
    ctrl.attachItems([attachInput({ patch: { style: { 'background-color': 'oklch(0.6 0.24 25)' } } })])
    palette.render()

    const input = palette.element.querySelector('input[type="color"]') as HTMLInputElement
    expect(input.value.toLowerCase()).toBe('#ee0b2a')

    // Le champ garde le focus (geste utilisateur en cours) pendant qu'un patch externe arrive —
    // ex. le raccourci « aller à kf1 » réattache le même item avec un décor différent.
    input.focus()
    ctrl.attachItems([attachInput({ patch: { style: { 'background-color': 'oklch(0.45 0.12 235)' } } })])
    palette.render()
    // La mise à jour est différée tant que le focus est là (ne pas couper un geste en cours).
    expect(input.value.toLowerCase()).toBe('#ee0b2a')

    input.blur()
    expect(input.value.toLowerCase()).toBe('#005d8d')

    ctrl.destroy()
    palette.element.remove()
  })

  it('sans perte de focus intermédiaire, le champ se met à jour normalement à chaque render', () => {
    const ctrl = new DecorEditorController(catalogs())
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([attachInput({ patch: { style: { 'background-color': 'oklch(0.6 0.24 25)' } } })])
    palette.render()

    const input = palette.element.querySelector('input[type="color"]') as HTMLInputElement
    expect(input.value.toLowerCase()).toBe('#ee0b2a')

    ctrl.attachItems([attachInput({ patch: { style: { 'background-color': 'oklch(0.45 0.12 235)' } } })])
    palette.render()
    expect(input.value.toLowerCase()).toBe('#005d8d')

    ctrl.destroy()
  })

  it('indicates a transparent background instead of presenting the color-picker fallback as the item color', () => {
    const ctrl = new DecorEditorController(catalogs())
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([attachInput()])
    palette.render()

    let input = palette.element.querySelector<HTMLInputElement>('input[type="color"]')!
    expect(input.dataset.colorState).toBe('unset')
    expect(input.title).toBe('Aucun fond (transparent)')

    ctrl.attachItems([attachInput({ patch: { style: { 'background-color': '#808080' } } })])
    palette.render()
    expect(input.dataset.colorState).toBe('set')
    expect(input.title).toBe('Fond')
    expect(input.value.toLowerCase()).toBe('#808080')

    ctrl.attachItems([
      attachInput({ patch: { style: { 'background-color': '#ff0000' } } }),
      attachInput({ itemId: 'item-2', patch: { style: { 'background-color': '#0000ff' } } }),
    ])
    expect(ctrl.resolveField('style.background-color').kind).toBe('mixed')
    palette.render()
    input = palette.element.querySelector<HTMLInputElement>('input[type="color"]')!
    expect(input.dataset.colorState).toBe('mixed')
    expect(input.title).toBe('Couleurs différentes — Fond')

    palette.destroy()
    ctrl.destroy()
  })
})

/** A palette of its own, to read how the panels are drawn: tabs, sections and sliders. */
function drawnPalette(): PaletteConfig {
  return {
    panels: [
      {
        id: 'text',
        label: 'Texte',
        icon: 'type',
        fields: [
          { path: 'style.font-weight', kind: 'boolean', label: 'B', icon: 'bold', trueValue: 'bold', falseValue: 'normal', section: 'Style' },
          { path: 'style.color', kind: 'color', label: 'Texte', section: 'Couleur' },
          { path: 'style.font-size', kind: 'slider', label: 'Taille', min: 1, max: 20, step: 0.5, section: 'Police' },
          { path: 'style.border-radius', kind: 'slider', label: 'Rayon', min: 0, max: 40, step: 0.5, fallback: 0, section: 'Police' },
        ],
      },
      { id: 'custom', label: 'CSS', kind: 'custom-code' },
    ],
    panelsByItemType: { bloc: ['text', 'custom'], text: ['text', 'custom'], image: ['text'], media: ['text'], video: ['text'], capsule: ['text'] },
  }
}

describe('createDecorEditorPalette — onglets, sections et curseurs', () => {
  function draw(patch: AttachItemInput['patch'] = {}) {
    const ctrl = new DecorEditorController({ presets: [], palette: drawnPalette() })
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([attachInput({ patch })])
    palette.render()
    return { ctrl, palette }
  }

  it('draws a tab as a picto over its label, and a tab without picto as its label alone', () => {
    const { ctrl, palette } = draw()
    const [text, css] = [...palette.element.querySelectorAll<HTMLButtonElement>('.ui-tab')]
    expect(text!.querySelector('.ui-tab__icon svg')).not.toBeNull()
    expect(text!.querySelector('.ui-tab__label')?.textContent).toBe('Texte')
    expect(css!.querySelector('.ui-tab__icon')).toBeNull()
    expect(css!.querySelector('.ui-tab__label')?.textContent).toBe('CSS')
    palette.destroy()
    ctrl.destroy()
  })

  it('writes a section title once, where the sections of the fields change', () => {
    const { ctrl, palette } = draw()
    const titles = [...palette.element.querySelectorAll('.dedit-section')].map((heading) => heading.textContent)
    expect(titles).toEqual(['Style', 'Couleur', 'Police'])
    palette.destroy()
    ctrl.destroy()
  })

  it('reads the value of a slider in a read-only pill, with the default of an unset property', () => {
    const { ctrl, palette } = draw({ style: { 'font-size': '4cqw' } })
    const pill = (path: string) => palette.element.querySelector<HTMLOutputElement>(`[data-decor-property-path="${path}"] output`)!
    expect(pill('style.font-size').textContent).toBe('4')
    expect(pill('style.border-radius').textContent).toBe('0')
    expect(pill('style.border-radius').classList.contains('dedit-pill')).toBe(true)
    palette.destroy()
    ctrl.destroy()
  })

  it('reads a slider that the selection does not share as a dash', () => {
    const ctrl = new DecorEditorController({ presets: [], palette: drawnPalette() })
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([
      attachInput({ itemId: 'a', patch: { style: { 'font-size': '4cqw' } } }),
      attachInput({ itemId: 'b', patch: { style: { 'font-size': '6cqw' } } }),
    ])
    palette.render()
    expect(palette.element.querySelector<HTMLOutputElement>('[data-decor-property-path="style.font-size"] output')!.textContent).toBe('—')
    palette.destroy()
    ctrl.destroy()
  })
})

describe('createDecorEditorPalette — position, pastille et curseur', () => {
  function draw(overrides: Partial<AttachItemInput> = {}) {
    const ctrl = new DecorEditorController({ presets: [], palette: drawnPalette() })
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([attachInput(overrides)])
    palette.render()
    return { ctrl, palette }
  }
  const text = (palette: ReturnType<typeof draw>['palette'], selector: string) => palette.element.querySelector(selector)?.textContent

  it('shows where the item is edited, with the count of modified properties', () => {
    const { ctrl, palette } = draw({
      identity: { keyframeNumber: 2, timeMs: 4700 },
      modifiedProperties: ['style.color', 'style.font-size'],
    })
    expect(text(palette, '.dedit-position__where')).toBe('Keyframe 2 · 4,70 s')
    expect(text(palette, '.dedit-position__modified')).toBe('2 modifiés')
    palette.destroy()
    ctrl.destroy()
  })

  it('shows no position for a selection of several items', () => {
    const ctrl = new DecorEditorController({ presets: [], palette: drawnPalette() })
    const palette = createDecorEditorPalette(ctrl)
    const identity = { keyframeNumber: null, timeMs: 0 }
    ctrl.attachItems([attachInput({ identity }), attachInput({ itemId: 'item-2', identity })])
    palette.render()
    expect(palette.element.querySelector<HTMLElement>('.dedit-position')!.hidden).toBe(true)
    palette.destroy()
    ctrl.destroy()
  })

  it('shows no position when nothing tells where the item is edited', () => {
    const { ctrl, palette } = draw()
    expect(palette.element.querySelector<HTMLElement>('.dedit-position')!.hidden).toBe(true)
    palette.destroy()
    ctrl.destroy()
  })

  it('draws a colour as a swatch button: the native input, the hex and the opacity', () => {
    const { ctrl, palette } = draw({ patch: { style: { color: 'oklch(0.6 0.2 250 / 0.5)' } } })
    const swatch = palette.element.querySelector('.dedit-swatch')!
    expect(swatch.querySelector('input[type="color"]')).not.toBeNull()
    expect(swatch.querySelector('.dedit-swatch__hex')?.textContent).toMatch(/^[0-9A-F]{6}$/)
    expect(swatch.querySelector('.dedit-swatch__alpha')?.textContent).toBe('50 %')
    palette.destroy()
    ctrl.destroy()
  })

  it('fills the track of a slider up to its value, as a share of its range', () => {
    const { ctrl, palette } = draw({ patch: { style: { 'font-size': '10cqw' } } })
    const slider = palette.element.querySelector<HTMLInputElement>('[data-decor-property-path="style.font-size"] input[type="range"]')!
    expect(Number(slider.style.getPropertyValue('--fill'))).toBeCloseTo((10 - 1) / (20 - 1), 5)
    palette.destroy()
    ctrl.destroy()
  })

  it('shows no title for a section whose fields are all hidden', () => {
    const ctrl = new DecorEditorController({
      presets: [],
      palette: {
        panels: [{ id: 'shape', label: 'Forme', fields: [{ kind: 'zone-placement', label: 'Placement par zone', section: 'Placement' }] }],
        panelsByItemType: { bloc: ['shape'], text: ['shape'], image: ['shape'], media: ['shape'], video: ['shape'], capsule: ['shape'] },
      },
    })
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([attachInput()])
    palette.render()
    expect(palette.element.querySelector<HTMLElement>('.dedit-group')!.hidden).toBe(true)
    palette.destroy()
    ctrl.destroy()
  })
})

describe('createDecorEditorPalette — la fonte et son sélecteur', () => {
  function draw(patch: AttachItemInput['patch'] = {}) {
    const ctrl = new DecorEditorController({
      presets: [],
      palette: {
        panels: [{ id: 'text', label: 'Texte', fields: [{ path: 'style.font-family', kind: 'font', label: 'Fonte', section: 'Police' }] }],
        panelsByItemType: { bloc: ['text'], text: ['text'], image: ['text'], media: ['text'], video: ['text'], capsule: ['text'] },
      },
    })
    const palette = createDecorEditorPalette(ctrl)
    document.body.appendChild(palette.element)
    ctrl.attachItems([attachInput({ patch })])
    palette.render()
    return { ctrl, palette }
  }
  const button = (palette: ReturnType<typeof draw>['palette']) => palette.element.querySelector<HTMLButtonElement>('.dedit-font-button')!

  it('shows the font in its own font, or a dash when none is set', () => {
    const { ctrl, palette } = draw({ style: { 'font-family': 'Merriweather' } })
    expect(button(palette).textContent).toBe('Merriweather')
    expect(button(palette).querySelector<HTMLElement>('.dedit-font-button__name')?.style.fontFamily).toContain('Merriweather')
    palette.destroy()
    ctrl.destroy()
    const unset = draw()
    expect(button(unset.palette).textContent).toBe('—')
    unset.palette.destroy()
    unset.ctrl.destroy()
  })

  it('opens the picker over the palette, writes the chosen family and closes', () => {
    const { ctrl, palette } = draw({ style: { 'font-family': 'Merriweather' } })
    button(palette).click()
    const picker = palette.element.querySelector<HTMLElement>('.font-picker')!
    expect(picker).not.toBeNull()
    const inter = [...picker.querySelectorAll<HTMLButtonElement>('.font-picker__row')].find((row) => row.title === 'Inter')!
    inter.click()
    expect(ctrl.resolveField('style.font-family')).toEqual({ kind: 'uniform', value: 'Inter' })
    expect(palette.element.querySelector('.font-picker')).toBeNull()
    palette.destroy()
    ctrl.destroy()
    palette.element.remove()
  })
})

describe('createDecorEditorPalette — une valeur calculée', () => {
  function draw(overrides: Partial<AttachItemInput>) {
    const ctrl = new DecorEditorController({
      presets: [],
      palette: {
        panels: [{
          id: 'text',
          label: 'Texte',
          fields: [
            { path: 'style.font-size', kind: 'slider', label: 'Taille', min: 1, max: 20, step: 0.5, section: 'Police', automaticWhen: 'textAutoSize.enabled' },
            { path: 'textAutoSize.enabled', kind: 'boolean', label: 'Taille automatique', section: 'Police' },
          ],
        }],
        panelsByItemType: { bloc: ['text'], text: ['text'], image: ['text'], media: ['text'], video: ['text'], capsule: ['text'] },
      },
    })
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([attachInput(overrides)])
    palette.render()
    const slider = palette.element.querySelector<HTMLInputElement>('[data-decor-property-path="style.font-size"] input[type="range"]')!
    const readout = palette.element.querySelector<HTMLOutputElement>('[data-decor-property-path="style.font-size"] output')!
    return { ctrl, palette, slider, readout }
  }

  it('leaves the slider to the author while the automatic size is off', () => {
    const { ctrl, palette, slider, readout } = draw({ patch: { style: { 'font-size': '4cqw' } } })
    expect(slider.disabled).toBe(false)
    expect(readout.textContent).toBe('4')
    palette.destroy()
    ctrl.destroy()
  })

  it('rests the slider and reads the computed value while the automatic size is on', () => {
    const { ctrl, palette, slider, readout } = draw({
      patch: { style: { 'font-size': '4cqw' }, textAutoSize: { enabled: true } },
      autoStyle: { 'font-size': '6cqw', 'line-height': 1.2 },
    })
    expect(slider.disabled).toBe(true)
    expect(readout.textContent).toBe('6')
    expect(Number(slider.value)).toBe(6)
    palette.destroy()
    ctrl.destroy()
  })

  it('keeps the slider at rest, on the last value, when nothing was computed', () => {
    const { ctrl, palette, slider } = draw({ patch: { style: { 'font-size': '4cqw' }, textAutoSize: { enabled: true } } })
    expect(slider.disabled).toBe(true)
    palette.destroy()
    ctrl.destroy()
  })
})

describe('createDecorEditorPalette — le fichier d’un média', () => {
  function draw(overrides: Partial<AttachItemInput> = {}) {
    const ctrl = new DecorEditorController({
      presets: [],
      palette: {
        panels: [{
          id: 'media',
          label: 'Média',
          fields: [
            { kind: 'info', label: 'Nom', show: 'file-name', section: 'Fichier' },
            { kind: 'info', label: 'Dimensions', show: 'file-dimensions', section: 'Fichier' },
          ],
        }],
        panelsByItemType: { bloc: ['media'], text: ['media'], image: ['media'], media: ['media'], video: ['media'], capsule: ['media'] },
      },
    })
    const palette = createDecorEditorPalette(ctrl)
    ctrl.attachItems([attachInput({ itemType: 'image', ...overrides })])
    palette.render()
    return { ctrl, palette }
  }
  const rows = (palette: ReturnType<typeof draw>['palette']) => [...palette.element.querySelectorAll<HTMLElement>('.dedit-info')]
    .map((row) => [row.querySelector('.dedit-field__label')?.textContent, row.querySelector('.dedit-info__value')?.textContent, row.hidden])

  it('tells the name and the size of the file', () => {
    const { ctrl, palette } = draw({ mediaFile: { name: 'paysage.jpg', width: 4032, height: 3024 } })
    expect(rows(palette)).toEqual([['Nom', 'paysage.jpg', false], ['Dimensions', '4032 × 3024 px', false]])
    palette.destroy()
    ctrl.destroy()
  })

  it('says nothing about the size when it is unknown, and nothing at all when the host knows no file', () => {
    const unknown = draw({ mediaFile: { name: 'son.mp3', width: null, height: null } })
    expect(rows(unknown.palette)).toEqual([['Nom', 'son.mp3', false], ['Dimensions', '', true]])
    unknown.palette.destroy()
    unknown.ctrl.destroy()
    const none = draw()
    expect(rows(none.palette).every((row) => row[2] === true)).toBe(true)
    expect(none.palette.element.querySelector<HTMLElement>('.dedit-group')!.hidden).toBe(true)
    none.palette.destroy()
    none.ctrl.destroy()
  })
})


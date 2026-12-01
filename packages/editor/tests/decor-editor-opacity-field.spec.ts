// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { DEFAULT_PALETTE } from '../src/decor-editor/default-palette'
import { DecorEditorController } from '../src/decor-editor/controller'
import type { AttachItemInput } from '../src/decor-editor/controller'
import { panelsForType } from '../src/decor-editor/palette-panel'
import { createDecorEditorPalette } from '../src/decor-editor/render'
import type { ItemType } from '../src/decor-editor/types'

/** Mounts the real palette on one item, with the decor style given. */
function paletteFor(style: Record<string, string> = {}, itemType: AttachItemInput['itemType'] = 'bloc') {
  const controller = new DecorEditorController({ presets: [], palette: DEFAULT_PALETTE })
  const palette = createDecorEditorPalette(controller)
  controller.attachItems([{ itemId: 'item', itemType, defaults: {}, chain: [], patch: { style } }])
  palette.render()
  const slider = () => palette.element.querySelector<HTMLInputElement>('[data-decor-property-path="style.opacity"] input[type="range"]')
  const readout = () => palette.element.querySelector('[data-decor-property-path="style.opacity"] output')?.textContent ?? null
  return { controller, palette, slider, readout }
}

describe('opacity field of the Décor', () => {
  it.each(['bloc', 'text', 'image', 'video', 'capsule'] as ItemType[])('is offered in the shape panel of a %s', (type) => {
    expect(panelsForType(type, DEFAULT_PALETTE)).toContain('shape')
    const shape = DEFAULT_PALETTE.panels.find((panel) => panel.id === 'shape')
    expect(shape).toMatchObject({ fields: expect.arrayContaining([expect.objectContaining({ path: 'style.opacity', kind: 'slider', label: 'Opacité', min: 0, max: 100, step: 5, fallback: 100, unit: '%' })]) })
  })

  it('goes from 0 to 100 % by 5, and shows 100 % while no opacity is set', () => {
    const unset = paletteFor()
    expect(['min', 'max', 'step', 'value'].map((name) => unset.slider()![name as 'min'])).toEqual(['0', '100', '5', '100'])
    expect(unset.readout()).toBe('100 %')
  })

  it('shows the opacity that is set, as a percentage', () => {
    const set = paletteFor({ opacity: '0.4' })
    expect(set.slider()!.value).toBe('40')
    expect(set.readout()).toBe('40 %')
  })

  it('stores the opacity as a bare number from 0 to 1 while the slider moves, and tells the end of the gesture', () => {
    const { controller, slider, readout } = paletteFor()
    let interactionEnds = 0
    controller.onInteractionEnd(() => { interactionEnds += 1 })
    slider()!.value = '35'
    slider()!.dispatchEvent(new Event('input', { bubbles: true }))
    expect(controller.resolveField<string>('style.opacity')).toEqual({ kind: 'uniform', value: '0.35' })
    expect(readout()).toBe('35 %')
    slider()!.dispatchEvent(new Event('change', { bubbles: true }))
    expect(interactionEnds).toBe(1)
  })
})

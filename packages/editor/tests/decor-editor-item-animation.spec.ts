// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createDecorEditorPalette } from '../src/decor-editor/render'
import { DecorEditorController } from '../src/decor-editor/controller'
import type { AttachItemInput } from '../src/decor-editor/controller'
import { DEFAULT_PALETTE } from '../src/decor-editor/default-palette'

/** A bloc shown at one of its keyframes. */
function attachInput(overrides: Partial<AttachItemInput> = {}): AttachItemInput {
  return { itemId: 'item', itemType: 'bloc', defaults: {}, chain: [], patch: {}, ...overrides }
}

describe('Animation panel: the pre-designed animation a keyframe plays up to the next pose keyframe', () => {
  const opened: Array<{ destroy: () => void }> = []
  afterEach(() => { opened.splice(0).forEach((each) => each.destroy()); document.body.replaceChildren() })

  /** Opens the Animation panel for one attached keyframe. */
  function open(input: AttachItemInput) {
    const controller = new DecorEditorController({ presets: [], palette: DEFAULT_PALETTE })
    const palette = createDecorEditorPalette(controller)
    document.body.appendChild(palette.element)
    opened.push(palette, controller)
    controller.attachItems([input])
    controller.selectPanel('animation')
    palette.render()
    const element = palette.element
    const select = () => element.querySelector<HTMLSelectElement>('.ui-select select')!
    const choose = (name: string) => { select().value = name; select().dispatchEvent(new Event('change')) }
    const row = (path: string) => element.querySelector<HTMLElement>(`[data-decor-property-path="${path}"]`)!
    return { controller, palette, select, choose, row }
  }

  it('offers the catalogue in a select, and the settings of the animation only once one is chosen', () => {
    const { select, row } = open(attachInput())
    expect([...select().options].map((option) => option.textContent)).toEqual(['Aucune', 'Clignotement', 'Pulsation', 'Secousse', 'Rebond'])
    expect(select().value).toBe('')
    expect(row('animation.repetitions').hidden).toBe(true)
    expect(row('animation.cycleMs').hidden).toBe(true)
  })

  it('shows the animation the keyframe carries, with its settings', () => {
    const { select, row } = open(attachInput({ patch: { animation: { name: 'shake', repetitions: 4, cycleMs: 600 } } }))
    expect(select().value).toBe('shake')
    expect(row('animation.repetitions').querySelector<HTMLInputElement>('.ui-pill')!.value).toBe('4')
    expect(row('animation.cycleMs').querySelector<HTMLInputElement>('.ui-pill')!.value).toBe('0.6')
  })

  it('chooses, sets and removes an animation', () => {
    const { controller, palette, select, choose, row } = open(attachInput())
    choose('pulse')
    expect(controller.getOwnAnimation()).toEqual({ name: 'pulse', repetitions: 1 })
    palette.render()
    expect(select().value).toBe('pulse')
    const count = row('animation.repetitions').querySelector<HTMLInputElement>('.ui-pill')!
    count.value = '6'
    count.dispatchEvent(new Event('change'))
    const seconds = row('animation.cycleMs').querySelector<HTMLInputElement>('.ui-pill')!
    expect(seconds.placeholder).toBe('auto')
    seconds.value = '0,8'
    seconds.dispatchEvent(new Event('change'))
    expect(controller.getOwnAnimation()).toEqual({ name: 'pulse', repetitions: 6, cycleMs: 800 })
    // Another animation keeps the settings; an empty duration stretches the cycle again.
    choose('bounce')
    seconds.value = ''
    seconds.dispatchEvent(new Event('change'))
    expect(controller.getOwnAnimation()).toEqual({ name: 'bounce', repetitions: 6 })
    choose('')
    expect(controller.getOwnAnimation()).toBeUndefined()
    expect(controller.hasOwnPatch('animation')).toBe(false)
  })
})

/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OVERLAY_LAYERS } from '../../src/app/config/overlay-layers'
import { ITEM_TRANSITION_CHOICES } from '../../src/app/config/item-transitions'
import { createTransitionControls, type TransitionControlsHandle } from '../../src/motion-editor/item-transitions/transition-controls'

describe('transition controls of an item', () => {
  let host: HTMLElement
  let controls: TransitionControlsHandle
  let changes: Array<[string, string | null]>

  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
    changes = []
    controls = createTransitionControls(host, { onChange: (role, name) => changes.push([role, name]) })
  })

  afterEach(() => {
    controls.destroy()
    document.body.replaceChildren()
  })

  const control = (role: 'intro' | 'outro') => host.querySelector<HTMLElement>(`[data-item-transition="${role}"]`)
  const select = (role: 'intro' | 'outro') => control(role)!.querySelector('select')!

  it('puts the entry control to the left of the start of the trajectory and the exit control to the right of its end, on the line of the point, even on one point', () => {
    controls.set({ intro: { anchor: { x: 100, y: 80 }, value: null }, outro: { anchor: { x: 100, y: 80 }, value: null } })
    const [introLeft, introTop, outroLeft, outroTop] = [control('intro')!.style.left, control('intro')!.style.top, control('outro')!.style.left, control('outro')!.style.top].map(Number.parseFloat)
    const size = Number.parseFloat(control('intro')!.style.width)
    // Same anchor: the two controls never overlap, one on each side of the point, both centered on its line.
    expect(introLeft + size).toBeLessThan(100)
    expect(outroLeft).toBeGreaterThan(100)
    expect(introTop + size / 2).toBe(80)
    expect(outroTop + size / 2).toBe(80)
    // And as far from the point on one side as on the other.
    expect(100 - (introLeft + size)).toBe(outroLeft - 100)
  })

  it('lies above the Selection Frame and below the curve handle, and can be grabbed', () => {
    controls.set({ intro: { anchor: { x: 10, y: 10 }, value: null }, outro: null })
    const layer = Number(control('intro')!.style.zIndex)
    expect(layer).toBeGreaterThan(Number(OVERLAY_LAYERS.selectionFrame))
    expect(layer).toBeLessThan(Number(OVERLAY_LAYERS.motionControl))
    expect(control('intro')!.style.pointerEvents).toBe('auto')
    expect(control('intro')!.dataset.editorOverlay).toBe('item-transition')
  })

  it('offers the default, then the named transitions, and shows the current one', () => {
    controls.set({ intro: { anchor: { x: 0, y: 0 }, value: 'fade' }, outro: { anchor: { x: 0, y: 0 }, value: null } })
    expect([...select('intro').options].map((option) => option.value)).toEqual(['', ...ITEM_TRANSITION_CHOICES.map((choice) => choice.name)])
    expect(select('intro').options[0]!.textContent).toBe('Par défaut')
    expect(select('intro').value).toBe('fade')
    expect(select('outro').value).toBe('')
    expect(control('intro')!.dataset.explicit).toBe('true')
    expect(control('outro')!.dataset.explicit).toBe('false')
  })

  it('tells which transition the author chose, or that the capsule default is back', () => {
    controls.set({ intro: { anchor: { x: 0, y: 0 }, value: null }, outro: { anchor: { x: 0, y: 0 }, value: 'zoom' } })
    select('intro').value = 'swipe-left'
    select('intro').dispatchEvent(new Event('change', { bubbles: true }))
    select('outro').value = ''
    select('outro').dispatchEvent(new Event('change', { bubbles: true }))
    expect(changes).toEqual([['intro', 'swipe-left'], ['outro', null]])
  })

  it('shows only the controls the item can carry, and nothing without an item or while suspended', () => {
    controls.set({ intro: { anchor: { x: 5, y: 5 }, value: null }, outro: null })
    expect(control('intro')!.hidden).toBe(false)
    expect(control('outro')!.hidden).toBe(true)
    controls.setSuspended(true)
    expect(control('intro')!.hidden).toBe(true)
    controls.setSuspended(false)
    expect(control('intro')!.hidden).toBe(false)
    controls.set(null)
    expect(control('intro')!.hidden).toBe(true)
  })

  it('removes its elements when destroyed', () => {
    controls.destroy()
    expect(host.querySelector('[data-item-transition]')).toBeNull()
    vi.restoreAllMocks()
  })
})

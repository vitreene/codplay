/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMotionOverlay } from '../../src/motion-editor/overlay'
import { createMotionGeometryStore } from '../../src/motion-editor/geometry-store'

describe('motion overlay — transition controls of the item', () => {
  let host: HTMLElement

  beforeEach(() => {
    host = document.createElement('div')
    document.body.append(host)
  })

  afterEach(() => document.body.replaceChildren())

  const mount = (changes: Array<[string, string | null]> = []) => createMotionOverlay(host, {
    onActivateRole: () => undefined,
    onPathActivate: () => undefined,
    onPathChange: () => undefined,
    onTransitionChange: (role, name) => changes.push([role, name]),
  }, createMotionGeometryStore())
  const control = (role: string) => host.querySelector<HTMLElement>(`[data-item-transition="${role}"]`)!

  it('shows the controls at the ends it is given, and reports the transition the author chooses', () => {
    const changes: Array<[string, string | null]> = []
    const overlay = mount(changes)
    overlay.setTransitions({ intro: { anchor: { x: 50, y: 60 }, value: null }, outro: { anchor: { x: 200, y: 160 }, value: 'fade' } })
    expect(control('intro').hidden).toBe(false)
    expect(control('outro').querySelector('select')!.value).toBe('fade')
    const select = control('intro').querySelector('select')!
    select.value = 'zoom'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    expect(changes).toEqual([['intro', 'zoom']])
    overlay.destroy()
  })

  it('hides them with the rest of the overlay while it is suspended, and removes them with it', () => {
    const overlay = mount()
    overlay.setTransitions({ intro: { anchor: { x: 1, y: 1 }, value: null }, outro: null })
    overlay.setSuspended(true)
    expect(control('intro').hidden).toBe(true)
    overlay.setSuspended(false)
    expect(control('intro').hidden).toBe(false)
    overlay.destroy()
    expect(host.querySelector('[data-item-transition]')).toBeNull()
  })
})

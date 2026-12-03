import { describe, expect, it } from 'vitest'

import { compileActionComposition } from '../../../src/scene/compiled'

describe('action composition compilation', () => {
  it('accepts a layer action with or without orientToPath and keeps it unchanged', () => {
    const layer = { composition: 'add', orientToPath: true, style: { y: { from: 0, to: -8, duration: 300 } } }
    expect(compileActionComposition(layer, 'jump')).toBe(layer)
    const pulse = { composition: 'add', style: { scale: { from: 1, to: 1.2, duration: 400 } } }
    expect(compileActionComposition(pulse, 'pulse')).toBe(pulse)
  })

  it('checks the steps of a sequence', () => {
    expect(() => compileActionComposition([{ durationMs: 100, action: { composition: 'replace' } }], 'sequence'))
      .toThrow("sequence[0].action.composition must be 'add'.")
  })

  it('refuses a transform channel a layer cannot compose', () => {
    expect(() => compileActionComposition({ composition: 'add', style: { skewX: { to: 10 } } }, 'skew'))
      .toThrow('skew.style.skewX cannot be composed by a layer')
    expect(() => compileActionComposition({ composition: 'add', style: { transform: 'rotate(3deg)' } }, 'raw'))
      .toThrow('raw.style.transform cannot be composed by a layer')
    expect(compileActionComposition({ style: { skewX: 10 } }, 'ordinary')).toEqual({ style: { skewX: 10 } })
  })

  it('refuses an unknown composition and a misplaced orientToPath', () => {
    expect(() => compileActionComposition({ composition: 'replace' }, 'a')).toThrow("a.composition must be 'add'.")
    expect(() => compileActionComposition({ composition: 'add', orientToPath: 'yes' }, 'b')).toThrow('b.orientToPath must be a boolean.')
    expect(() => compileActionComposition({ orientToPath: true }, 'c')).toThrow("c.orientToPath requires composition: 'add'.")
  })
})

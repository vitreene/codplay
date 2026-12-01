import { describe, expect, it } from 'vitest'
import { parseEase } from 'ace'
import { normalizeMotionEasing, resolveMotionEaseProgress } from '../../src/motion-editor/easing'

describe('motion-editor easing', () => {
  it('shares the builder spelling for the editor transition aliases', () => {
    expect(normalizeMotionEasing('ease-in-out')).toBe('inOut')
    expect(normalizeMotionEasing('ease-in')).toBe('in')
    expect(normalizeMotionEasing('ease-out')).toBe('out')
    expect(normalizeMotionEasing('linear')).toBe('linear')
  })

  it('uses the runtime ACE evaluator at every sampled progress', () => {
    for (const ease of ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'outBack(2)']) {
      const reference = parseEase(normalizeMotionEasing(ease))
      for (const progress of [0, 0.1, 0.37, 0.5, 0.9, 1]) {
        expect(resolveMotionEaseProgress(ease, progress)).toBe(reference(progress))
      }
    }
  })

  const bezier = { kind: 'cubic-bezier', p1x: 0.25, p1y: 0.1, p2x: 0.75, p2y: 1 } as const

  it('writes a cubic Bézier in the spelling ACE reads', () => {
    expect(normalizeMotionEasing(bezier)).toBe('cubicBezier(0.25,0.1,0.75,1)')
  })

  it('evaluates a cubic Bézier like the runtime ACE evaluator, at every sampled progress', () => {
    const reference = parseEase('cubicBezier(0.25, 0.1, 0.75, 1)')
    for (const progress of [0, 0.1, 0.37, 0.5, 0.9, 1]) {
      expect(resolveMotionEaseProgress(bezier, progress)).toBe(reference(progress))
    }
    expect(resolveMotionEaseProgress(bezier, 0.5)).not.toBe(0.5)
  })

  it('rejects an easing name the runtime does not know', () => {
    expect(() => resolveMotionEaseProgress('ease-wobble', 0.5)).toThrow(/inconnue/)
  })
})

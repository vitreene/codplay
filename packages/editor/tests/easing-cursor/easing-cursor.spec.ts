import { describe, expect, it } from 'vitest'
import { EASING_CURSOR_STOPS } from '../../src/app/config/easing-cursor'
import { defaultStopIndex, easingForStop, nearestStopIndex, progressOfPoint, stopIndexOfEasing } from '../../src/motion-editor/easing-cursor/easing-cursor'

describe('easing cursor stops', () => {
  it('has eight positions, four on each side of the inflexion point, none on it', () => {
    expect(EASING_CURSOR_STOPS.map((stop) => [stop.side, stop.strength])).toEqual([
      ['in', 4], ['in', 3], ['in', 2], ['in', 1], ['out', 1], ['out', 2], ['out', 3], ['out', 4],
    ])
    const progresses = EASING_CURSOR_STOPS.map((stop) => stop.progress)
    expect([...progresses].sort((a, b) => a - b)).toEqual(progresses)
    expect(progresses.some((progress) => progress === 0.5)).toBe(false)
    // The strongest are nearest to the ends, the linear ones nearest to the middle.
    expect(progresses[0]).toBeLessThan(progresses[3]!)
    expect(progresses[7]).toBeGreaterThan(progresses[4]!)
    expect(progresses.filter((progress) => progress < 0.5)).toHaveLength(4)
  })

  it('turns a position into the string given as is to CodPlay: the number becomes `in(n)` or `out(n)`', () => {
    expect(EASING_CURSOR_STOPS.map((_stop, index) => easingForStop(index))).toEqual([
      'in(4)', 'in(3)', 'in(2)', 'in(1)', 'out(1)', 'out(2)', 'out(3)', 'out(4)',
    ])
  })

  it('stands the default curve of a segment on the position of out(2), the ACE default', () => {
    expect(EASING_CURSOR_STOPS[defaultStopIndex()]).toMatchObject({ side: 'out', strength: 2 })
  })

  it('reads the position back from the string, and finds none for any other curve', () => {
    for (const [index] of EASING_CURSOR_STOPS.entries()) expect(stopIndexOfEasing(easingForStop(index))).toBe(index)
    for (const other of [undefined, 'linear', 'inOut', 'in(5)', 'in(0)', 'in', 'inOut(2)', 'out(2.5)']) {
      expect(stopIndexOfEasing(other)).toBeNull()
    }
  })

  it('picks the nearest position, and never a place on the inflexion point', () => {
    expect(nearestStopIndex(0)).toBe(0)
    expect(nearestStopIndex(0.14)).toBe(0)
    expect(nearestStopIndex(0.16)).toBe(1)
    expect(nearestStopIndex(0.5)).toBeGreaterThanOrEqual(3)
    expect(nearestStopIndex(0.5)).toBeLessThanOrEqual(4)
    expect(nearestStopIndex(0.55)).toBe(4)
    expect(nearestStopIndex(1)).toBe(7)
  })

  it('measures the progress of a point along a path, and takes the closest place of a curved one', () => {
    const line = (progress: number) => ({ x: 10 + 200 * progress, y: 50 })
    expect(progressOfPoint(line, { x: 10, y: 50 })).toBeCloseTo(0, 2)
    expect(progressOfPoint(line, { x: 110, y: 80 })).toBeCloseTo(0.5, 2)
    expect(progressOfPoint(line, { x: 400, y: 50 })).toBeCloseTo(1, 2)
    const arc = (progress: number) => ({ x: 100 + 100 * Math.cos(Math.PI * (1 - progress)), y: 100 - 100 * Math.sin(Math.PI * (1 - progress)) })
    expect(progressOfPoint(arc, { x: 100, y: 0 })).toBeCloseTo(0.5, 2)
  })
})

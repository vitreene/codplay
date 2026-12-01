import { describe, expect, it } from 'vitest'
import { IMAGE_FRAMING_CENTER } from '../../src/app/config/image-framing'
import { formatFramingPosition, framingAfterDrag, parseFramingPosition } from '../../src/image-framing/framing-position'

describe('image framing position (object-position, in percent)', () => {
  describe('reading and writing', () => {
    it('reads a pair of percentages, and the center for anything else', () => {
      expect(parseFramingPosition('30% 70%')).toEqual({ x: 30, y: 70 })
      expect(parseFramingPosition('12.5% 0%')).toEqual({ x: 12.5, y: 0 })
      expect(parseFramingPosition(undefined)).toEqual(IMAGE_FRAMING_CENTER)
      expect(parseFramingPosition('left top')).toEqual(IMAGE_FRAMING_CENTER)
      expect(parseFramingPosition('10px 20px')).toEqual(IMAGE_FRAMING_CENTER)
    })

    it('writes percentages only, so that the decor can interpolate them', () => {
      expect(formatFramingPosition({ x: 30, y: 70 })).toBe('30% 70%')
      expect(formatFramingPosition({ x: 33.333333, y: 0 })).toBe('33.33% 0%')
    })
  })

  describe('dragging the image', () => {
    // A 400 × 200 image in a 200 × 200 frame: covering it, the image is 400 × 200 and 200 px hang out sideways.
    const wide = { width: 400, height: 200 }
    const square = { width: 200, height: 200 }

    it('moves the image with the pointer: dragging right shows more of its left side', () => {
      const next = framingAfterDrag({ start: { x: 50, y: 50 }, delta: { x: 20, y: 0 }, box: square, natural: wide, fit: 'cover' })
      expect(next).toEqual({ x: 40, y: 50 })
    })

    it('does not move on an axis where the image has no free space', () => {
      const next = framingAfterDrag({ start: { x: 50, y: 50 }, delta: { x: 0, y: 80 }, box: square, natural: wide, fit: 'cover' })
      expect(next.y).toBe(50)
    })

    it('stays inside the image: the position is clamped from 0 to 100 percent', () => {
      expect(framingAfterDrag({ start: { x: 10, y: 50 }, delta: { x: 500, y: 0 }, box: square, natural: wide, fit: 'cover' }).x).toBe(0)
      expect(framingAfterDrag({ start: { x: 90, y: 50 }, delta: { x: -500, y: 0 }, box: square, natural: wide, fit: 'cover' }).x).toBe(100)
    })

    it('scales with the free space: the same drag moves a bigger image less', () => {
      const small = framingAfterDrag({ start: { x: 50, y: 50 }, delta: { x: 10, y: 0 }, box: square, natural: { width: 300, height: 200 }, fit: 'cover' })
      const big = framingAfterDrag({ start: { x: 50, y: 50 }, delta: { x: 10, y: 0 }, box: square, natural: { width: 800, height: 200 }, fit: 'cover' })
      expect(small.x).toBeLessThan(50)
      expect(big.x).toBeLessThan(50)
      expect(50 - big.x).toBeLessThan(50 - small.x)
    })

    it('follows the same rule when the whole image is contained: the free space is around it', () => {
      // Contained, the 400 × 200 image is 200 × 100 in a 200 × 200 frame: 100 px of free space vertically.
      const next = framingAfterDrag({ start: { x: 50, y: 50 }, delta: { x: 0, y: 25 }, box: square, natural: wide, fit: 'contain' })
      expect(next).toEqual({ x: 50, y: 75 })
    })

    it('keeps the start position when nothing can be measured', () => {
      const start = { x: 20, y: 30 }
      expect(framingAfterDrag({ start, delta: { x: 5, y: 5 }, box: { width: 0, height: 0 }, natural: wide, fit: 'cover' })).toEqual(start)
      expect(framingAfterDrag({ start, delta: { x: 5, y: 5 }, box: square, natural: { width: 0, height: 0 }, fit: 'cover' })).toEqual(start)
    })
  })
})

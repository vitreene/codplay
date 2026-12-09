import { describe, expect, it } from 'vitest'
import { renderMarginPx, timeToPixel, timeToViewportPixel, pixelToTime } from '../../src/sequence-editor/render/geometry'
import { LAYOUT_PROFILE_DESKTOP, LAYOUT_PROFILE_TOUCH } from '../../src/sequence-editor/layout-profile'
import type { MachineViewport } from '../../src/sequence-editor/machine'

const viewport: MachineViewport = { startMs: 0, endMs: 10000, pixelsPerMs: 0.1, viewWidthPx: 800, viewHeightPx: 600 }

describe('renderMarginPx', () => {
  it('desktop profile (keyframeHandleSizePx:10) — half (5) is under the 6px floor, floor wins', () => {
    expect(renderMarginPx(LAYOUT_PROFILE_DESKTOP)).toBe(6)
  })

  it('touch profile (keyframeHandleSizePx:20) — half (10) exceeds the floor, half wins', () => {
    expect(renderMarginPx(LAYOUT_PROFILE_TOUCH)).toBe(10)
  })
})

describe('timeToPixel / pixelToTime', () => {
  it('time zero lands at the margin, not at pixel 0 — stays fully visible', () => {
    expect(timeToPixel(0, viewport, LAYOUT_PROFILE_DESKTOP)).toBe(6)
  })

  it('roundtrips exactly', () => {
    const timeMs = 2500
    const px = timeToPixel(timeMs, viewport, LAYOUT_PROFILE_DESKTOP)
    expect(pixelToTime(px, viewport, LAYOUT_PROFILE_DESKTOP)).toBeCloseTo(timeMs)
  })

  it('pixelToTime at the margin resolves back to time zero', () => {
    expect(pixelToTime(6, viewport, LAYOUT_PROFILE_DESKTOP)).toBeCloseTo(0)
  })
})

describe('the scrolling content and the ruler agree when the viewport does not start at zero', () => {
  const scrolled: MachineViewport = { ...viewport, startMs: 3000 }

  it('content positions are absolute: the viewport start is the scroll, not an offset', () => {
    expect(timeToPixel(5000, scrolled, LAYOUT_PROFILE_DESKTOP)).toBe(timeToPixel(5000, viewport, LAYOUT_PROFILE_DESKTOP))
    expect(pixelToTime(timeToPixel(5000, scrolled, LAYOUT_PROFILE_DESKTOP), scrolled, LAYOUT_PROFILE_DESKTOP)).toBeCloseTo(5000)
  })

  it('a time shows at the same screen x on the ruler and in the content scrolled by the viewport start', () => {
    const scrollLeftPx = scrolled.startMs * scrolled.pixelsPerMs
    for (const timeMs of [0, 3000, 5000, 9000]) {
      expect(timeToPixel(timeMs, scrolled, LAYOUT_PROFILE_DESKTOP) - scrollLeftPx)
        .toBeCloseTo(timeToViewportPixel(timeMs, scrolled, LAYOUT_PROFILE_DESKTOP))
    }
  })

  it('the ruler puts the viewport start at the margin', () => {
    expect(timeToViewportPixel(scrolled.startMs, scrolled, LAYOUT_PROFILE_DESKTOP)).toBe(6)
  })
})

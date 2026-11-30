import { describe, expect, it } from 'vitest'
import { selectionFrameLocalToScene } from '@codplay/selection-frame/v2'
import type { SelectionFrameDelta } from '@codplay/selection-frame/v2'
import { resolveGestureCandidate } from '../../src/app/bridges/decor-edit/frame-projection'
import { frameThroughTransform, type ParentTransform } from '../../src/app/bridges/decor-edit/parent-transform'
import type { SelectionFrameValue } from '../../src/decor-editor/types'

/** A parent turned by `degrees`, scaled by `scale` and placed at (300, 80) in the scene. */
function parent(degrees: number, scale: number): ParentTransform {
  const angle = degrees * Math.PI / 180
  const cosine = Math.cos(angle) * scale
  const sine = Math.sin(angle) * scale
  return { a: cosine, b: sine, c: -sine, d: cosine, e: 300, f: 80 }
}

const authored: SelectionFrameValue = {
  x: 40, y: 20, width: 100, height: 60, rotate: 15, scaleX: 1, scaleY: 1, rotationOrigin: { fx: 0.5, fy: 0.5 },
}

const GESTURES: SelectionFrameDelta[] = [
  { kind: 'move', dx: 35, dy: -12 },
  { kind: 'resize', handle: 'se', dx: 24, dy: 18 },
  { kind: 'resize', handle: 'nw', dx: -10, dy: -14 },
  { kind: 'rotate', dr: 30 },
  { kind: 'pivot', fx: 0.2, fy: 0.8 },
]

/** Scene positions of the four corners of one frame. */
function corners(frame: SelectionFrameValue) {
  return [[0, 0], [frame.width, 0], [0, frame.height], [frame.width, frame.height]]
    .map(([x, y]) => selectionFrameLocalToScene(frame, x!, y!))
}

describe.each([
  ['rotated', parent(40, 1)],
  ['scaled', parent(0, 0.6)],
  ['rotated and scaled', parent(-65, 1.5)],
])('frame gesture on an item contained in a %s parent', (_label, transform) => {
  it.each(GESTURES)('writes an authored frame that presents what the Selection Frame shows ($kind)', (delta) => {
    const displayedBase = frameThroughTransform(authored, transform)

    const { authorFrame, displayFrame, patchBaseFrame } = resolveGestureCandidate({
      delta,
      displayedBase,
      authoredBase: authored,
      authoredBaseRotate: authored.rotate!,
      tangentMotion: false,
      sourceRepresentation: true,
      zoneOffsetGesture: false,
      parent: transform,
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
      displayForAuthor: (frame) => frame,
    })

    expect(patchBaseFrame).toBe(authored)
    const presented = corners(frameThroughTransform(authorFrame, transform))
    corners(displayFrame).forEach((corner, index) => {
      expect(presented[index]!.x).toBeCloseTo(corner.x, 6)
      expect(presented[index]!.y).toBeCloseTo(corner.y, 6)
    })
  })
})

describe('frame gesture on an item contained in an unevenly scaled parent', () => {
  // A rotation is left out: turning an item under uneven axes would need a shear the offset cannot hold.
  it.each(GESTURES.filter((delta) => delta.kind !== 'rotate'))('stays aligned with the Selection Frame ($kind)', (delta) => {
    const transform = { a: 1.4, b: 0, c: 0, d: 0.7, e: 300, f: 80 }
    const displayedBase = frameThroughTransform(authored, transform)

    const { authorFrame, displayFrame } = resolveGestureCandidate({
      delta,
      displayedBase,
      authoredBase: authored,
      authoredBaseRotate: authored.rotate!,
      tangentMotion: false,
      sourceRepresentation: true,
      zoneOffsetGesture: false,
      parent: transform,
      insets: { top: 0, right: 0, bottom: 0, left: 0 },
      displayForAuthor: (frame) => frame,
    })

    const presented = corners(frameThroughTransform(authorFrame, transform))
    corners(displayFrame).forEach((corner, index) => {
      expect(presented[index]!.x).toBeCloseTo(corner.x, 6)
      expect(presented[index]!.y).toBeCloseTo(corner.y, 6)
    })
  })
})

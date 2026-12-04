import { describe, expect, it } from 'vitest'
import { prepareSvgPath, resolvePathFrame, resolvePathPose } from '../../src/ace'

const FROM = { x: 0, y: 0, w: 20, h: 10 }
const TO = { x: 80, y: 40, w: 40, h: 20 }
const ARC = prepareSvgPath('M 0 0 A 0.5 0.5 0 0 1 1 0', { traversal: 'arc-length', precision: 2 })

describe('pose of a box on its trajectory', () => {
  it('moves the visual centre straight between the two centres and interpolates the size', () => {
    const pose = resolvePathPose({ from: FROM, to: TO, progress: 0.5, pivot: [0.5, 0.5], angle: 0 })
    expect(pose).toMatchObject({ center: [55, 27.5], w: 30, h: 15, angle: 0, oriented: false })
    expect(pose.corner).toEqual([40, 20])
  })

  it('solves the corner around the pivot of a turned box: at the start it is the corner of the geometry', () => {
    for (const pivot of [[0.5, 0.5], [0, 1], [0.8, 0.2]] as const) {
      const start = resolvePathPose({ from: FROM, to: TO, progress: 0, pivot, angle: 40 })
      expect(start.corner[0]).toBeCloseTo(FROM.x, 9)
      expect(start.corner[1]).toBeCloseTo(FROM.y, 9)
      const end = resolvePathPose({ from: FROM, to: TO, progress: 1, pivot, angle: 40 })
      expect(end.corner[0]).toBeCloseTo(TO.x, 9)
      expect(end.corner[1]).toBeCloseTo(TO.y, 9)
    }
  })

  it('follows the path and, oriented, turns to the tangent heading plus the interpolated offset', () => {
    const pose = resolvePathPose({
      from: FROM, to: TO, path: ARC, progress: 0.25, pivot: [0.5, 0.5], angle: 15,
      orientToPath: true, rotateOffset: { from: 0, to: 40 },
    })
    const frame = resolvePathFrame(ARC, [10, 5], [100, 50], 0.25)
    expect(pose.center[0]).toBeCloseTo(frame.point[0], 9)
    expect(pose.center[1]).toBeCloseTo(frame.point[1], 9)
    const heading = Math.atan2(frame.tangent![1], frame.tangent![0]) * 180 / Math.PI
    expect(pose).toMatchObject({ oriented: true })
    expect(pose.heading).toBeCloseTo(heading, 9)
    expect(pose.angle).toBeCloseTo(heading + 10, 9)
  })

  it('keeps the given angle without orientation, and gives the chord heading on a straight line', () => {
    const pose = resolvePathPose({ from: FROM, to: TO, progress: 1, pivot: [0.5, 0.5], angle: 15 })
    expect(pose).toMatchObject({ angle: 15, oriented: false, w: 40, h: 20 })
    expect(pose.heading).toBeCloseTo(Math.atan2(45, 90) * 180 / Math.PI, 9)
  })
})

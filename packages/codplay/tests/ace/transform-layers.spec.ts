import { describe, expect, it } from 'vitest'

import {
  createRotateMatrix,
  createScaleMatrix,
  createTranslateMatrix,
  multiplyMatrix,
  transformPoint,
  type Matrix2D,
  type MatrixPoint,
} from '../../src/ace/matrix-2d'
import {
  composeTransformLayers,
  createChannelCarrier,
  createTransformLinear,
  isolateTransformContribution,
  projectTransformAroundOrigin,
  type TransformLayer,
} from '../../src/ace/transform-layers'

/**
 * Cases A to G of `plan/transform-layer-composition-calculation.md`: item 10 × 6, centre pivot unless
 * stated, logical lengths in the parent coordinate system. Expected values come from that document.
 */

const WIDTH = 10
const HEIGHT = 6
const CENTRE: MatrixPoint = [WIDTH / 2, HEIGHT / 2]
const IDENTITY: Matrix2D = createTranslateMatrix(0, 0)

/** Carrier placing the box centre on `centre` with a linear part, as `move` produces it. */
function carrierAt(centre: MatrixPoint, linear: Matrix2D = IDENTITY, size: MatrixPoint = [WIDTH, HEIGHT]): Matrix2D {
  return multiplyMatrix(
    createTranslateMatrix(centre[0], centre[1]),
    multiplyMatrix(linear, createTranslateMatrix(-size[0] / 2, -size[1] / 2)),
  )
}

/** Layer helper: linear part from channels, translation, axes angle. */
function layer(channels: Parameters<typeof createTransformLinear>[0], translate: MatrixPoint = [0, 0], axisAngle = 0): TransformLayer {
  return { linear: createTransformLinear(channels), translate, axisAngle }
}

/** Illustrative half circle of the document: centre (30, 10), radius 20, from (10, 10) to (50, 10). */
function arc(progress: number): { point: MatrixPoint; heading: number } {
  const angle = Math.PI * progress
  return {
    point: [30 - 20 * Math.cos(angle), 10 - 20 * Math.sin(angle)],
    heading: (Math.atan2(-Math.cos(angle), Math.sin(angle)) * 180) / Math.PI,
  }
}

function expectMatrix(actual: Matrix2D, expected: readonly number[]): void {
  const values = [actual.a, actual.b, actual.c, actual.d, actual.e, actual.f]
  values.forEach((value, index) => expect(value).toBeCloseTo(expected[index]!, 3))
}

function expectPoint(actual: MatrixPoint, expected: MatrixPoint): void {
  expect(actual[0]).toBeCloseTo(expected[0], 3)
  expect(actual[1]).toBeCloseTo(expected[1], 3)
}

function headingOf(matrix: Matrix2D): number {
  return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI
}

describe('transform layers', () => {
  it('returns the carrier unchanged without layers', () => {
    const carrier = carrierAt([20, 10], createRotateMatrix(0.3))
    expect(composeTransformLayers(carrier, CENTRE, [])).toBe(carrier)
  })

  it('A: keeps the centre on a straight trajectory under a scale pulse', () => {
    const rows: readonly [number, number, readonly number[], MatrixPoint][] = [
      [0, 1, [1, 0, 0, 1, 5, 7], [10, 10]],
      [0.25, 1.1, [1.1, 0, 0, 1.1, 14.5, 6.7], [20, 10]],
      [0.5, 1.2, [1.2, 0, 0, 1.2, 24, 6.4], [30, 10]],
      [1, 1.2, [1.2, 0, 0, 1.2, 44, 6.4], [50, 10]],
    ]
    for (const [progress, scale, matrix, centre] of rows) {
      const pose = composeTransformLayers(carrierAt([10 + 40 * progress, 10]), CENTRE, [layer({ scaleX: scale, scaleY: scale })])
      expectMatrix(pose, matrix)
      expectPoint(transformPoint(pose, CENTRE), centre)
    }
  })

  it('B: adds a rotation layer to an oriented curved carrier without leaving the path', () => {
    const rows: readonly [number, number, number, MatrixPoint][] = [
      [0, 0, -90, [10, 10]],
      [0.25, 5, -40, [15.858, -4.142]],
      [0.5, 10, 10, [30, -10]],
      [0.75, 15, 60, [44.142, -4.142]],
      [1, 20, 110, [50, 10]],
    ]
    for (const [progress, rotate, presented, centre] of rows) {
      const { point, heading } = arc(progress)
      const carrier = carrierAt(point, createRotateMatrix((heading * Math.PI) / 180))
      const pose = composeTransformLayers(carrier, CENTRE, [layer({ rotate })])
      expect(headingOf(pose)).toBeCloseTo(presented, 3)
      expectPoint(transformPoint(pose, CENTRE), centre)
    }
  })

  it('C: moves a jump on parent axes or on the path tangent', () => {
    const rows: readonly [number, MatrixPoint, MatrixPoint][] = [
      [0, [10, 10], [10, 10]],
      [0.25, [15.858, -9.799], [11.858, -8.142]],
      [0.5, [30, -18], [30, -18]],
      [0.75, [44.142, -9.799], [48.142, -8.142]],
      [1, [50, 10], [50, 10]],
    ]
    for (const [progress, parentAxes, tangentAxes] of rows) {
      const { point, heading } = arc(progress)
      const jump: MatrixPoint = [0, -8 * Math.sin(Math.PI * progress)]
      const carrier = carrierAt(point)
      expectPoint(transformPoint(composeTransformLayers(carrier, CENTRE, [layer({}, jump)]), CENTRE), parentAxes)
      expectPoint(transformPoint(composeTransformLayers(carrier, CENTRE, [layer({}, jump, heading)]), CENTRE), tangentAxes)
    }
  })

  it('D: centres an action-imposed width on the trajectory', () => {
    const rows: readonly [number, number, number, MatrixPoint][] = [
      [0, 10, 6, [5, 7]],
      [0.25, 12, 7.5, [14, 6.25]],
      [0.5, 14, 9, [23, 5.5]],
      [0.75, 14, 10.5, [33, 4.75]],
      [1, 14, 12, [43, 4]],
    ]
    for (const [progress, width, height, corner] of rows) {
      const pose = composeTransformLayers(carrierAt([10 + 40 * progress, 10], IDENTITY, [width, height]), [width / 2, height / 2], [])
      expectPoint(transformPoint(pose, [0, 0]), corner)
      expectPoint(transformPoint(pose, [width / 2, height / 2]), [10 + 40 * progress, 10])
    }
  })

  it('E: reproduces the CSS projection of the channels and writes them around the pivot', () => {
    const linear = createTransformLinear({ rotate: 15, scaleX: 1.1, scaleY: 1.1 })
    const carrier = createChannelCarrier([20, 40], CENTRE, [5, 3], linear)
    const css = multiplyMatrix(
      createTranslateMatrix(20 + CENTRE[0], 40 + CENTRE[1]),
      multiplyMatrix(createTranslateMatrix(5, 3), multiplyMatrix(linear, createTranslateMatrix(-CENTRE[0], -CENTRE[1]))),
    )
    expectMatrix(carrier, [css.a, css.b, css.c, css.d, css.e, css.f])
    expectMatrix(carrier, [1.063, 0.285, -0.285, 1.063, 25.542, 41.389])
    expectMatrix(projectTransformAroundOrigin(carrier, [20, 40], CENTRE), [1.063, 0.285, -0.285, 1.063, 5, 3])
  })

  it('E: writes translate then linear around an off-centre pivot', () => {
    const linear = createTransformLinear({ rotate: 30, scaleX: 2, scaleY: 1 })
    const pivot: MatrixPoint = [0, 6]
    const carrier = createChannelCarrier([7, 9], pivot, [4, -2], linear)
    const written = projectTransformAroundOrigin(carrier, [7, 9], pivot)
    expectMatrix(written, [linear.a, linear.b, linear.c, linear.d, 4, -2])
  })

  it('F: keeps an off-centre pivot on the trajectory while the centre turns around it', () => {
    const pose = composeTransformLayers(carrierAt([30, 10]), [0, 0], [layer({ rotate: 30 })])
    expectPoint(transformPoint(pose, [0, 0]), [25, 7])
    expectPoint(transformPoint(pose, CENTRE), [27.83, 12.098])
  })

  it('commutes rotations and uniform scales around the same pivot', () => {
    const carrier = carrierAt([12, 8], createRotateMatrix(0.4))
    const first = composeTransformLayers(carrier, CENTRE, [layer({ rotate: 20 }), layer({ scaleX: 1.3, scaleY: 1.3 })])
    const second = composeTransformLayers(carrier, CENTRE, [layer({ scaleX: 1.3, scaleY: 1.3 }), layer({ rotate: 20 })])
    expectMatrix(first, [second.a, second.b, second.c, second.d, second.e, second.f])
  })

  it('isolates the contribution of a rule from a known matrix', () => {
    const known = createTransformLinear({ rotate: 10 })
    const rule = createScaleMatrix(1.2, 1.2)
    const contribution = isolateTransformContribution(multiplyMatrix(rule, known), known)
    expectMatrix(contribution!, [1.2, 0, 0, 1.2, 0, 0])
    expect(isolateTransformContribution(known, createScaleMatrix(0, 1))).toBeNull()
  })
})

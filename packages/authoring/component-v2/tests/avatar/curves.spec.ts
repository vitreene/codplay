import { describe, expect, it } from 'vitest'

import {
  FRAME_MS,
  MORPH_ACC_DEFAULT,
  MORPH_ACC_FAST,
  MORPH_MAXV_BODY,
  MORPH_MAXV_DEFAULT,
} from '../../src/avatar/config/avatar-config'
import { sigmoid5, smoothstep } from '../../src/avatar/time/easing'
import { createRng, gaussianRandom, seedFrom } from '../../src/avatar/time/prng'
import { poseProgress, relaxProgress, relaxToward } from '../../src/avatar/time/th-curves'

/** TalkingHead's own per-frame morph smoothing (updateMorphTargets, diff >= 0), run at the reference rate. */
function simulateMorphFrames(acc: number, maxv: number, frames: number): number[] {
  const values = [0]
  let velocity = 0
  let value = 0
  for (let frame = 1; frame <= frames; frame += 1) {
    const diff = 1 - value
    if (diff < 0.005) {
      value = 1
      velocity = 0
    } else {
      if (velocity < maxv) velocity += acc * FRAME_MS
      value += diff * (1 - Math.exp(-velocity * FRAME_MS))
    }
    values.push(value)
  }
  return values
}

/** TalkingHead's own per-frame pose slerp (updatePoseBase), run at the reference rate. */
function simulatePoseFrames(durationMs: number, frames: number): number[] {
  const values = [0]
  let remaining = 1
  for (let frame = 1; frame <= frames; frame += 1) {
    const alpha = (frame * FRAME_MS) / durationMs
    remaining = alpha > 1 ? 0 : remaining * (1 - sigmoid5(alpha))
    values.push(1 - remaining)
  }
  return values
}

describe('TalkingHead curves', () => {
  it('eases with the sigmoid of sharpness 5', () => {
    expect([0, 0.25, 0.5, 0.75, 1].map(sigmoid5)).toEqual([
      expect.closeTo(0, 6),
      expect.closeTo(0.070104, 5),
      expect.closeTo(0.5, 6),
      expect.closeTo(0.929896, 5),
      expect.closeTo(1, 6),
    ])
    expect(smoothstep(0.5)).toBe(0.5)
  })

  it('relaxes morphs like the velocity-limited smoothing of TalkingHead', () => {
    expect(relaxProgress(300, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)).toBeCloseTo(0.3935, 4)
    expect(relaxProgress(500, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)).toBeCloseTo(0.7364, 4)
    expect(relaxProgress(1000, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)).toBeCloseTo(0.9784, 4)
    expect(relaxProgress(300, MORPH_ACC_DEFAULT, MORPH_MAXV_BODY)).toBeCloseTo(0.2341, 4)
    expect(relaxProgress(1000, MORPH_ACC_DEFAULT, MORPH_MAXV_BODY)).toBeCloseTo(0.6197, 4)
    expect(relaxProgress(300, MORPH_ACC_FAST, MORPH_MAXV_DEFAULT)).toBeCloseTo(0.8488, 4)
    expect(relaxProgress(1000, MORPH_ACC_FAST, MORPH_MAXV_DEFAULT)).toBeCloseTo(0.9986, 4)
  })

  it('matches the frame-by-frame integrator exactly on its reference grid', () => {
    const frames = simulateMorphFrames(MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT, 60)
    frames.forEach((expected, frame) => {
      const value = relaxToward(0, 1, frame * FRAME_MS, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)
      expect(value).toBeCloseTo(expected, 9)
    })
  })

  it('snaps to the target near arrival and never reads before the change', () => {
    expect(relaxToward(0, 0.2, 0, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)).toBe(0)
    expect(relaxToward(0, 0.2, 900, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)).toBeLessThan(0.2)
    expect(relaxToward(0, 0.2, 1100, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)).toBe(0.2)
    expect(relaxToward(0, 0.004, 40, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)).toBe(0.004)
    expect(relaxProgress(-50, MORPH_ACC_DEFAULT, MORPH_MAXV_DEFAULT)).toBe(0)
  })

  it('progresses a pose change like the in-place slerp of TalkingHead', () => {
    expect(poseProgress(200, 2000)).toBeCloseTo(0.0343, 4)
    expect(poseProgress(500, 2000)).toBeCloseTo(0.3171, 4)
    expect(poseProgress(1000, 2000)).toBeCloseTo(0.9938, 4)
    expect(poseProgress(2000, 2000)).toBe(1)
    expect(poseProgress(250, 1000)).toBeCloseTo(0.1919, 4)
    expect(poseProgress(500, 1000)).toBeCloseTo(0.9345, 4)
    const frames = simulatePoseFrames(1000, 30)
    frames.forEach((expected, frame) => {
      expect(poseProgress(frame * FRAME_MS, 1000)).toBeCloseTo(expected, 9)
    })
  })

  it('derives the same seed from the same identity and different seeds from different ones', () => {
    expect(seedFrom('avatar')).toBe(573852100)
    expect(seedFrom('avatar', 1)).toBe(seedFrom('avatar', 1))
    expect(seedFrom('avatar', 1)).not.toBe(seedFrom('avatar', 2))
  })

  it('draws a reproducible sequence from one seed', () => {
    const first = createRng(seedFrom('idle', 0))
    const second = createRng(seedFrom('idle', 0))
    const draws = Array.from({ length: 5 }, () => first())
    expect(Array.from({ length: 5 }, () => second())).toEqual(draws)
    expect(draws.every((draw) => draw >= 0 && draw < 1)).toBe(true)
    expect(gaussianRandom(createRng(7), 10, 20)).toBeGreaterThanOrEqual(10)
    expect(gaussianRandom(createRng(7), 10, 20)).toBeLessThanOrEqual(20)
  })
})

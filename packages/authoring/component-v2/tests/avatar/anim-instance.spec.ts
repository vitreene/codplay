import { describe, expect, it } from 'vitest'

import { AnimChain } from '../../src/avatar/anim/anim-chain'
import { instantiate, type AnimContext } from '../../src/avatar/anim/anim-instance'
import { fitDuration } from '../../src/avatar/anim/rescale'
import type { AnimTemplate } from '../../src/avatar/anim/anim-template'
import { createRng, seedFrom } from '../../src/avatar/time/prng'

/** Builds an instantiation context with the baselines the tests need. */
function context(seed: number, overrides: Partial<AnimContext> = {}): AnimContext {
  return {
    startMs: 0,
    state: 'idle',
    view: 'full',
    baselineAt: (morph) => (morph === 'mouthSmile' ? 0.2 : morph.startsWith('eyeLook') ? null : undefined),
    rng: createRng(seed),
    ...overrides,
  }
}

describe('animation instantiation', () => {
  it('adds the morph baseline to each keyframe value and starts from the current value', () => {
    const instance = instantiate({ dt: [300, 2000], vs: { mouthSmile: [0.3, 0.3] } }, context(1))

    expect(instance.ts).toEqual([0, 300, 2300])
    expect(instance.vs.mouthSmile![0]).toBeNull()
    expect(instance.vs.mouthSmile!.slice(1, 3)).toEqual([expect.closeTo(0.5, 9), expect.closeTo(0.5, 9)])
  })

  it('splits eye rotation into two opposed morphs', () => {
    const instance = instantiate({ dt: [200], vs: { eyesRotateY: [0.5] } }, context(1))

    expect(instance.vs.eyeLookOutLeft).toEqual([null, 0.5, 0.5])
    expect(instance.vs.eyeLookInLeft).toEqual([null, 0, 0])
    expect(instance.vs.eyeLookInRight).toEqual([null, 0.5, 0.5])
    expect(instance.vs.eyeLookOutRight).toEqual([null, 0, 0])
  })

  it('draws the same animation from the same seed and other alternatives from other seeds', () => {
    const template: AnimTemplate = {
      alt: [
        { p: 0.5, vs: { mouthSmile: [1] }, dt: [100] },
        { vs: { browInnerUp: [1] }, dt: [100] },
      ],
    }
    const channelOf = (seed: number): string => Object.keys(instantiate(template, context(seed)).vs)[0]!
    const channels = Array.from({ length: 20 }, (_, seed) => channelOf(seedFrom('alt', seed)))

    expect(channelOf(seedFrom('alt', 3))).toBe(channelOf(seedFrom('alt', 3)))
    expect(new Set(channels)).toEqual(new Set(['mouthSmile', 'browInnerUp']))
  })

  it('follows the variant of the current state', () => {
    const template: AnimTemplate = {
      variants: {
        idle: { dt: [100], vs: { browInnerUp: [1] } },
        speaking: { dt: [100], vs: { mouthSmile: [1] } },
      },
    }

    expect(Object.keys(instantiate(template, context(1)).vs)).toEqual(['browInnerUp'])
    expect(Object.keys(instantiate(template, context(1, { state: 'speaking' })).vs)).toEqual(['mouthSmile'])
  })
})

describe('animation duration fitting', () => {
  const instance = instantiate({ dt: [300, 2000], vs: { mouthSmile: [1, 1] } }, context(1, { baselineAt: () => 0 }))

  it('gives the added time to the segments named by rescale', () => {
    expect(fitDuration(instance, 4000, [0, 1]).ts).toEqual([0, 300, 4000])
  })

  it('shares the added time in proportion to the segments without rescale', () => {
    const ts = fitDuration(instance, 4000).ts
    expect(ts[1]).toBeCloseTo(521.74, 2)
    expect(ts[2]).toBeCloseTo(4000, 9)
  })

  it('scales every segment uniformly for a shorter duration', () => {
    expect(fitDuration(instance, 1150).ts).toEqual([0, 150, 1150])
  })
})

describe('animation loop chain', () => {
  const template: AnimTemplate = { name: 'head', delay: [0, 1000], dt: [[200, 5000]], vs: { bodyRotateY: [[-0.3, 0.3]] } }
  const contextAt = (): Omit<AnimContext, 'startMs' | 'rng'> => ({
    state: 'idle',
    view: 'full',
    baselineAt: () => undefined,
  })

  it('starts each loop where the previous one ends', () => {
    const chain = new AnimChain(template, 1000, 'avatar|head', contextAt)
    const first = chain.at(1001)
    const second = chain.at(first.ts[first.ts.length - 1]!)

    expect(second).not.toBe(first)
    expect(second.ts[0]).toBeGreaterThanOrEqual(first.ts[first.ts.length - 1]!)
  })

  it('gives the same instance at a time whatever the order of the questions', () => {
    const forward = new AnimChain(template, 0, 'avatar|head', contextAt)
    const backward = new AnimChain(template, 0, 'avatar|head', contextAt)
    const late = forward.at(60_000)
    forward.at(100)

    expect(backward.at(100).ts).toEqual(forward.at(100).ts)
    expect(backward.at(60_000).ts).toEqual(late.ts)
  })
})

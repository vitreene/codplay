import * as three from 'three'
import { describe, expect, it } from 'vitest'
import { AvatarController } from '../../src/avatar/controller/avatar-controller'
import type { AvatarContribution } from '../../src/avatar/controller/contribution'
import type { AvatarEnvironment } from '../../src/avatar/controller/environment'
import { AvatarRig } from '../../src/avatar/rig/avatar-rig'
import { createSyntheticRig } from './fixtures/synthetic-rig'

const environment: AvatarEnvironment = {
  cameraPosition: (out) => out.set(0.4, 1.6, 3),
  cameraRotation: (out) => out.set(-0.02, 0.07, 0, 1).normalize(),
  targetPosition: (_id, out) => out.set(0.3, 1.2, 0.8),
}

const IDLE = { blink: true, breathe: true, headDrift: true, eyes: true, posture: true, variation: true, pose: 'straight' }

const turned = new three.Quaternion().setFromAxisAngle(new three.Vector3(0, 1, 0), 0.8)
const CLIP = new three.AnimationClip('turn', 2, [
  new three.QuaternionKeyframeTrack('Spine.quaternion', [0, 2], [0, 0, 0, 1, ...turned.toArray()]),
])

/** Every kind of occurrence at once, so the scenario has something to do in each of its parts. */
const CONTRIBUTIONS: readonly AvatarContribution[] = [
  {
    persoId: 'mood',
    mood: [{ at: 700, name: 'happy' }, { at: 5200, name: 'neutral', durationMs: 800 }],
  },
  {
    persoId: 'expression',
    expressions: [
      { at: 1200, key: 'a', name: 'nod_yes' },
      { at: 3400, key: 'b', name: 'bow', durationMs: 2500, released: 4300 },
    ],
  },
  {
    persoId: 'gesture',
    gestures: [
      { at: 2000, key: 'a', name: 'handup', mirror: false, durationMs: 1500 },
      { at: 4600, key: 'b', name: 'wave_right', mirror: false },
    ],
    talkingHands: [{ at: 0, enabled: true }],
    reaches: [
      { at: 5000, targetId: 'ball', hand: 'right', durationMs: 900 },
      { at: 7000, targetId: null, hand: 'right', durationMs: 900 },
    ],
  },
  {
    persoId: 'motion',
    motions: [
      { at: 2600, kind: 'posture', name: 'side' },
      { at: 3300, kind: 'release', durationMs: 700 },
      { at: 5600, kind: 'clip', name: 'turn', loop: true },
      { at: 6900, kind: 'release' },
    ],
  },
  {
    persoId: 'gaze',
    gaze: [{ at: 4500, mode: 'camera', durationMs: 600 }, { at: 6000, mode: 'target', targetId: 'ball' }],
  },
  {
    persoId: 'lips',
    visemes: [
      { at: 800, viseme: 'aa', durationMs: 150, weight: 1 },
      { at: 1000, viseme: 'PP', durationMs: 120, weight: 0.8 },
      { at: 1300, viseme: 'aa', durationMs: 200, weight: 1 },
      { at: 3000, viseme: 'aa', durationMs: 200, weight: 1 },
    ],
  },
  { persoId: 'idle', idle: IDLE },
]

/** Everything the controller writes into the model, as one list of numbers. */
function snapshot(rig: AvatarRig): number[] {
  const numbers: number[] = []
  rig.scene.traverse((node) => {
    numbers.push(...node.position.toArray(), ...node.quaternion.toArray(), ...node.scale.toArray())
    const mesh = node as three.Mesh
    if (mesh.morphTargetInfluences !== undefined) numbers.push(...mesh.morphTargetInfluences)
  })
  return numbers
}

/** A fresh avatar, sampled at each of `times` in turn; returns what it holds after the last. */
function play(times: readonly number[]): number[] {
  const rig = new AvatarRig(three, createSyntheticRig(), { morphPrefix: 'Wolf3D_Head_' })
  const controller = new AvatarController({
    three,
    rig,
    clips: new Map([['turn', CLIP]]),
    environment,
    seedKey: 'avatar',
    mood: 'neutral',
  })
  for (const contribution of CONTRIBUTIONS) controller.contribute(contribution)
  for (const time of times) controller.sample(time)
  return snapshot(rig)
}

/** The times a player visits on its way to `target` with a step of `stepMs`, ending on `target`. */
function steps(target: number, stepMs: number): number[] {
  const times: number[] = []
  for (let time = 0; time < target; time += stepMs) times.push(time)
  return [...times, target]
}

function expectSame(actual: readonly number[], expected: readonly number[]): void {
  expect(actual).toHaveLength(expected.length)
  actual.forEach((value, index) => expect(Math.abs(value - expected[index]!)).toBeLessThan(1e-9))
}

describe('Play = Seek', () => {
  for (const target of [0, 517, 1333, 2950, 6100]) {
    describe(`at ${target} ms`, () => {
      const direct = play([target])

      for (const fps of [20, 33, 67, 133]) {
        it(`reaches the same state by steps of 1000/${fps} ms`, () => {
          expectSame(play(steps(target, 1000 / fps)), direct)
        })
      }

      it('reaches the same state after a jump to 8000 ms and back', () => {
        expectSame(play([8000, target]), direct)
      })
    })
  }

  it('moves the avatar in each part of the scenario', () => {
    const rest = play([0])
    for (const target of [1333, 2950, 4400, 5900, 6100]) {
      const state = play([target])
      expect(state.some((value, index) => Math.abs(value - rest[index]!) > 1e-3)).toBe(true)
    }
  })
})

describe('contributions known so far', () => {
  /** A catalogue gesture whose hand frames draw random values, with speech going on around it. */
  const speech = (until: number): AvatarContribution => ({
    persoId: 'lips',
    visemes: Array.from({ length: Math.floor((until - 300) / 150) }, (_, index) => ({ at: 300 + index * 150, viseme: index % 2 === 0 ? 'aa' : 'PP', durationMs: 120, weight: 1 })),
  })
  const scene = (until: number): readonly AvatarContribution[] => [
    { persoId: 'idle', idle: IDLE },
    { persoId: 'gesture', gestures: [{ at: 1000, key: 'wave', name: 'wave_right', mirror: false, durationMs: 2200 }] },
    speech(until),
  ]

  /** A fresh avatar given `contributions`, sampled at `timeMs`. */
  function stateAt(contributions: readonly AvatarContribution[], timeMs: number): number[] {
    const rig = new AvatarRig(three, createSyntheticRig(), { morphPrefix: 'Wolf3D_Head_' })
    const controller = new AvatarController({ three, rig, clips: new Map(), environment, seedKey: 'avatar', mood: 'neutral' })
    for (const contribution of contributions) controller.contribute(contribution)
    controller.sample(timeMs)
    return snapshot(rig)
  }

  it('keeps the past when a later occurrence arrives, as actions do while a scene plays', () => {
    for (const time of [1400, 2000, 2600]) {
      expectSame(stateAt(scene(time + 800), time), stateAt(scene(time + 200), time))
    }
  })
})

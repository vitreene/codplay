/**
 * Talking hands (TalkingHead `speakWithHands`, l. 4188-4250): at the start of
 * a speech the arms move to a random pose and come back. The pose is worked
 * out by inverse kinematics from the template pose, so it depends only on the
 * seed and the stance at that moment; the moves are two `moveto` keyframes of
 * an animation of the queue.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { Quaternion } from 'three'
import type { ThreeRuntime } from '../../threejs/core'
import { TALKING_HANDS_PROBABILITY } from '../config/avatar-config'
import { IK_TALK } from '../data/th-ik'
import type { Hand } from '../data/th-ik'
import type { AnimInstance } from '../anim/anim-instance'
import { createRng, gaussianRandom } from '../time/prng'
import type { IkSolver } from './ik-solver'
import type { PoseTimeline } from './pose-timeline'

/** The arm bones the moves carry, and the hands that turn with them. */
const ARM_KEYS = ['LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm'] as const
const HAND_KEYS = ['LeftHand', 'RightHand'] as const

/** How far the hand targets are from the shoulder, as ranges per axis (l. 4203-4215). */
const TARGET_RANGES: Readonly<Record<Hand, readonly (readonly [number, number])[]>> = {
  left: [[0, 0.5], [-0.8, -0.2], [0, 0.5]],
  right: [[-0.5, 0], [-0.8, -0.2], [0, 0.5]],
}

/** What the first move waits, in ms: `[base, spread]` (l. 4231, 4247). */
const FIRST_WAIT = [100, 500] as const
const RETURN_WAIT = [1000, 500] as const

/** Durations TalkingHead writes into the moves (l. 4233, 4242); `moveto` itself ignores them and takes 2000 ms. */
const FIRST_DURATION_MS = 1000
const RETURN_DURATION_MS = 2000

/** A move of the animation: the properties it sets (`null` lets one go back to the template). */
export type HandsMove = Readonly<{ duration: number; props: Readonly<Record<string, Quaternion | null>> }>

/**
 * The animation that moves the hands of a speech starting at `at`, or
 * `undefined` when the draw says the hands stay still. The caller has already
 * checked that the body is standing and holds no gesture.
 */
export function talkingHandsInstance(
  three: ThreeRuntime,
  ik: IkSolver,
  pose: PoseTimeline,
  at: number,
  seed: number,
  probability: number = TALKING_HANDS_PROBABILITY,
): AnimInstance | undefined {
  const rng = createRng(seed)
  if (rng() > probability) return undefined

  const valueOf = (key: string): Quaternion | undefined => (pose.has(key) ? (pose.templateProp(key, at) as Quaternion) : undefined)
  const linkStart = (key: string): Quaternion => pose.templateProp(key, at) as Quaternion
  const shoulder = new three.Vector3()
  const target = new three.Vector3()
  const solutions = (['left', 'right'] as const).map((hand) => {
    const [x, y, z] = TARGET_RANGES[hand].map(([low, high]) => gaussianRandom(rng, low, high))
    const arm = IK_TALK[hand]
    ik.shoulderPosition(arm, valueOf, shoulder)
    return ik.solve(arm, valueOf, target.set(shoulder.x + x!, shoulder.y + y!, shoulder.z + z!), linkStart)
  })

  const wait = FIRST_WAIT[0] + Math.round(rng() * FIRST_WAIT[1])
  const euler = new three.Euler()
  const leftHand = new three.Quaternion().setFromEuler(euler.set(0, -1 - rng(), 0))
  const rightHand = new three.Quaternion().setFromEuler(euler.set(0, 1 + rng(), 0))
  const back = RETURN_WAIT[0] + Math.round(rng() * RETURN_WAIT[1])

  const first: Record<string, Quaternion | null> = { 'LeftHand.quaternion': leftHand, 'RightHand.quaternion': rightHand }
  for (const key of ARM_KEYS) {
    first[`${key}.quaternion`] = solutions.find((solution) => solution.has(`${key}.quaternion`))!.get(`${key}.quaternion`)!
  }
  const release: Record<string, Quaternion | null> = {}
  for (const key of [...ARM_KEYS, ...HAND_KEYS]) release[`${key}.quaternion`] = null
  const moves: readonly HandsMove[] = [
    { duration: FIRST_DURATION_MS, props: first },
    { duration: RETURN_DURATION_MS, props: release },
  ]
  return {
    template: { name: 'talkinghands' },
    ts: [at, at + wait, at + wait + back],
    vs: { moveto: [null, moves[0]!, moves[1]!, moves[1]!] },
  }
}

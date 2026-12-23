import * as three from 'three'
import { describe, expect, it } from 'vitest'
import { AvatarController } from '../../src/avatar/controller/avatar-controller'
import { ClipRun } from '../../src/avatar/controller/clip-run'
import { overlayWeight } from '../../src/avatar/controller/scenario'
import type { AvatarContribution } from '../../src/avatar/controller/contribution'
import type { AvatarEnvironment } from '../../src/avatar/controller/environment'
import { AvatarRig } from '../../src/avatar/rig/avatar-rig'
import { createSyntheticRig } from './fixtures/synthetic-rig'

const environment: AvatarEnvironment = {
  cameraPosition: (out) => out.set(0, 1.6, 3),
  cameraRotation: (out) => out.identity(),
  targetPosition: () => null,
}

const QUIET = { blink: false, breathe: false, headDrift: false, eyes: false, posture: false, variation: false, pose: 'straight' }

/** A controller on the synthetic rig. */
function setup(clips: ReadonlyMap<string, three.AnimationClip> = new Map(), around: AvatarEnvironment = environment, morphs: readonly string[] = []) {
  const rig = new AvatarRig(three, createSyntheticRig(morphs), { morphPrefix: 'Wolf3D_Head_' })
  const controller = new AvatarController({ three, rig, clips, environment: around, seedKey: 'test', mood: 'neutral' })
  const influence = (name: string): number => {
    let found = 0
    rig.scene.traverse((node) => {
      const mesh = node as three.Mesh
      const index = mesh.morphTargetDictionary?.[name]
      if (index !== undefined) found = mesh.morphTargetInfluences![index]!
    })
    return found
  }
  const rotation = (bone: string): three.Quaternion => rig.bone(bone).quaternion.clone()
  return { rig, controller, influence, rotation }
}

function contribute(controller: AvatarController, partial: Omit<AvatarContribution, 'persoId'>): void {
  controller.contribute({ persoId: 'perso', ...partial })
}

describe('AvatarController morphs', () => {
  it('shapes a viseme as the envelope TalkingHead draws', () => {
    const { controller, influence } = setup()
    contribute(controller, { idle: QUIET, visemes: [{ at: 1000, viseme: 'aa', durationMs: 300, weight: 1 }] })
    controller.sample(975)
    expect(influence('viseme_aa')).toBeCloseTo(0.3, 3)
    controller.sample(1150)
    expect(influence('viseme_aa')).toBeCloseTo(0.6, 6)
    controller.sample(1450)
    expect(influence('viseme_aa')).toBeCloseTo(0, 6)
  })

  it('eases the baseline of a new mood, and holds it once settled', () => {
    const { controller, influence } = setup()
    contribute(controller, { idle: QUIET, mood: [{ at: 0, name: 'happy' }] })
    controller.sample(300)
    expect(influence('mouthSmileLeft')).toBeCloseTo(0.8 * 0.2 * 0.3935, 3)
    controller.sample(1100)
    expect(influence('mouthSmileLeft')).toBeCloseTo(0.8 * 0.2, 6)
  })

  it('lets a looping animation beat the baseline of the mood', () => {
    const { controller, rig } = setup()
    contribute(controller, { idle: { ...QUIET, headDrift: true } })
    const rest = rig.bone('Spine1').quaternion.clone()
    let moved = false
    for (let time = 0; time < 8000; time += 250) {
      controller.sample(time)
      moved ||= !rig.bone('Spine1').quaternion.equals(rest)
    }
    expect(moved).toBe(true)
  })
})

describe('AvatarController pose', () => {
  it('holds a hand gesture, then lets it go', () => {
    const { controller, rotation } = setup()
    contribute(controller, { idle: QUIET, gestures: [{ at: 500, key: 'g', name: 'handup', mirror: false }] })
    controller.sample(0)
    const rest = rotation('LeftArm')
    controller.sample(1500)
    const raised = rotation('LeftArm')
    expect(raised.angleTo(rest)).toBeGreaterThan(0.1)
    controller.sample(3400)
    expect(rotation('LeftArm').angleTo(raised)).toBeLessThan(1e-9)
    controller.sample(4600)
    expect(rotation('LeftArm').angleTo(rest)).toBeLessThan(1e-9)
  })

  it('blends a clip in over half a second', () => {
    const turned = new three.Quaternion().setFromAxisAngle(new three.Vector3(0, 0, 1), 1)
    const track = new three.QuaternionKeyframeTrack('LeftArm.quaternion', [0, 1], [...turned.toArray(), ...turned.toArray()])
    const clips = new Map([['pose', new three.AnimationClip('pose', 1, [track])]])
    const plain = setup()
    const withClip = setup(clips)
    const rest = { idle: QUIET }
    contribute(plain.controller, rest)
    contribute(withClip.controller, { ...rest, motions: [{ at: 1000, kind: 'clip', name: 'pose', loop: true }] })
    plain.controller.sample(1250)
    withClip.controller.sample(1250)
    const expected = plain.rotation('LeftArm').slerp(turned, 0.5)
    expect(withClip.rotation('LeftArm').angleTo(expected)).toBeLessThan(1e-3)
  })
})

describe('AvatarController gaze', () => {
  /** The head of an avatar that looks at a camera placed and turned as given, once the look holds. */
  function headLookingAt(position: readonly [number, number, number], pitch: number): three.Quaternion {
    const turn = new three.Quaternion().setFromAxisAngle(new three.Vector3(1, 0, 0), pitch)
    const { controller, rotation } = setup(new Map(), {
      cameraPosition: (out) => out.set(...position),
      cameraRotation: (out) => out.copy(turn),
      targetPosition: () => null,
    })
    contribute(controller, { idle: QUIET, gaze: [{ at: 0, mode: 'camera' }] })
    controller.sample(1500)
    return rotation('Head')
  }

  it('looks at the camera from its rotation, as TalkingHead does without a perso to speak to', () => {
    const level = headLookingAt([0, 1.6, 3], 0)
    expect(headLookingAt([0, 0.4, 5], 0).angleTo(level)).toBeLessThan(1e-9)
    expect(headLookingAt([0, 1.6, 3], -0.2).angleTo(level)).toBeGreaterThan(0.01)
  })

  it('keeps eye contact from the head as written, the turn of the look included (l. 2642)', () => {
    const { controller, influence, rotation } = setup(new Map(), environment, ['eyeLookDownLeft', 'eyeLookUpLeft'])
    contribute(controller, { idle: QUIET, gaze: [{ at: 0, mode: 'camera' }] })
    controller.sample(1500)
    const pitch = new three.Euler().setFromQuaternion(rotation('Head')).x
    const eyes = Math.max(-0.9, Math.min(0.9, 2 * pitch - 0.5))
    expect(influence('eyeLookDownLeft')).toBeCloseTo(eyes < 0 ? -eyes : 0, 6)
    expect(influence('eyeLookUpLeft')).toBeCloseTo(eyes < 0 ? 0 : eyes, 6)
  })
})

describe('ClipRun release', () => {
  const run = new ClipRun('walk', 0, 0.5, true)
  run.endAt = 1000
  run.releaseMs = 2000
  const played = (timeMs: number): number => run.clipMs(timeMs, 1e9)

  it('keeps playing after its release, slowing evenly to a stop', () => {
    expect(played(1000)).toBeCloseTo(500, 9)
    expect(played(1001) - played(1000)).toBeCloseTo(0.5, 3)
    expect(played(2000) - played(1999)).toBeCloseTo(0.25, 3)
    expect(played(3000)).toBeCloseTo(500 + 500, 9)
    expect(played(3500)).toBe(played(3000))
  })

  it('fades out over the release, then stops driving the pose', () => {
    expect(run.weight(1000)).toBe(1)
    expect(run.weight(2000)).toBeGreaterThan(0)
    expect(run.weight(2000)).toBeLessThan(1)
    expect(run.weight(3000)).toBe(0)
    expect(run.activeAt(2999)).toBe(true)
    expect(run.activeAt(3000)).toBe(false)
  })
})

describe('overlay release', () => {
  const overlay = { bones: {}, delay: 0, duration: 3000 }

  it('fades a released overlay out over 300 ms instead of cutting it', () => {
    const run = { overlay, at: 1000, released: 2000 }
    expect(overlayWeight(run, 999)).toBe(0)
    expect(overlayWeight(run, 2000)).toBe(1)
    expect(overlayWeight(run, 2150)).toBeCloseTo(0.5, 9)
    expect(overlayWeight(run, 2300)).toBe(0)
    expect(overlayWeight({ overlay, at: 1000 }, 5000)).toBe(1)
  })
})

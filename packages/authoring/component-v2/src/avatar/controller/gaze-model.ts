/**
 * Where the avatar looks. A look is the `lookat` animation of TalkingHead
 * (`lookAtCamera`, `lookAhead`, l. 3895-4046): the head and eyes turn toward a
 * point over `moveMs`, hold there, then let go. TalkingHead works the point out
 * once, at the call; here it is worked out again at every sample from the
 * current camera or perso position (plan, deviation 3), so a Seek lands where
 * Play would have.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { ThreeRuntime } from '../../threejs/core'
import {
  LOOK_BODY_X_DIVISOR,
  LOOK_BODY_Y_DIVISOR,
  LOOK_CAMERA_ROTATION_LIMIT,
  LOOK_EYES_X_GAIN,
  LOOK_EYES_X_OFFSET,
  LOOK_EYES_Y_GAIN,
  LOOK_SPLIT_RANGE,
  LOOK_X_OFFSET,
  LOOK_X_RANGE,
  LOOK_Y_RANGE,
} from '../config/avatar-config'
import type { AnimContext, AnimInstance } from '../anim/anim-instance'
import { instantiate } from '../anim/anim-instance'
import type { AnimTemplate } from '../anim/anim-template'
import type { AvatarRig, PoseValue } from '../rig/avatar-rig'
import { createRng, seedFrom } from '../time/prng'
import type { AvatarEnvironment } from './environment'
import type { PoseTimeline } from './pose-timeline'

/** What the avatar looks at. */
export type LookMode = 'camera' | 'target' | 'ahead'

/** One look. */
export type LookSpec = Readonly<{
  at: number
  /** Time the head and eyes take to turn, in ms. */
  moveMs: number
  /** Time the look holds once turned, in ms; infinite for a look an author asked for. */
  holdMs: number
  mode: LookMode
  /** The perso looked at, in `target` mode. */
  targetId?: string
  /** Whether the eyes keep meeting the camera once the head has turned. */
  contact: boolean
  seed: number
}>

/** The `bodyRotate` values of a look, before the random split between head and eyes. */
export type LookDirection = Readonly<{ rotx: number; roty: number }>

const NO_TURN: LookDirection = { rotx: 0, roty: 0 }

function clamp(value: number, [low, high]: readonly [number, number]): number {
  return Math.min(high, Math.max(low, value))
}

/** The pose properties TalkingHead multiplies to know where the head points. */
const HEAD_CHAIN = ['Hips.quaternion', 'Spine.quaternion', 'Spine1.quaternion', 'Spine2.quaternion', 'Neck.quaternion', 'Head.quaternion'] as const

/** The middle of a range: where TalkingHead's `convertRange` puts a point that is already looked at. */
function middle([low, high]: readonly [number, number]): number {
  return (low + high) / 2
}

/** Works out the `bodyRotate` values that turn the avatar toward its target. */
export class GazeModel {
  private readonly rig: AvatarRig
  private readonly environment: AvatarEnvironment
  private readonly pose: PoseTimeline
  private readonly matrix: Matrix4
  private readonly target: Vector3
  private readonly eyes: Vector3
  private readonly other: Vector3
  private readonly head: Quaternion
  private readonly delta: Quaternion
  private readonly euler: Euler
  private readonly scratchRotation: Quaternion
  private readonly scratchVector: Vector3

  /** Reads the pose the body heads to from `pose`, the scene from `environment`. */
  constructor(three: ThreeRuntime, rig: AvatarRig, environment: AvatarEnvironment, pose: PoseTimeline) {
    this.rig = rig
    this.environment = environment
    this.pose = pose
    this.matrix = new three.Matrix4()
    this.target = new three.Vector3()
    this.eyes = new three.Vector3()
    this.other = new three.Vector3()
    this.head = new three.Quaternion()
    this.delta = new three.Quaternion()
    this.euler = new three.Euler()
    this.scratchRotation = new three.Quaternion()
    this.scratchVector = new three.Vector3()
  }

  /**
   * The turn a look needs at `timeMs`; no turn for `ahead`, or when its target
   * has no position. A look at the camera is TalkingHead's `lookAt(null, null)`
   * (l. 4051-4091): it undoes the head's own turn and follows the camera's
   * rotation. A look at a perso is its `speakTo` branch (l. 3975-4010): it
   * aims at the perso from the eyes.
   */
  direction(look: LookSpec, timeMs: number): LookDirection {
    if (look.mode === 'ahead') return NO_TURN
    this.rig.scene.updateWorldMatrix(true, false)
    this.headRotation(timeMs)
    return look.mode === 'camera' ? this.towardCamera() : this.towardPerso(look.targetId!, timeMs)
  }

  /**
   * The rotation the head is heading to at `timeMs`, into `head`: the
   * avatar's placement times the pose values from the hips to the head, as
   * TalkingHead multiplies its `poseTarget` props (l. 3979-3985, 4071-4077).
   * The rest rotations and retarget offsets of the model stay out of it.
   */
  private headRotation(timeMs: number): void {
    this.rig.scene.getWorldQuaternion(this.head)
    for (const key of HEAD_CHAIN) {
      const value = this.targetPose(key, timeMs)
      if (value !== undefined) this.head.multiply(value as Quaternion)
    }
  }

  /** TalkingHead `lookAt(null, null)`: the middle of each range, less the head's turn, plus the camera's rotation. */
  private towardCamera(): LookDirection {
    if (this.environment.cameraRotation(this.delta) === null) return NO_TURN
    this.euler.setFromQuaternion(this.delta, 'XYZ')
    const cameraX = clamp(this.euler.x, [-LOOK_CAMERA_ROTATION_LIMIT, LOOK_CAMERA_ROTATION_LIMIT])
    const cameraY = clamp(this.euler.y, [-LOOK_CAMERA_ROTATION_LIMIT, LOOK_CAMERA_ROTATION_LIMIT])
    this.euler.setFromQuaternion(this.head, 'XYZ')
    return {
      rotx: clamp(middle(LOOK_X_RANGE) - this.euler.x / LOOK_BODY_X_DIVISOR + cameraX, LOOK_X_RANGE),
      roty: clamp(middle(LOOK_Y_RANGE) - this.euler.y / LOOK_BODY_Y_DIVISOR + cameraY, LOOK_Y_RANGE),
    }
  }

  /** TalkingHead's `speakTo` branch: the turn from the head's rotation to the direction from the eyes to the perso. */
  private towardPerso(persoId: string, timeMs: number): LookDirection {
    if (this.environment.targetPosition(persoId, this.target) === null) return NO_TURN
    const valueOf = (key: string): PoseValue | undefined => this.targetPose(key, timeMs)
    this.eyes.setFromMatrixPosition(this.rig.boneMatrix('LeftEye', valueOf, this.matrix))
    this.other.setFromMatrixPosition(this.rig.boneMatrix('RightEye', valueOf, this.matrix))
    this.eyes.add(this.other).multiplyScalar(0.5).applyMatrix4(this.rig.scene.matrixWorld)
    this.other.subVectors(this.target, this.eyes).normalize()
    this.euler.set(Math.asin(-this.other.y), Math.atan2(this.other.x, this.other.z), 0, 'YXZ')
    this.delta.setFromEuler(this.euler).multiply(this.head.invert())
    this.euler.setFromQuaternion(this.delta, 'YXZ')
    return {
      rotx: clamp(this.euler.x / LOOK_BODY_X_DIVISOR + LOOK_X_OFFSET, LOOK_X_RANGE),
      roty: clamp(this.euler.y / LOOK_BODY_Y_DIVISOR, LOOK_Y_RANGE),
    }
  }

  /** The value a pose property is heading to at `timeMs`, if the pose has it. */
  private targetPose(key: string, timeMs: number): PoseValue | undefined {
    if (!this.pose.has(key)) return undefined
    const out = key.endsWith('.quaternion') ? this.scratchRotation : this.scratchVector
    this.pose.targetAt(key, timeMs, out)
    return out
  }
}

/** The `lookat` animation of a look that turns by `direction`; its keyframes run `at`, `at + moveMs`, `at + moveMs + holdMs`. */
export function lookInstance(look: LookSpec, direction: LookDirection, context: Omit<AnimContext, 'startMs' | 'rng'>): AnimInstance {
  const split = createRng(look.seed)
  const dx = (split() - 0.5) * LOOK_SPLIT_RANGE
  const dy = (split() - 0.5) * LOOK_SPLIT_RANGE
  const template: AnimTemplate = {
    name: 'lookat',
    dt: [look.moveMs, look.holdMs],
    vs: {
      bodyRotateX: [direction.rotx + dx],
      bodyRotateY: [direction.roty + dy],
      eyesRotateX: [LOOK_EYES_X_GAIN * dx + LOOK_EYES_X_OFFSET],
      eyesRotateY: [LOOK_EYES_Y_GAIN * dy],
      browInnerUp: [[0, 0.7]],
      mouthLeft: [[0, 0.7]],
      mouthRight: [[0, 0.7]],
      eyeContact: [look.contact ? 1 : 0],
      headMove: [0],
    },
  }
  return instantiate(template, { ...context, startMs: look.at, rng: createRng(seedFrom('look', look.seed)) })
}

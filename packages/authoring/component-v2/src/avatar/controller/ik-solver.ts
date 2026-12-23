/**
 * Cyclic coordinate descent inverse kinematics on the arm chains of the rig's
 * IK skeleton (TalkingHead `ikSolve`, l. 4731-4820, itself adapted from the
 * three.js CCDIKSolver). Every solve starts again from the template pose of the
 * links and from the shoulder frame it is given, so a result depends on its
 * inputs only and not on any earlier solve.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import type { ThreeRuntime } from '../../threejs/core'
import type { IkArm } from '../data/th-ik'
import type { AvatarRig } from '../rig/avatar-rig'

/** Rotation of the links of one arm, by pose property key (`LeftArm.quaternion`). */
export type IkSolution = Map<string, Quaternion>

/** Solves arms on one rig. */
export class IkSolver {
  private readonly rig: AvatarRig
  private readonly shoulder: Matrix4
  private readonly effectorPos: Vector3
  private readonly effectorVec: Vector3
  private readonly targetVec: Vector3
  private readonly linkPos: Vector3
  private readonly linkScale: Vector3
  private readonly invLinkQ: Quaternion
  private readonly axis: Vector3
  private readonly step: Quaternion
  private readonly vector: Vector3
  private readonly low: Vector3
  private readonly high: Vector3

  /** Works on the IK skeleton of `rig`. */
  constructor(three: ThreeRuntime, rig: AvatarRig) {
    this.rig = rig
    this.shoulder = new three.Matrix4()
    this.effectorPos = new three.Vector3()
    this.effectorVec = new three.Vector3()
    this.targetVec = new three.Vector3()
    this.linkPos = new three.Vector3()
    this.linkScale = new three.Vector3()
    this.invLinkQ = new three.Quaternion()
    this.axis = new three.Vector3()
    this.step = new three.Quaternion()
    this.vector = new three.Vector3()
    this.low = new three.Vector3()
    this.high = new three.Vector3()
  }

  /**
   * The position of the shoulder of `arm` in the model's frame, for the pose
   * `valueOf` gives (the pose the body heads to, not the one it shows).
   */
  shoulderPosition(arm: IkArm, valueOf: Parameters<AvatarRig['boneMatrix']>[1], out: Vector3): Vector3 {
    return out.setFromMatrixPosition(this.rig.boneMatrix(arm.root, valueOf, this.shoulder))
  }

  /**
   * Rotations of the links that bring the effector to `target` (model frame).
   * With a `null` target the links stay at their template. `linkStart` gives the
   * template rotation of a link by property key.
   */
  solve(arm: IkArm, valueOf: Parameters<AvatarRig['boneMatrix']>[1], target: Vector3 | null, linkStart: (key: string) => Quaternion): IkSolution {
    const { bones, root } = this.rig.ik
    const rootBone = bones.get(arm.root)!
    const effector = bones.get(arm.effector)!
    this.rig.boneMatrix(arm.root, valueOf, this.shoulder)
    this.shoulder.decompose(rootBone.position, rootBone.quaternion, this.linkScale)
    const links = arm.links.map((link) => ({ link, bone: bones.get(link.link)! }))
    for (const { link, bone } of links) bone.quaternion.copy(linkStart(`${link.link}.quaternion`))
    root.updateMatrixWorld(true)

    if (target !== null) {
      for (let iteration = 0; iteration < arm.iterations; iteration += 1) {
        let rotated = false
        for (const { link, bone } of links) rotated = this.rotateLink(link, bone, effector, target) || rotated
        if (!rotated) break
      }
    }
    return new Map(links.map(({ link, bone }) => [`${link.link}.quaternion`, bone.quaternion.clone()]))
  }

  /** One CCD step on one link; returns whether it turned. */
  private rotateLink(link: IkArm['links'][number], bone: Object3D, effector: Object3D, target: Vector3): boolean {
    bone.matrixWorld.decompose(this.linkPos, this.invLinkQ, this.linkScale)
    this.invLinkQ.invert()
    this.effectorPos.setFromMatrixPosition(effector.matrixWorld)
    this.effectorVec.subVectors(this.effectorPos, this.linkPos).applyQuaternion(this.invLinkQ).normalize()
    this.targetVec.subVectors(target, this.linkPos).applyQuaternion(this.invLinkQ).normalize()
    let angle = Math.acos(Math.max(-1, Math.min(1, this.targetVec.dot(this.effectorVec))))
    if (angle < 1e-5) return false
    if (link.maxAngle !== undefined && angle > link.maxAngle) angle = link.maxAngle
    this.axis.crossVectors(this.effectorVec, this.targetVec).normalize()
    bone.quaternion.multiply(this.step.setFromAxisAngle(this.axis, angle))
    this.clamp(link, bone)
    bone.updateMatrixWorld(true)
    return true
  }

  /** Keeps the rotation of a link inside its limits. */
  private clamp(link: IkArm['links'][number], bone: Object3D): void {
    this.low.set(link.minx ?? -Infinity, link.miny ?? -Infinity, link.minz ?? -Infinity)
    this.high.set(link.maxx ?? Infinity, link.maxy ?? Infinity, link.maxz ?? Infinity)
    this.vector.setFromEuler(bone.rotation).clamp(this.low, this.high)
    bone.rotation.setFromVector3(this.vector)
  }
}

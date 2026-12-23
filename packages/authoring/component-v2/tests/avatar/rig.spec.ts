import * as three from 'three'
import { describe, expect, it } from 'vitest'
import { AvatarRig } from '../../src/avatar/rig/avatar-rig'
import { computeVirtualMorphDeltas } from '../../src/avatar/rig/virtual-morph-deltas'
import { createSyntheticRig } from './fixtures/synthetic-rig'

describe('virtual morph deltas', () => {
  it('spreads bodyRotateY over spine, hips and legs', () => {
    const deltas = computeVirtualMorphDeltas({ bodyRotateY: 0.4 })
    expect(deltas.get('Spine1.quaternion')?.y).toBeCloseTo(0.2, 12)
    expect(deltas.get('Spine.quaternion')?.y).toBeCloseTo(0.2, 12)
    expect(deltas.get('Hips.quaternion')?.y).toBeCloseTo(0.1, 12)
    expect(deltas.get('LeftUpLeg.quaternion')?.y).toBeCloseTo(0.2, 12)
    expect(deltas.get('RightLeg.quaternion')?.y).toBeCloseTo(0.1, 12)
    expect(deltas.get('Head.quaternion')?.y).toBeCloseTo(0.4, 12)
  })

  it('adds the head rotation to the body rotation and leaves the neck alone', () => {
    const deltas = computeVirtualMorphDeltas({ headRotateX: 0.1, bodyRotateX: 0.24 })
    expect(deltas.get('Head.quaternion')?.x).toBeCloseTo(0.34, 12)
    expect(deltas.get('Spine1.quaternion')?.x).toBeCloseTo(0.12, 12)
    expect(deltas.has('Neck.quaternion')).toBe(false)
  })

  it('folds a fist: thumb sideways, fingers by 1, 1.5 and 1.5 times the value', () => {
    const deltas = computeVirtualMorphDeltas({ handFistLeft: 1, handFistRight: 0.5 })
    expect(deltas.get('LeftHandThumb2.quaternion')?.z).toBe(-1)
    expect(deltas.get('RightHandThumb2.quaternion')?.z).toBe(0.5)
    expect(deltas.get('LeftHandIndex1.quaternion')?.x).toBe(1)
    expect(deltas.get('LeftHandIndex3.quaternion')?.x).toBe(1.5)
  })

  it('swells the chest and shrinks neck and arms to compensate', () => {
    const deltas = computeVirtualMorphDeltas({ chestInhale: 0.5 })
    expect(deltas.get('Spine1.scale')?.x).toBeCloseTo(0.025, 12)
    expect(deltas.get('Spine1.scale')?.y).toBeCloseTo(0.0125, 12)
    expect(deltas.get('Spine1.scale')?.z).toBeCloseTo(0.075, 12)
    expect(deltas.get('Neck.scale')?.x).toBeCloseTo(1 / 1.025 - 1, 12)
    expect(deltas.get('LeftArm.scale')?.z).toBeCloseTo(1 / 1.075 - 1, 12)
  })

  it('returns nothing for zero values', () => {
    expect(computeVirtualMorphDeltas({}).size).toBe(0)
  })
})

describe('AvatarRig', () => {
  const build = (): AvatarRig => new AvatarRig(three, createSyntheticRig(), { morphPrefix: 'Wolf3D_Head_' })

  it('lists the model morphs without prefix, the aliases it needs, and the virtual morphs', () => {
    const { morphNames } = build()
    expect(morphNames).toContain('eyeBlinkLeft')
    expect(morphNames).not.toContain('Wolf3D_Head_eyeBlinkLeft')
    expect(morphNames).toContain('mouthSmile')
    expect(morphNames).toContain('mouthOpen')
    expect(morphNames).toContain('eyesClosed')
    expect(morphNames).not.toContain('eyesLookUp')
    expect(morphNames).toContain('bodyRotateY')
  })

  it('writes absolute morph values and zeroes the ones it is not given', () => {
    const rig = build()
    const mesh = rig.scene.getObjectByName('Wolf3D_Head') as three.SkinnedMesh
    const slot = (name: string): number => mesh.morphTargetInfluences![mesh.morphTargetDictionary![name]!]!
    rig.writeMorphs({ mouthSmileLeft: 0.5, jawOpen: 0.2 })
    expect(slot('mouthSmileLeft')).toBe(0.5)
    rig.writeMorphs({ jawOpen: 0.1 })
    expect(slot('mouthSmileLeft')).toBe(0)
    expect(slot('jawOpen')).toBe(0.1)
  })

  it('adds an alias to the morphs it is made of', () => {
    const rig = build()
    const mesh = rig.scene.getObjectByName('Wolf3D_Head') as three.SkinnedMesh
    const slot = (name: string): number => mesh.morphTargetInfluences![mesh.morphTargetDictionary![name]!]!
    rig.writeMorphs({ mouthSmile: 1, mouthSmileLeft: 0.1, mouthOpen: 0.4, jawOpen: 0.2 })
    expect(slot('mouthSmileLeft')).toBeCloseTo(0.9, 12)
    expect(slot('mouthSmileRight')).toBeCloseTo(0.8, 12)
    expect(slot('jawOpen')).toBeCloseTo(0.4, 12)
  })

  it('hands out the rest pose as copies', () => {
    const rig = build()
    const pose = rig.createRestPose()
    expect(pose.get('Hips.position')).toMatchObject({ x: 0, y: 1, z: 0 })
    ;(pose.get('Hips.position') as three.Vector3).y = 9
    expect(rig.createRestPose().get('Hips.position')).toMatchObject({ y: 1 })
  })

  it('lays deltas over the pose: rotations multiply, scales add', () => {
    const rig = build()
    const pose = rig.createRestPose()
    rig.writePose(pose, computeVirtualMorphDeltas({ bodyRotateY: 0.4, chestInhale: 0.5 }))
    const spine1 = rig.bone('Spine1')
    expect(new three.Euler().setFromQuaternion(spine1.quaternion).y).toBeCloseTo(0.2, 10)
    expect(spine1.scale.x).toBeCloseTo(1.025, 12)
    rig.writePose(pose, new Map())
    expect(spine1.scale.x).toBe(1)
    expect(new three.Euler().setFromQuaternion(spine1.quaternion).y).toBeCloseTo(0, 12)
  })

  it('centres the feet under the hips and puts the hips on the ground', () => {
    const rig = build()
    const pose = rig.createRestPose()
    rig.writePose(pose, new Map())
    rig.scene.updateMatrixWorld(true)
    const toes = [rig.bone('LeftToeBase'), rig.bone('RightToeBase')].map((bone) => bone.getWorldPosition(new three.Vector3()))
    expect((toes[0]!.z + toes[1]!.z) / 2).toBeCloseTo(0, 6)
    expect(rig.bone('Hips').position.y).toBeCloseTo(1.5, 12)
    expect(rig.bone('Hips').position.x).toBeCloseTo(-(0.11 + -0.13) / 4, 12)
  })

  it('does not drift when the pose is written again', () => {
    const rig = build()
    const pose = rig.createRestPose()
    rig.writePose(pose, new Map())
    const first = rig.bone('Hips').position.clone()
    rig.writePose(pose, new Map())
    expect(rig.bone('Hips').position.distanceTo(first)).toBe(0)
  })

  it('builds the IK chains at the positions of the model bones', () => {
    const rig = build()
    const hand = rig.ik.bones.get('LeftHand')!
    expect(hand.parent).toBe(rig.ik.bones.get('LeftForeArm'))
    expect(hand.position.toArray()).toEqual(rig.bone('LeftHand').position.toArray())
  })
})

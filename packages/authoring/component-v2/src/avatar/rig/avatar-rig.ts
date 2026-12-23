/**
 * The avatar model as the controller sees it: bones by name, morph slots by
 * name, an IK skeleton, and two write operations that take absolute values.
 * Nothing here reads back what was rendered; the only state kept is the rest
 * pose captured when the rig is built.
 *
 * Attribution: morph discovery, mixed morphs and the IK skeleton follow
 * TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { Bone, Euler, Group, Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import type { ThreeRuntime } from '../../threejs/core'
import { MORPH_EXTRAS, VIRTUAL_MORPHS } from '../data/th-morphs'
import { retarget } from '../model/retargeter'
import type { RetargetConfig } from '../model/retargeter'
import { HipFeetBalance } from './hip-feet-balance'
import { POSE_PROP_KEYS } from './pose-props'
import type { PoseDeltas } from './virtual-morph-deltas'

/** A value the pose writes into a bone: a rotation, or a position or scale. */
export type PoseValue = Quaternion | Vector3

/** The absolute value of every pose property, keyed `Bone.quaternion`, `Bone.position` or `Bone.scale`. */
export type RigPose = ReadonlyMap<string, PoseValue>

/** How to read the model into a rig. */
export type RigOptions = Readonly<{
  /** Prefix or pattern stripped from the morph names of the model (`Wolf3D_Head_`). */
  morphPrefix?: string | RegExp
  /** Bone adjustments, scale and origin applied before the rest pose is captured. */
  retarget?: RetargetConfig
}>

/** One mesh array and the index of a morph inside it. */
type MorphSlot = Readonly<{ influences: number[]; index: number }>

/** A morph the model lacks, written as a mix of the morphs it has. */
type MorphAlias = Readonly<{ key: string; sources: readonly Readonly<{ slots: readonly MorphSlot[]; factor: number }>[] }>

/** The arm and middle-finger bones TalkingHead's IK skeleton copies, each with its parent (l. 883-901). */
const IK_BONES: Readonly<Record<string, string | null>> = {
  LeftShoulder: null,
  LeftArm: 'LeftShoulder',
  LeftForeArm: 'LeftArm',
  LeftHand: 'LeftForeArm',
  LeftHandMiddle1: 'LeftHand',
  RightShoulder: null,
  RightArm: 'RightShoulder',
  RightForeArm: 'RightArm',
  RightHand: 'RightForeArm',
  RightHandMiddle1: 'RightHand',
}

/** The separate bone chain on which the IK solver works. */
export type IkSkeleton = Readonly<{ root: Object3D; bones: ReadonlyMap<string, Bone> }>

/** Reads one model and writes poses and morphs into it. */
export class AvatarRig {
  readonly scene: Group
  /** Everything a morph value may be written for: the model's morphs, the aliases it needs, and the virtual morphs. */
  readonly morphNames: ReadonlySet<string>
  readonly ik: IkSkeleton

  private readonly three: ThreeRuntime
  private readonly bones = new Map<string, Object3D>()
  private readonly poseTargets = new Map<string, PoseValue>()
  private readonly restPose = new Map<string, PoseValue>()
  private readonly slots = new Map<string, MorphSlot[]>()
  private readonly aliases: MorphAlias[] = []
  private readonly balance: HipFeetBalance
  private readonly euler: Euler
  private readonly rotation: Quaternion
  private readonly offset: Vector3
  private readonly frame: Readonly<{ matrix: Matrix4; position: Vector3; rotation: Quaternion; scale: Vector3 }>

  /** Reads `scene` (one parsed GLB, owned by this rig): retargets it, then captures its rest pose and morph slots. */
  constructor(three: ThreeRuntime, scene: Group, options: RigOptions = {}) {
    this.three = three
    this.scene = scene
    this.euler = new three.Euler()
    this.rotation = new three.Quaternion()
    this.offset = new three.Vector3()
    this.frame = {
      matrix: new three.Matrix4(),
      position: new three.Vector3(),
      rotation: new three.Quaternion(),
      scale: new three.Vector3(),
    }

    this.discover(options.morphPrefix)
    if (options.retarget !== undefined) retarget(three, scene, options.retarget)
    this.captureRestPose()
    this.morphNames = new Set([...this.slots.keys(), ...this.aliases.map((alias) => alias.key), ...VIRTUAL_MORPHS])
    this.ik = this.buildIkSkeleton()
    this.balance = new HipFeetBalance(three, scene, this.bone('Hips'), this.bone('LeftToeBase'), this.bone('RightToeBase'))
  }

  /** The bone of this model with that name. */
  bone(name: string): Object3D {
    const bone = this.bones.get(name)
    if (bone === undefined) throw new Error(`Avatar model has no bone "${name}".`)
    return bone
  }

  /**
   * The matrix of a bone in the model's own frame (the scene's placement left
   * out) when the pose is `valueOf`; a property it does not give stays at rest.
   * It is forward kinematics on the rest skeleton, so it never reads what was
   * last rendered.
   */
  boneMatrix(name: string, valueOf: (key: string) => PoseValue | undefined, out: Matrix4): Matrix4 {
    const chain: Object3D[] = []
    for (let node: Object3D | null = this.bone(name); node !== null && node !== this.scene; node = node.parent) chain.push(node)
    const { matrix, position, rotation, scale } = this.frame
    out.identity()
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const node = chain[index]!
      position.copy(this.poseValue(node, 'position', valueOf) as Vector3)
      rotation.copy(this.poseValue(node, 'quaternion', valueOf) as Quaternion)
      scale.copy(this.poseValue(node, 'scale', valueOf) as Vector3)
      out.multiply(matrix.compose(position, rotation, scale))
    }
    return out
  }

  /** A copy of the rest pose: the starting point of every pose the controller builds. */
  createRestPose(): Map<string, PoseValue> {
    return new Map([...this.restPose].map(([key, value]) => [key, value.clone()]))
  }

  /**
   * Writes `pose` into the bones, lays `deltas` over it, then balances hips
   * and feet. Rotations multiply, positions and scales add.
   */
  writePose(pose: RigPose, deltas: PoseDeltas): void {
    for (const [key, value] of pose) assign(this.poseTargets.get(key)!, value)
    for (const [key, delta] of deltas) {
      const target = this.poseTargets.get(key)!
      if ('isQuaternion' in target) {
        this.euler.set(delta.x, delta.y, delta.z)
        target.multiply(this.rotation.setFromEuler(this.euler))
      } else {
        target.add(this.offset.set(delta.x, delta.y, delta.z))
      }
    }
    this.balance.apply()
  }

  /**
   * Writes the morph values into the meshes. `values` holds the complete
   * state: a morph it does not mention goes to 0, and an alias adds its share
   * to the morphs it is made of.
   */
  writeMorphs(values: Readonly<Record<string, number>>): void {
    for (const [name, slots] of this.slots) {
      const value = values[name] ?? 0
      for (const slot of slots) slot.influences[slot.index] = value
    }
    for (const alias of this.aliases) {
      const value = values[alias.key] ?? 0
      if (value === 0) continue
      for (const { slots, factor } of alias.sources) {
        for (const slot of slots) slot.influences[slot.index] += value * factor
      }
    }
  }

  /** Walks the model once: bones by name, morph slots by stripped name, and the aliases the model needs. */
  private discover(prefix: string | RegExp | undefined): void {
    this.scene.traverse((node) => {
      node.frustumCulled = false
      if (node.name && !this.bones.has(node.name)) this.bones.set(node.name, node)
      const mesh = node as Object3D & { morphTargetDictionary?: Record<string, number>; morphTargetInfluences?: number[] }
      if (mesh.morphTargetDictionary === undefined || mesh.morphTargetInfluences === undefined) return
      for (const [rawName, index] of Object.entries(mesh.morphTargetDictionary)) {
        const name = stripPrefix(rawName, prefix)
        if (VIRTUAL_MORPHS.includes(name)) continue
        const slots = this.slots.get(name) ?? []
        slots.push({ influences: mesh.morphTargetInfluences, index })
        this.slots.set(name, slots)
      }
    })
    for (const extra of MORPH_EXTRAS) {
      if (this.slots.has(extra.key)) continue
      const sources = Object.entries(extra.mix).flatMap(([name, factor]) => {
        const slots = this.slots.get(name)
        return slots === undefined ? [] : [{ slots, factor }]
      })
      if (sources.length > 0) this.aliases.push({ key: extra.key, sources })
    }
  }

  /** Resolves every pose property to the bone object it writes, and keeps a copy of its value now. */
  private captureRestPose(): void {
    for (const key of POSE_PROP_KEYS) {
      const [boneName, property] = key.split('.') as [string, 'quaternion' | 'position' | 'scale']
      const target: PoseValue = this.bone(boneName)[property]
      this.poseTargets.set(key, target)
      this.restPose.set(key, target.clone())
    }
  }

  /** One transform property of a node: the pose gives it, else its rest value, else what the node holds. */
  private poseValue(node: Object3D, property: 'position' | 'quaternion' | 'scale', valueOf: (key: string) => PoseValue | undefined): PoseValue {
    const key = `${node.name}.${property}`
    return valueOf(key) ?? this.restPose.get(key) ?? node[property]
  }

  /** Builds the arm chains TalkingHead solves IK on, placed like the model's own bones. */
  private buildIkSkeleton(): IkSkeleton {
    const root = new this.three.Group()
    const bones = new Map<string, Bone>()
    for (const [name, parent] of Object.entries(IK_BONES)) {
      const bone = new this.three.Bone()
      bone.name = name
      bone.position.copy(this.bone(name).position)
      ;(parent === null ? root : bones.get(parent)!).add(bone)
      bones.set(name, bone)
    }
    return { root, bones }
  }
}

/** Copies one pose value into the bone property it was read from (rotation into rotation, vector into vector). */
function assign(target: PoseValue, value: PoseValue): void {
  if ('isQuaternion' in target) target.copy(value as Quaternion)
  else target.copy(value as Vector3)
}

/** Removes `prefix` from a morph name. */
function stripPrefix(name: string, prefix: string | RegExp | undefined): string {
  if (!prefix) return name
  if (typeof prefix === 'string') return name.startsWith(prefix) ? name.slice(prefix.length) : name
  return name.replace(prefix, '')
}

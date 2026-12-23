import {
  Bone,
  BoxGeometry,
  Float32BufferAttribute,
  Group,
  MeshBasicMaterial,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
} from 'three'
import type { BufferGeometry } from 'three'

/** Mixamo bone name to its parent and its position relative to it. */
const HIERARCHY: Readonly<Record<string, readonly [parent: string | null, x: number, y: number, z: number]>> = {
  Hips: [null, 0, 1, 0],
  Spine: ['Hips', 0, 0.1, 0],
  Spine1: ['Spine', 0, 0.1, 0],
  Spine2: ['Spine1', 0, 0.1, 0],
  Neck: ['Spine2', 0, 0.1, 0],
  Head: ['Neck', 0, 0.1, 0],
  LeftEye: ['Head', 0.03, 0.05, 0.08],
  RightEye: ['Head', -0.03, 0.05, 0.08],
  LeftShoulder: ['Spine2', 0.05, 0.08, 0],
  LeftArm: ['LeftShoulder', 0.1, 0, 0],
  LeftForeArm: ['LeftArm', 0.25, 0, 0],
  LeftHand: ['LeftForeArm', 0.25, 0, 0],
  RightShoulder: ['Spine2', -0.05, 0.08, 0],
  RightArm: ['RightShoulder', -0.1, 0, 0],
  RightForeArm: ['RightArm', -0.25, 0, 0],
  RightHand: ['RightForeArm', -0.25, 0, 0],
  LeftUpLeg: ['Hips', 0.1, -0.05, 0],
  LeftLeg: ['LeftUpLeg', 0, -0.45, 0],
  LeftFoot: ['LeftLeg', 0, -0.45, 0],
  LeftToeBase: ['LeftFoot', 0.01, -0.05, 0.12],
  RightUpLeg: ['Hips', -0.1, -0.05, 0],
  RightLeg: ['RightUpLeg', 0, -0.45, 0],
  RightFoot: ['RightLeg', 0, -0.45, 0],
  RightToeBase: ['RightFoot', -0.03, -0.05, 0.04],
}

const FINGERS = ['HandThumb', 'HandIndex', 'HandMiddle', 'HandRing', 'HandPinky']

/** Morphs of the synthetic head: the ARKit ones an alias is made of, a viseme, and two with a prefix. */
export const SYNTHETIC_MORPHS = ['mouthSmileLeft', 'mouthSmileRight', 'jawOpen', 'viseme_aa', 'Wolf3D_Head_eyeBlinkLeft', 'Wolf3D_Head_eyeBlinkRight']

/** Adds the Mixamo bones of the hierarchy, and the three joints of each finger. */
function createBones(): Map<string, Bone> {
  const bones = new Map<string, Bone>()
  const add = (name: string, parent: string | null, x: number, y: number, z: number): void => {
    const bone = new Bone()
    bone.name = name
    bone.position.set(x, y, z)
    if (parent !== null) bones.get(parent)!.add(bone)
    bones.set(name, bone)
  }
  for (const [name, [parent, x, y, z]] of Object.entries(HIERARCHY)) add(name, parent, x, y, z)
  for (const side of ['Left', 'Right']) {
    for (const finger of FINGERS) {
      for (const joint of [1, 2, 3]) add(`${side}${finger}${joint}`, joint === 1 ? `${side}Hand` : `${side}${finger}${joint - 1}`, 0.02, 0, 0)
    }
  }
  return bones
}

/** A 1 × 2 × 1 box centred on the origin, every vertex bound to the first bone, with the synthetic morphs. */
function createGeometry(morphs: readonly string[]): BufferGeometry {
  const geometry = new BoxGeometry(1, 2, 1)
  const count = geometry.getAttribute('position').count
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Array<number>(count * 4).fill(0), 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count * 4 }, (_, i) => (i % 4 === 0 ? 1 : 0)), 4))
  geometry.morphAttributes.position = morphs.map((name) => {
    const attribute = new Float32BufferAttribute(new Array<number>(count * 3).fill(0), 3)
    attribute.name = name
    return attribute
  })
  return geometry
}

/**
 * A Mixamo-shaped avatar at rest: every bone the pose tables name, a skinned
 * box one metre under the hips for ground, and the morphs of `SYNTHETIC_MORPHS`
 * followed by `extraMorphs`. Returns the scene, as one parsed GLB would.
 */
export function createSyntheticRig(extraMorphs: readonly string[] = []): Group {
  const bones = createBones()
  const scene = new Group()
  scene.add(bones.get('Hips')!)
  scene.updateMatrixWorld(true)
  const mesh = new SkinnedMesh(createGeometry([...SYNTHETIC_MORPHS, ...extraMorphs]), new MeshBasicMaterial())
  mesh.name = 'Wolf3D_Head'
  mesh.updateMorphTargets()
  scene.add(mesh)
  mesh.bind(new Skeleton([...bones.values()]))
  return scene
}

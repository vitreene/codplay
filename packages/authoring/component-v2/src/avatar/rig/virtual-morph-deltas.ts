/**
 * How the virtual morphs (`bodyRotate*`, `headRotate*`, `handFist*`,
 * `chestInhale`) move bones: TalkingHead `updateMorphTargets`, l. 1776-1847.
 * Each morph spreads over several bones as a small rotation (Euler angles) or,
 * for the chest, a scale offset. The offsets are applied on top of the pose
 * (rotations multiply, scales add), so they never accumulate between frames.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */

/** One Euler rotation, or one scale offset, to lay over a pose property. */
export type PoseDelta = Readonly<{ x: number; y: number; z: number }>

/** Pose property key (`Head.quaternion`, `Spine1.scale`, …) to its delta. */
export type PoseDeltas = ReadonlyMap<string, PoseDelta>

/** Values of the virtual morphs; a missing one counts as 0. */
export type VirtualMorphValues = Readonly<Partial<Record<
  | 'bodyRotateX' | 'bodyRotateY' | 'bodyRotateZ'
  | 'headRotateX' | 'headRotateY' | 'headRotateZ'
  | 'handFistLeft' | 'handFistRight'
  | 'chestInhale',
  number
>>>

const SIDES = ['Left', 'Right'] as const
const FINGERS = ['HandThumb', 'HandIndex', 'HandMiddle', 'HandRing', 'HandPinky'] as const
const JOINTS = [1, 2, 3] as const

/** Every pose property a virtual morph can move (TalkingHead `poseDelta.props`, l. 312-331). */
export const DELTA_PROP_KEYS: readonly string[] = [
  'Hips.quaternion', 'Spine.quaternion', 'Spine1.quaternion', 'Neck.quaternion', 'Head.quaternion',
  'Spine1.scale', 'Neck.scale', 'LeftArm.scale', 'RightArm.scale',
  ...SIDES.flatMap((side) => [
    ...['Leg', 'UpLeg', 'Arm', 'ForeArm', 'Hand'].map((part) => `${side}${part}.quaternion`),
    ...FINGERS.flatMap((finger) => JOINTS.map((joint) => `${side}${finger}${joint}.quaternion`)),
  ]),
]

/** Fraction of `bodyRotate{axis}` each bone takes: [Spine1, Spine, Hips, UpLeg, Leg]; `null` where the bone is left alone. */
const BODY_SHARES = {
  x: { Spine1: 1 / 2, Spine: 1 / 8, Hips: 1 / 24, UpLeg: null, Leg: null },
  y: { Spine1: 1 / 2, Spine: 1 / 2, Hips: 1 / 4, UpLeg: 1 / 2, Leg: 1 / 4 },
  z: { Spine1: 1 / 12, Spine: 1 / 12, Hips: 1 / 24, UpLeg: null, Leg: null },
} as const

type Axis = 'x' | 'y' | 'z'
const AXES: readonly Axis[] = ['x', 'y', 'z']

/** Writes one component of a delta, creating the delta on first use. */
function setComponent(deltas: Map<string, { x: number; y: number; z: number }>, key: string, axis: Axis, value: number): void {
  let delta = deltas.get(key)
  if (delta === undefined) {
    delta = { x: 0, y: 0, z: 0 }
    deltas.set(key, delta)
  }
  delta[axis] = value
}

/** Spreads the body and head rotations over head, spine, hips and legs. */
function addRotations(deltas: Map<string, { x: number; y: number; z: number }>, values: VirtualMorphValues): void {
  for (const axis of AXES) {
    const body = values[`bodyRotate${axis.toUpperCase() as 'X' | 'Y' | 'Z'}`] ?? 0
    const head = values[`headRotate${axis.toUpperCase() as 'X' | 'Y' | 'Z'}`] ?? 0
    setComponent(deltas, 'Head.quaternion', axis, head + body)
    const shares = BODY_SHARES[axis]
    setComponent(deltas, 'Spine1.quaternion', axis, body * shares.Spine1)
    setComponent(deltas, 'Spine.quaternion', axis, body * shares.Spine)
    setComponent(deltas, 'Hips.quaternion', axis, body * shares.Hips)
    if (shares.UpLeg === null) continue
    for (const side of SIDES) {
      setComponent(deltas, `${side}UpLeg.quaternion`, axis, body * shares.UpLeg)
      setComponent(deltas, `${side}Leg.quaternion`, axis, body * shares.Leg)
    }
  }
}

/** Closes the fingers of one hand: the thumb folds sideways, the others bend. */
function addFist(deltas: Map<string, { x: number; y: number; z: number }>, side: 'Left' | 'Right', fist: number): void {
  const sign = side === 'Left' ? -1 : 1
  FINGERS.forEach((finger, index) => {
    if (index === 0) {
      setComponent(deltas, `${side}${finger}1.quaternion`, 'x', 0)
      setComponent(deltas, `${side}${finger}2.quaternion`, 'z', sign * fist)
      setComponent(deltas, `${side}${finger}3.quaternion`, 'z', sign * fist)
      return
    }
    setComponent(deltas, `${side}${finger}1.quaternion`, 'x', fist)
    setComponent(deltas, `${side}${finger}2.quaternion`, 'x', 1.5 * fist)
    setComponent(deltas, `${side}${finger}3.quaternion`, 'x', 1.5 * fist)
  })
}

/** Swells the chest and compensates on neck and arms so they keep their size. */
function addBreath(deltas: Map<string, { x: number; y: number; z: number }>, inhale: number): void {
  const scale = inhale / 20
  const chest = { x: scale, y: scale / 2, z: 3 * scale }
  const compensation = { x: 1 / (1 + scale) - 1, y: 1 / (1 + scale / 2) - 1, z: 1 / (1 + 3 * scale) - 1 }
  deltas.set('Spine1.scale', chest)
  for (const key of ['Neck.scale', 'LeftArm.scale', 'RightArm.scale']) deltas.set(key, { ...compensation })
}

/**
 * Bone deltas of one set of virtual morph values. Only the properties that
 * actually move are returned.
 */
export function computeVirtualMorphDeltas(values: VirtualMorphValues): PoseDeltas {
  const deltas = new Map<string, { x: number; y: number; z: number }>()
  addRotations(deltas, values)
  addFist(deltas, 'Left', values.handFistLeft ?? 0)
  addFist(deltas, 'Right', values.handFistRight ?? 0)
  addBreath(deltas, values.chestInhale ?? 0)
  for (const [key, delta] of deltas) {
    if (delta.x === 0 && delta.y === 0 && delta.z === 0) deltas.delete(key)
  }
  return deltas
}

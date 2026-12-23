/**
 * The arm chains TalkingHead solves inverse kinematics on (`animate` l. 2587-2611
 * for the `handLeft`/`handRight` tasks, `speakWithHands` l. 4194-4230 for the
 * talking hands): the root, the effector, and per link the limits of its
 * rotation (Euler angles) and the largest step of one iteration.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */

/** One bone of a chain, from the effector side to the root. */
export type IkLink = Readonly<{
  link: string
  minx?: number
  maxx?: number
  miny?: number
  maxy?: number
  minz?: number
  maxz?: number
  maxAngle?: number
}>

/** One arm. */
export type IkArm = Readonly<{
  root: string
  effector: string
  iterations: number
  links: readonly IkLink[]
}>

/** Which hand. */
export type Hand = 'left' | 'right'

/** Arms reaching for a point (`handLeft` and `handRight` tasks): 20 iterations. */
export const IK_REACH: Readonly<Record<Hand, IkArm>> = {
  left: {
    root: 'LeftShoulder',
    effector: 'LeftHandMiddle1',
    iterations: 20,
    links: [
      { link: 'LeftHand', minx: -0.5, maxx: 0.5, miny: -1, maxy: 1, minz: -0.5, maxz: 0.5 },
      { link: 'LeftForeArm', minx: -0.5, maxx: 1.5, miny: -1.5, maxy: 1.5, minz: -0.5, maxz: 3 },
      { link: 'LeftArm', minx: -1.5, maxx: 1.5, miny: 0, maxy: 0, minz: -1, maxz: 3 },
    ],
  },
  right: {
    root: 'RightShoulder',
    effector: 'RightHandMiddle1',
    iterations: 20,
    links: [
      { link: 'RightHand', minx: -0.5, maxx: 0.5, miny: -1, maxy: 1, minz: -0.5, maxz: 0.5, maxAngle: 0.1 },
      { link: 'RightForeArm', minx: -0.5, maxx: 1.5, miny: -1.5, maxy: 1.5, minz: -3, maxz: 0.5, maxAngle: 0.2 },
      { link: 'RightArm', minx: -1.5, maxx: 1.5, miny: 0, maxy: 0, minz: -1, maxz: 3 },
    ],
  },
}

/** Arms of the talking hands (`speakWithHands`): the default 10 iterations. */
export const IK_TALK: Readonly<Record<Hand, IkArm>> = {
  left: {
    root: 'LeftShoulder',
    effector: 'LeftHandMiddle1',
    iterations: 10,
    links: [
      { link: 'LeftHand', minx: -0.5, maxx: 0.5, miny: -1, maxy: 1, minz: -0.5, maxz: 0.5 },
      { link: 'LeftForeArm', minx: -0.5, maxx: 1.5, miny: -1.5, maxy: 1.5, minz: -0.5, maxz: 3 },
      { link: 'LeftArm', minx: -1.5, maxx: 1.5, miny: -1.5, maxy: 1.5, minz: -1, maxz: 3 },
    ],
  },
  right: {
    root: 'RightShoulder',
    effector: 'RightHandMiddle1',
    iterations: 10,
    links: [
      { link: 'RightHand', minx: -0.5, maxx: 0.5, miny: -1, maxy: 1, minz: -0.5, maxz: 0.5 },
      { link: 'RightForeArm', minx: -0.5, maxx: 1.5, miny: -1.5, maxy: 1.5, minz: -3, maxz: 0.5 },
      { link: 'RightArm' },
    ],
  },
}

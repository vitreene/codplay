import type { Quaternion, Vector3 } from 'three'

/**
 * What the controller may ask of the scene around the avatar. Every answer is
 * about the present moment: a camera or a perso that moves or turns (its
 * `lookAt` animated) is followed at every sample, so Play and Seek meet the
 * same target.
 */
export type AvatarEnvironment = Readonly<{
  /** Writes the world position of the current camera into `out`; `null` if the host has none. */
  cameraPosition: (out: Vector3) => Vector3 | null
  /** Writes the world rotation of the current camera into `out`; `null` if the host has none. */
  cameraRotation: (out: Quaternion) => Quaternion | null
  /** Writes the world position of a perso's object into `out`; `null` if that perso has no object. */
  targetPosition: (persoId: string, out: Vector3) => Vector3 | null
}>

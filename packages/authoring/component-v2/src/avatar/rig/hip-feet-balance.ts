/**
 * Hip-feet balance (TalkingHead `animate`, l. 2727-2734): after the pose is
 * written, the hips move so that the feet sit on the ground and centred under
 * the body. A clip that carries the hips away, a walk for instance, therefore
 * plays on the spot.
 *
 * Differences from TalkingHead, both needed for the result to depend on the
 * time alone: the ground level is measured once, on the model at rest, and
 * every position is read in the model's own frame, so placing or turning the
 * avatar does not change it.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { Group, Object3D, Vector3 } from 'three'
import type { ThreeRuntime } from '../../threejs/core'

/** Keeps the hips of one model between its feet and above the ground. */
export class HipFeetBalance {
  private readonly root: Group
  private readonly hips: Object3D
  private readonly leftToe: Object3D
  private readonly rightToe: Object3D
  private readonly groundY: number
  private readonly left: Vector3
  private readonly right: Vector3

  /** Measures the ground level of the model at rest. */
  constructor(three: ThreeRuntime, root: Group, hips: Object3D, leftToe: Object3D, rightToe: Object3D) {
    this.root = root
    this.hips = hips
    this.leftToe = leftToe
    this.rightToe = rightToe
    this.left = new three.Vector3()
    this.right = new three.Vector3()
    root.updateMatrixWorld(true)
    const bottom = new three.Box3().setFromObject(root).min.y
    this.groundY = (bottom - root.position.y) / root.scale.y
  }

  /** Moves the hips; call once the pose is written and before the next frame reads it. */
  apply(): void {
    this.root.updateMatrixWorld(true)
    this.root.worldToLocal(this.leftToe.getWorldPosition(this.left))
    this.root.worldToLocal(this.rightToe.getWorldPosition(this.right))
    this.hips.position.y -= this.groundY / 2
    this.hips.position.x -= (this.left.x + this.right.x) / 4
    this.hips.position.z -= (this.left.z + this.right.z) / 2
  }
}

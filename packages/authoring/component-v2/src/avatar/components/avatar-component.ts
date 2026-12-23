import {
  type ComponentAnimation,
  type ComponentInput,
  type ComponentUpdateInput,
} from 'codplay'
import type { AnimationClip, Group, Material, Object3D, Texture } from 'three'
import { BaseThreeComponent, parseThreeModel } from '../../threejs/core'
import type { ThreeSceneTarget } from '../../threejs/core'
import { DEFAULT_MOOD } from '../config/avatar-config'
import { AvatarController } from '../controller/avatar-controller'
import type { AvatarTarget } from '../controller/contribution'
import { ContributionStore } from '../controller/contribution-store'
import type { AvatarEnvironment } from '../controller/environment'
import { resolveAvatarAnimation } from '../model/animation-loader'
import { AvatarRig } from '../rig/avatar-rig'
import type { AvatarInitial } from './avatar-types'

/** Id of the one content stream of an avatar: the host commits after it. */
const CONTROLLER_STREAM_ID = 'avatar-controller'

/** Loads one prepared 3D avatar, attaches it to an existing Three host and drives it from what its feature persos ask. */
export class AvatarComponent extends BaseThreeComponent<AvatarInitial> {
  static readonly declaredServices = [] as const

  private readonly initial: AvatarInitial
  private readonly contributions = new ContributionStore()
  private controller: AvatarController | undefined
  private model: Group | undefined
  private failure: unknown
  private sceneTarget: ThreeSceneTarget | undefined
  private attachedTarget: ThreeSceneTarget | undefined
  private modelRevision = 0
  private destroyed = false

  /** Creates the central Avatar capability without owning a canvas or renderer. */
  constructor(input: ComponentInput<AvatarInitial>) {
    super(input)
    this.initial = this.perso.initial
  }

  /** Starts parsing this instance's scene from the model prepared by the Three.js preload. */
  initialize(): void {
    void this.loadModel()
  }

  /** Attaches the model and registers the controller's absolute-time stream. */
  update(input: ComponentUpdateInput<AvatarInitial>): void {
    if (this.failure !== undefined) throw this.failure
    this.sceneTarget = input.target as ThreeSceneTarget | undefined
    this.attachModel()

    if (input.registerAnimation !== undefined) {
      input.registerAnimation(this.createAnimation())
      return
    }
    this.controller?.sample(input.timeMs)
  }

  /** Publishes the stable capability consumed by the feature persos, valid before the model is ready. */
  getTarget(): AvatarTarget {
    return this.contributions
  }

  /** Removes the model and releases what the clone owns. */
  destroy(): void {
    this.destroyed = true
    this.detachModel()
    if (this.model !== undefined) disposeModel(this.model)
    this.model = undefined
    this.controller = undefined
  }

  /** Registers one content stream so the host commits after the controller wrote the model. */
  private createAnimation(): ComponentAnimation {
    return {
      id: CONTROLLER_STREAM_ID,
      startAt: 0,
      endAt: Number.POSITIVE_INFINITY,
      sample: (timeMs) => ({
        value: `${timeMs}:${this.modelRevision}:${this.contributions.revision}`,
        apply: () => this.controller?.sample(timeMs),
      }),
    }
  }

  /** Parses one independent model and its clips, then builds the controller that drives them. */
  private async loadModel(): Promise<void> {
    try {
      const gltf = await parseThreeModel(this.initial.src)
      const clips = await this.loadClips()
      const rig = new AvatarRig(this.runtime, gltf.scene, {
        ...(this.initial.morphPrefix === undefined ? {} : { morphPrefix: this.initial.morphPrefix }),
        ...(this.initial.retarget === undefined ? {} : { retarget: this.initial.retarget }),
      })
      this.place(rig.scene)
      if (this.destroyed) {
        disposeModel(rig.scene)
        return
      }
      this.model = rig.scene
      this.controller = new AvatarController({
        three: this.runtime,
        rig,
        clips,
        environment: this.environment(),
        seedKey: this.perso.id,
        mood: this.initial.mood ?? DEFAULT_MOOD,
        ...(this.initial.body === undefined ? {} : { body: this.initial.body }),
        contributions: this.contributions,
      })
      this.modelRevision += 1
      this.attachModel()
    } catch (error) {
      this.failure = error
    }
  }

  /** Composes the author's rotation and position with what the retarget already put on the model. */
  private place(scene: Group): void {
    scene.rotation.y += this.initial.modelRotationY ?? 0
    const [x, y, z] = this.initial.position ?? [0, 0, 0]
    scene.position.add(new this.runtime.Vector3(x, y, z))
    scene.updateMatrixWorld(true)
  }

  /** Parses the clips the author named, by the name `avatar-motion` plays them under. */
  private async loadClips(): Promise<Map<string, AnimationClip>> {
    const clips = new Map<string, AnimationClip>()
    for (const [name, source] of Object.entries(this.initial.animations ?? {})) {
      clips.set(name, await resolveAvatarAnimation(source, name))
    }
    return clips
  }

  /** Where the camera and the other persos are, read from the host each time the controller asks. */
  private environment(): AvatarEnvironment {
    return {
      cameraPosition: (out) => this.sceneTarget?.getCamera()?.getWorldPosition(out) ?? null,
      cameraRotation: (out) => this.sceneTarget?.getCamera()?.getWorldQuaternion(out) ?? null,
      targetPosition: (persoId, out) => this.sceneTarget?.getObject(persoId)?.getWorldPosition(out) ?? null,
    }
  }

  /** Adds the model to the current host scene and registers it under the perso's id. */
  private attachModel(): void {
    const target = this.sceneTarget
    if (target?.scene !== this.attachedTarget?.scene) {
      this.detachModel()
      this.attachedTarget = target
    }
    if (target === undefined || this.model === undefined) return
    if (this.model.parent !== target.scene) target.scene.add(this.model)
    target.registerObject(this.perso.id, this.model)
  }

  /** Detaches the model while keeping the host scene alive. */
  private detachModel(): void {
    if (this.model !== undefined && this.attachedTarget !== undefined) {
      this.attachedTarget.scene.remove(this.model)
      this.attachedTarget.unregisterObject(this.perso.id, this.model)
    }
    this.attachedTarget = undefined
  }
}

/** Releases the geometries, materials and textures this clone owns. The GLB cache keeps only bytes, so nothing here is shared. */
function disposeModel(root: Object3D): void {
  const textures = new Set<Texture>()
  root.traverse((node) => {
    const renderable = node as Object3D & { geometry?: { dispose: () => void }; material?: Material | readonly Material[] }
    renderable.geometry?.dispose()
    for (const material of [renderable.material ?? []].flat()) {
      for (const value of Object.values(material)) if (isTexture(value)) textures.add(value)
      material.dispose()
    }
  })
  for (const texture of textures) texture.dispose()
}

/** Whether a material property holds a texture. */
function isTexture(value: unknown): value is Texture {
  return typeof value === 'object' && value !== null && 'isTexture' in value
}

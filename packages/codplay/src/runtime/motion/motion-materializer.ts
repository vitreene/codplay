import type { RuntimeMaterializer, RuntimeMaterializerSceneContext } from '../materializer'
import type { BaseComponent, RuntimeComponentHandle, RuntimeComponentIdentity } from '../components'
import type {
  ForeignContentSurface,
  ReplaceComponentSurface,
} from '../components'
import type { RuntimeModuleServiceInstance } from '../engine'
import type { SolvedScene } from '../player/pipeline'

/** Applies component and scene materialization before one absolute-time motion frame. */
export class MotionMaterializer implements RuntimeMaterializer {
  readonly id: string
  readonly context: unknown
  private readonly base: RuntimeMaterializer
  private readonly presentMotion: (scene: SolvedScene, context: RuntimeMaterializerSceneContext) => void

  /** Creates the single materialization boundary shared by Play and Seek. */
  constructor(
    base: RuntimeMaterializer,
    presentMotion: (scene: SolvedScene, context: RuntimeMaterializerSceneContext) => void,
  ) {
    this.base = base
    this.id = base.id
    this.context = base.context
    this.presentMotion = presentMotion
  }

  /** Delegates one component render to the underlying materializer. */
  materializeComponent(
    component: BaseComponent<Record<string, unknown>>,
    identity: RuntimeComponentIdentity,
    initial: Record<string, unknown>,
    mountablePartIds: readonly string[] | 'all',
    moduleServices: ReadonlyMap<string, RuntimeModuleServiceInstance>,
  ): RuntimeComponentHandle {
    return this.base.materializeComponent(component, identity, initial, mountablePartIds, moduleServices)
  }

  /**
   * Commits authored structure and resolves motion at the same absolute time, then ends the
   * presentation: the geometry waiting for a `move` carrier is written once, after the motion
   * presentation has handed it. A geometry capture writes the natural state of its scene.
   */
  materializeScene(scene: SolvedScene, context: RuntimeMaterializerSceneContext = { moveDeltas: [] }): void {
    this.base.materializeScene(scene, context)
    if (context.phase === 'geometry-capture') {
      this.base.completePresentation?.('capture')
      return
    }
    this.presentMotion(scene, context)
    this.base.completePresentation?.('present')
  }

  /** Delegates the transform composition data of one component to the underlying materializer. */
  updateComponentTransform(componentId: string, transform: Parameters<NonNullable<RuntimeMaterializer['updateComponentTransform']>>[1]): void {
    this.base.updateComponentTransform?.(componentId, transform)
  }

  /** Delegates foreign-root attachment to the underlying HTML materializer. */
  getForeignContentSurface(componentId: string): ForeignContentSurface | undefined {
    return this.base.getForeignContentSurface?.(componentId)
  }

  /** Delegates the presentation-only replace surface to the HTML materializer. */
  getReplaceSurface(componentId: string): ReplaceComponentSurface | undefined {
    return this.base.getReplaceSurface?.(componentId)
  }

  /** Forwards an external transient-structure invalidation to the base host. */
  invalidateStructure(): void {
    this.base.invalidateStructure?.()
  }

  /** Releases the underlying materialization. */
  destroy(): void {
    this.base.destroy?.()
  }
}

import type { CompiledFunctionCollection, CompiledScene } from '../../../scene/compiled'
import type { RuntimeModuleServiceInstance } from '../../engine'
import {
  materializeScene,
  materializeSceneBeforeBoundary,
  type MaterializeOptions,
  applyRuntimeSnapshotContribution,
  resolveScene,
  solveScene,
  type MountTargetDeclaration,
  type SolvedScene,
  type RuntimeSnapshotContribution,
} from '../pipeline'
import type { RuntimeTrackJournal } from '../pipeline'

/** Dependencies shared by every pure player scene reconstruction. */
export type RuntimePlayerSceneContext = Readonly<{
  compiledScene: CompiledScene
  functions: CompiledFunctionCollection
  trackJournal: RuntimeTrackJournal
  mountTargets: readonly MountTargetDeclaration[]
  moduleServiceInstances: ReadonlyMap<string, RuntimeModuleServiceInstance>
}>

/**
 * Resolves one scene without consulting a structural timeline being built. `includeTransforms: false`
 * leaves out the transform composition data, for a scene that serves only the structural order.
 */
export function reconstructPlayerScene(
  context: RuntimePlayerSceneContext,
  timeMs: number,
  childrenByTarget?: Readonly<Record<string, readonly string[]>>,
  includeBoundary = true,
  includePersistOnly = true,
  snapshotContribution?: RuntimeSnapshotContribution,
  includeMoveOccurrences = true,
  includeTransforms = true,
): SolvedScene {
  const options: MaterializeOptions = { includePersistOnly, includeMoveOccurrences }
  const materialized = includeBoundary
    ? materializeScene(context.compiledScene, timeMs, context.trackJournal, options)
    : materializeSceneBeforeBoundary(context.compiledScene, timeMs, context.trackJournal, options)
  const resolved = resolveScene(materialized, context.functions, { transforms: includeTransforms })
  return solveScene(applyRuntimeSnapshotContribution(resolved, snapshotContribution), {
    mountTargets: [
      ...context.mountTargets,
      ...[...context.moduleServiceInstances.values()].flatMap((instance) => instance.getMountTargets?.() ?? []),
    ],
    ...(childrenByTarget === undefined ? {} : { childrenByTarget }),
  })
}

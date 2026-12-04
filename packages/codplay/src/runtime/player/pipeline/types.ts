import type { CompiledRecord, CompiledScene } from '../../../scene/compiled'
import type { MaterializedTrackRegistry } from './tracks'
import type { MountTarget } from './mount-targets'
import type { SolvedGraph } from './presentation-graph'
import type { MoveOrderMode, MovePolicyIssue } from '../../config/move'
import {
  MOUNT_PLACEMENT_OFF,
  MOUNT_PLACEMENT_PARENT,
  MOUNT_PLACEMENT_ROOT,
  MOUNT_PLACEMENT_UNSPECIFIED,
  type MountPlacementKind,
  type MountPlacementSource,
} from '../../config/mount-placement'

/** Identifies one perso across one compiled scene evaluation. */
export type RuntimePersoIdentity = Readonly<{
  key: string
  storyId: string
  persoId: string
  type: string
}>

/** One discrete action active at a given timeline position. */
export type MaterializedAction = Readonly<{
  name: string
  startAt: number
  elapsedMs: number
  trackId: string
  trackOrder: number
  eventId?: string
  eventSeq?: number
  declarationPath: readonly number[]
  eventData?: CompiledRecord
  action: CompiledRecord
}>

/** Output of materialize: initial data plus active discrete occurrences. */
export type MaterializedPerso = RuntimePersoIdentity & Readonly<{
  initial: CompiledRecord
  actions: readonly MaterializedAction[]
}>

/** One move action emitted by materialization for the player presentation boundary. */
export type MaterializedMoveOccurrence = Readonly<{
  itemId: string
  action: MaterializedAction
}>

/** Scene data selected for one timeline position. */
export type MaterializedScene = Readonly<{
  scene: CompiledScene
  timeMs: number
  tracks: MaterializedTrackRegistry
  sceneState: CompiledRecord
  storyStates: Readonly<Record<string, CompiledRecord>>
  persos: Readonly<Record<string, MaterializedPerso>>
  /** Move actions already identified while the scene actions were materialized. */
  moveOccurrences?: readonly MaterializedMoveOccurrence[]
}>

/** Placement value selected from the authored initial state and active moves. */
export type ResolvedPlacement = Readonly<
  | { kind: typeof MOUNT_PLACEMENT_UNSPECIFIED; mode?: MoveOrderMode; reparent?: boolean; source?: MountPlacementSource }
  | { kind: typeof MOUNT_PLACEMENT_ROOT; mode?: MoveOrderMode; reparent?: boolean; source?: MountPlacementSource }
  | { kind: typeof MOUNT_PLACEMENT_OFF; mode?: MoveOrderMode; reparent?: boolean; source?: MountPlacementSource }
  | { kind: typeof MOUNT_PLACEMENT_PARENT; targetId: string; mode?: MoveOrderMode; reparent?: boolean; reorder?: boolean; source?: MountPlacementSource }
>

/** Channel whose state value prevails over the interpolation of an active `move` segment. */
export type ResolvedImposedChannel = 'width' | 'height' | 'rotate' | 'scale' | 'scaleX' | 'scaleY'

/** One transform layer (action declared with `composition: 'add'`) resolved at one instant. */
export type ResolvedTransformLayer = Readonly<{
  /** Identity of the active action occurrence that declares the layer. */
  source: string
  /** Translation on the layer axes, in logical lengths. */
  translate: readonly [number, number]
  /** Rotation in degrees around the item's pivot. */
  rotate: number
  scaleX: number
  scaleY: number
  /** Turns the layer axes to the heading of the item's current trajectory. */
  orientToPath: boolean
}>

/**
 * Base pose of an item supplied by a geometric `move` during its segment, in logical lengths relative
 * to the item's untransformed layout box: the box centre, its rotation in degrees, its size and the
 * heading of the trajectory.
 */
export type ResolvedTransformCarrier = Readonly<{
  center: readonly [number, number]
  rotate: number
  width: number
  height: number
  /** Heading of the trajectory in degrees, when it is defined. */
  heading?: number
  /** Eased progress of the move, in [0, 1). */
  progress: number
  /** Name of the action that declares the move, published as the active segment. */
  segmentId?: string
}>

/** Transform composition data of one perso, absent when it has no layer, imposed channel or carrier. */
export type ResolvedTransform = Readonly<{
  layers: readonly ResolvedTransformLayer[]
  imposed: readonly ResolvedImposedChannel[]
  carrier?: ResolvedTransformCarrier
  /**
   * Translation axes declared by an ordinary action simultaneous to a `move` segment, other than the
   * action of the `move`. The composition leaves this case open: the writer reports it, the
   * translation keeps its current effect (plan `transform-layer-composition-plan.md`).
   */
  simultaneousTranslation?: readonly ('x' | 'y')[]
  /**
   * A captured `move` segment (a move to a target) is active: its carrier comes from the motion
   * presentation, after the component updates, so the item's transform writer waits for it.
   */
  moveSegment?: true
}>

/** Output of resolve before hierarchy and substrate materialization. */
export type ResolvedPerso = RuntimePersoIdentity & Readonly<{
  state: CompiledRecord
  /** Active action occurrences retained for player-scoped capabilities. */
  actions: readonly MaterializedAction[]
  placement: ResolvedPlacement
  moveIssues: readonly MovePolicyIssue[]
  /** Layers, imposed channels and geometric carrier composed by the item's transform writer. */
  transform?: ResolvedTransform
}>

/** Scene data after discrete patches and continuous values are resolved. */
export type ResolvedScene = Readonly<{
  scene: CompiledScene
  timeMs: number
  sceneState: CompiledRecord
  storyStates: Readonly<Record<string, CompiledRecord>>
  persos: Readonly<Record<string, ResolvedPerso>>
  /** Move actions carried from the canonical materialization boundary. */
  moveOccurrences?: readonly MaterializedMoveOccurrence[]
}>

/** Placement after resolving an opaque target through internal declarations. */
export type SolvedPlacement = Readonly<{
  kind: MountPlacementKind
  mounted: boolean
  targetId?: string
  target?: MountTarget
  parentKey?: string
  mode?: MoveOrderMode
  reparent?: boolean
  reorder?: boolean
  source?: MountPlacementSource
}>

/** Stable solve output consumed by the component and materializer boundary. */
export type SolvedPerso = RuntimePersoIdentity & Readonly<{
  state: CompiledRecord
  /** Active action occurrences retained for player-scoped capabilities. */
  actions?: readonly MaterializedAction[]
  placement: SolvedPlacement
  moveIssues: readonly MovePolicyIssue[]
  /** Layers, imposed channels and geometric carrier composed by the item's transform writer. */
  transform?: ResolvedTransform
}>

/** Scene data after the currently supported solve stage. */
export type SolvedScene = Readonly<{
  scene: CompiledScene
  timeMs: number
  sceneState: CompiledRecord
  storyStates: Readonly<Record<string, CompiledRecord>>
  persos: Readonly<Record<string, SolvedPerso>>
  graph: SolvedGraph
  moveIssues: readonly MovePolicyIssue[]
  /** Move actions carried from the canonical materialization boundary. */
  moveOccurrences?: readonly MaterializedMoveOccurrence[]
}>

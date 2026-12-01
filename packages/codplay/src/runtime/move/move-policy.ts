import { SCENE_BUILD_CONFIG } from '../../scene/config/scene-build'
import {
  MOVE_ORDER_MODE_AUTO,
  MOVE_ISSUE_CONFLICT_SAME_TICK,
  type MovePolicyIssue,
} from '../config/move'
import {
  MOUNT_PLACEMENT_OFF,
  MOUNT_PLACEMENT_PARENT,
  MOUNT_PLACEMENT_ROOT,
  MOUNT_PLACEMENT_UNSPECIFIED,
  MOUNT_PLACEMENT_SOURCE_INITIAL,
  MOUNT_PLACEMENT_SOURCE_MOVE,
} from '../config/mount-placement'
import { readCompiledMove, type CompiledPositionMove, type CompiledValue } from '../../scene/compiled'
import type { MaterializedAction, ResolvedPlacement } from '../player/pipeline/types'

/** Result of one pure move-policy evaluation. */
export type MovePolicyResult = Readonly<{
  placement: ResolvedPlacement
  issues: readonly MovePolicyIssue[]
}>

/**
 * Selects one effective placement from initial state and materialized moves. Moves are already in
 * tagged form (analyzed at their entry boundary): only `position` moves place a perso; a
 * `geometry` move keeps its parent and is resolved as style.
 */
export function selectEffectiveMove(
  initialMove: CompiledValue | undefined,
  actions: readonly MaterializedAction[],
): MovePolicyResult {
  let placement = readMove(initialMove, false)
  const issues: MovePolicyIssue[] = []
  const groups = new Map<string, ResolvedPlacement[]>()
  const groupOrder: string[] = []

  for (const action of actions) {
    const move = readCompiledMove(action.action.move)
    if (move?.kind !== 'position') continue
    const key = action.eventSeq === undefined
      ? `time:${action.startAt}`
      : `event:${action.eventSeq}`
    if (!groups.has(key)) {
      groupOrder.push(key)
      groups.set(key, [])
    }
    groups.get(key)?.push(readPosition(move, true))
  }

  for (const key of groupOrder) {
    const candidates = groups.get(key) ?? []
    const candidate = candidates.at(-1)
    if (candidate === undefined) continue
    if (candidates.length > 1) {
      issues.push({
        code: MOVE_ISSUE_CONFLICT_SAME_TICK,
        message: `Multiple move commands target one perso in ${key}.`,
      })
    }
    placement = candidate
  }

  return { placement, issues }
}

/** Converts one tagged move to a logical placement; a missing or geometry move places nothing. */
function readMove(value: CompiledValue | undefined, actionMove: boolean): ResolvedPlacement {
  const move = readCompiledMove(value)
  if (move?.kind !== 'position') {
    return { kind: MOUNT_PLACEMENT_UNSPECIFIED, source: actionMove ? MOUNT_PLACEMENT_SOURCE_MOVE : MOUNT_PLACEMENT_SOURCE_INITIAL }
  }
  return readPosition(move, actionMove)
}

/** Resolves one position move while preserving its structural placement metadata. */
function readPosition(move: CompiledPositionMove, actionMove: boolean): ResolvedPlacement {
  const source = actionMove ? MOUNT_PLACEMENT_SOURCE_MOVE : MOUNT_PLACEMENT_SOURCE_INITIAL
  // The ordering mode applies to action moves only, as before the signature analysis.
  const mode = actionMove ? move.mode : undefined
  if (move.target === SCENE_BUILD_CONFIG.rootToken) return { kind: MOUNT_PLACEMENT_ROOT, mode, reparent: move.reparent, source }
  if (move.target === SCENE_BUILD_CONFIG.detachToken) return { kind: MOUNT_PLACEMENT_OFF, mode, reparent: move.reparent, source }
  return {
    kind: MOUNT_PLACEMENT_PARENT,
    targetId: move.target,
    mode: mode ?? (actionMove ? MOVE_ORDER_MODE_AUTO : undefined),
    reparent: move.reparent,
    source,
    reorder: move.reorder,
  }
}

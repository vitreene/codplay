import { compareNumberPaths, isPlainRecord } from '../../../shared'
import type { CompiledRecord } from '../../../scene/compiled'
import { buildTrackRegistry } from '../../player/pipeline'
import type { SolvedScene } from '../../player/pipeline'
import type { MediaTransition } from '../../components/component-surface-types'
import { isSoundPerso, readInitialSync } from './media-sync-state'
import type {
  BroadcastAction,
  BroadcastOccurrence,
} from './media-sync-types'

/** Collects all active media broadcast actions in one deterministic timeline order. */
export function collectBroadcastOccurrences(scene: SolvedScene): readonly BroadcastOccurrence[] {
  const occurrences: BroadcastOccurrence[] = []
  const tracks = buildTrackRegistry(scene.scene)
  for (const perso of Object.values(scene.persos)) {
    if (!isSoundPerso(perso.type)) continue
    for (const action of perso.actions ?? []) {
      const broadcast = readBroadcastAction(action.action)
      if (broadcast === null) continue
      occurrences.push({
        persoKey: perso.key,
        trackId: action.trackId,
        trackActive: tracks.tracks[action.trackId]?.active ?? true,
        action,
        broadcast,
      })
    }
  }
  return occurrences.flatMap((occurrence) => splitDeferredCommand(occurrence, scene.timeMs)).sort(compareBroadcastOccurrences)
}

/** Produces a stable signature for the active media actions at one scene time. */
export function createSceneSignature(
  scene: SolvedScene,
  occurrences: readonly BroadcastOccurrence[],
): string {
  const mediaFlags = Object.values(scene.persos)
    .filter((perso) => isSoundPerso(perso.type))
    .map((perso) => `${perso.key}:${readInitialSync(scene.scene, perso)}`)
    .sort()
  return JSON.stringify([
    mediaFlags,
    occurrences.map((occurrence) => [
      occurrence.persoKey,
      occurrence.trackId,
      occurrence.action.startAt,
      occurrence.action.eventId,
      occurrence.action.declarationPath,
      occurrence.broadcast,
    ]),
  ])
}

/**
 * Splits a `PAUSE` or `STOP` that carries a transition into its two steps, the short
 * form of a sequence: the transition at the occurrence, then the command once the
 * longest transition is over (only from the scene time it is reached).
 */
function splitDeferredCommand(occurrence: BroadcastOccurrence, timeMs: number): readonly BroadcastOccurrence[] {
  const { type, transition, startAt, endAt } = occurrence.broadcast
  if (type === undefined || type === 'START' || transition === undefined) return [occurrence]
  const commandAt = occurrence.action.startAt + Math.max(...Object.values(transition).map((property) => property.duration))
  const fade: BroadcastOccurrence = { ...occurrence, broadcast: { transition } }
  if (timeMs < commandAt) return [fade]
  const command: BroadcastOccurrence = {
    ...occurrence,
    action: { ...occurrence.action, startAt: commandAt },
    broadcast: { type, startAt, endAt },
  }
  return [fade, command]
}

/** Reads one supported broadcast payload from one compiled action. */
function readBroadcastAction(action: CompiledRecord): BroadcastAction | null {
  const value = action.broadcast
  if (!isPlainRecord(value)) return null
  const broadcast = value as CompiledRecord
  const type = broadcast.type
  const transition = readMediaTransition(broadcast.transition)
  if (type !== 'START' && type !== 'RESUME' && type !== 'PAUSE' && type !== 'STOP' && transition === undefined) return null
  return {
    ...(type === 'START' || type === 'RESUME' || type === 'PAUSE' || type === 'STOP' ? { type } : {}),
    startAt: typeof broadcast.startAt === 'number' ? broadcast.startAt : undefined,
    endAt: typeof broadcast.endAt === 'number' ? broadcast.endAt : undefined,
    transition,
  }
}

/** Reads the optional transition payload, already validated at the build boundary. */
function readMediaTransition(value: unknown): MediaTransition | undefined {
  return isPlainRecord(value) ? value as MediaTransition : undefined
}

/** Sorts occurrences by authored timeline order and declaration path. */
function compareBroadcastOccurrences(left: BroadcastOccurrence, right: BroadcastOccurrence): number {
  return left.action.startAt - right.action.startAt
    || left.action.trackOrder - right.action.trackOrder
    || compareNumberPaths(left.action.declarationPath, right.action.declarationPath)
    || left.persoKey.localeCompare(right.persoKey)
}

/** Identifies one compiled broadcast occurrence across consecutive presentations. */
export function createBroadcastOccurrenceKey(occurrence: BroadcastOccurrence): string {
  return JSON.stringify([
    occurrence.persoKey,
    occurrence.trackId,
    occurrence.trackActive,
    occurrence.action.startAt,
    occurrence.action.eventId,
    occurrence.action.eventSeq,
    occurrence.action.declarationPath,
    occurrence.broadcast,
  ])
}

/** Returns whether the next broadcast set only adds occurrences to the current set. */
export function isBroadcastAdditionOnly(
  previous: ReadonlySet<string>,
  next: ReadonlySet<string>,
): boolean {
  if (next.size <= previous.size) return false
  for (const key of previous) {
    if (!next.has(key)) return false
  }
  return true
}

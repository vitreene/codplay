import type { MaterializedAction } from '../../player/pipeline'
import type {
  MediaComponentSurface,
  MediaTransition,
} from '../../components/component-surface-types'
import type { MediaSync } from '../../components/media'
import type { Tween } from 'ace'

/** Compatibility name for the typed media surface consumed by media-sync. */
export type MediaSyncRuntimeComponent = MediaComponentSurface

/** Resolves a media surface for one mounted runtime item. */
export type MediaComponentSurfaceResolver = (
  runtimeItemId: string,
) => MediaComponentSurface | undefined

/** Logical playback states tracked independently from the native media node. */
type MediaLogicalState = 'idle' | 'playing' | 'paused' | 'stopped'

/** Mutable state for one media item during the lifetime of a player. */
export type MediaRuntimeState = {
  runtimeItemId: string
  storyId: string
  trackId: string
  trackActive: boolean
  sync: MediaSync
  /** Type of the perso: a `sound` reads the shared audio clock, a `media` its own element. */
  kind: 'media' | 'sound'
  /** Value of each animatable property before any transition, from the compiled initial. */
  baseValues: Readonly<Record<string, number>>
  logicalState: MediaLogicalState
  sequenceStartMs: number | null
  sourceStartMs: number
  sourceEndMs: number | null
  frozenMediaMs: number
  activationOrder: number
  needsResync: boolean
  /** Latest transition of each animated property, from the broadcasts replayed so far. */
  transitions: Map<string, ActiveTransition>
}

/** One property transition prepared by the common engine, with the scene time it started at. */
export type ActiveTransition = Readonly<{ tween: Tween; startMs: number }>

/** One compiled broadcast occurrence ordered for deterministic replay. */
export type BroadcastOccurrence = Readonly<{
  persoKey: string
  trackId: string
  trackActive: boolean
  action: MaterializedAction
  broadcast: BroadcastAction
}>

/** Supported media broadcast payload after boundary validation. */
export type BroadcastAction = Readonly<{
  /** Playback command; absent for a broadcast that only carries a transition. */
  type?: 'START' | 'RESUME' | 'PAUSE' | 'STOP'
  startAt?: number
  endAt?: number
  transition?: MediaTransition
}>

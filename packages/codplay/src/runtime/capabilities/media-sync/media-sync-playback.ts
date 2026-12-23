import { prepareTween, resolveTween } from 'ace'
import type {
  ActiveTransition,
  BroadcastOccurrence,
  MediaComponentSurfaceResolver,
  MediaRuntimeState,
  MediaSyncRuntimeComponent,
} from './media-sync-types'

const MEDIA_POSITION_TOLERANCE_MS = 150

/** Applies one broadcast occurrence to the corresponding logical media state. */
function applyBroadcastOccurrence(
  state: MediaRuntimeState | undefined,
  occurrence: BroadcastOccurrence,
  mediaById: Map<string, MediaRuntimeState>,
  getMediaComponent: MediaComponentSurfaceResolver,
  nextActivation: () => number,
): void {
  if (state === undefined) return
  state.trackId = occurrence.trackId
  state.trackActive = occurrence.trackActive
  const component = getMediaComponent(state.runtimeItemId)
  startTransitions(state, occurrence)
  if (occurrence.broadcast.type === undefined) return
  if (occurrence.broadcast.type === 'START') {
    if (state.sync === 'master') pausePreviousMasters(state, occurrence.action.startAt, mediaById, getMediaComponent)
    state.logicalState = 'playing'
    state.sequenceStartMs = occurrence.action.startAt
    state.sourceStartMs = clampMediaMs(occurrence.broadcast.startAt ?? 0)
    state.sourceEndMs = occurrence.broadcast.endAt === undefined
      ? null
      : Math.max(state.sourceStartMs, clampMediaMs(occurrence.broadcast.endAt))
    state.frozenMediaMs = state.sourceStartMs
    state.activationOrder = nextActivation()
    state.needsResync = true
    component?.setPlaybackWindow?.(
      state.sourceStartMs,
      component === undefined ? state.sourceEndMs : resolveEffectiveEndMs(state, component),
    )
    if (state.sync === 'independent') {
      component?.seekTo(state.sourceStartMs)
      component?.play()
      state.needsResync = false
    }
    return
  }

  if (occurrence.broadcast.type === 'RESUME') {
    if (state.logicalState !== 'paused') return
    state.logicalState = 'playing'
    state.sequenceStartMs = occurrence.action.startAt
    state.sourceStartMs = state.frozenMediaMs
    state.needsResync = true
    state.activationOrder = nextActivation()
    component?.setPlaybackWindow?.(
      state.sourceStartMs,
      component === undefined ? state.sourceEndMs : resolveEffectiveEndMs(state, component),
    )
    if (state.sync === 'independent') {
      component?.play()
      state.needsResync = false
    }
    return
  }

  if (occurrence.broadcast.type === 'PAUSE') {
    state.frozenMediaMs = state.sync === 'independent'
      ? component?.getCurrentTimeMs() ?? state.frozenMediaMs
      : resolveExpectedMediaMs(state, occurrence.action.startAt, getMediaComponent)
    state.logicalState = 'paused'
    state.needsResync = true
    if (state.sync === 'independent') {
      component?.pause()
      state.needsResync = false
    }
    return
  }

  state.frozenMediaMs = 0
  state.sourceStartMs = 0
  state.sourceEndMs = null
  state.logicalState = 'stopped'
  state.needsResync = true
  component?.setPlaybackWindow?.(0, null)
  if (state.sync === 'independent') {
    component?.stopAt(0)
    state.needsResync = false
  }
}

/**
 * Pauses the previously active masters a newly started master replaces. Sounds all read the
 * clock of the audio context: a sound master leaves the other sound masters playing. A media
 * master, on its own element clock, does not mix with any other master.
 */
function pausePreviousMasters(
  nextMaster: MediaRuntimeState,
  timelineMs: number,
  mediaById: Map<string, MediaRuntimeState>,
  getMediaComponent: MediaComponentSurfaceResolver,
): void {
  for (const previous of mediaById.values()) {
    if (previous === nextMaster || previous.sync !== 'master' || previous.logicalState !== 'playing') continue
    if (previous.kind === 'sound' && nextMaster.kind === 'sound') continue
    previous.frozenMediaMs = resolveExpectedMediaMs(previous, timelineMs, getMediaComponent)
    previous.logicalState = 'paused'
    previous.needsResync = true
    getMediaComponent(previous.runtimeItemId)?.pause()
  }
}

/** Applies newly entered broadcast occurrences without resetting other media. */
export function applyBroadcastOccurrences(
  occurrences: readonly BroadcastOccurrence[],
  mediaById: Map<string, MediaRuntimeState>,
  getMediaComponent: MediaComponentSurfaceResolver,
  nextActivation: () => number,
): void {
  for (const occurrence of occurrences) {
    applyBroadcastOccurrence(
      mediaById.get(occurrence.persoKey),
      occurrence,
      mediaById,
      getMediaComponent,
      nextActivation,
    )
  }
}

/**
 * Synchronizes every media component against one absolute player position. Returns
 * whether a sound gave up waiting for its audio output while the scene plays.
 */
export function syncTimeline(
  timelineMs: number,
  playbackState: 'playing' | 'paused',
  mediaById: ReadonlyMap<string, MediaRuntimeState>,
  getMediaComponent: MediaComponentSurfaceResolver,
): boolean {
  let awaitingOutput = false
  for (const state of mediaById.values()) {
    const component = getMediaComponent(state.runtimeItemId)
    if (component === undefined) continue

    applyMediaTransition(state, timelineMs, component)

    if (state.sync === 'independent') continue

    if (state.logicalState === 'idle') {
      if (state.needsResync) {
        component.stopAt(0)
        state.needsResync = false
      }
      continue
    }

    if (state.logicalState === 'stopped') {
      if (state.needsResync || isEngaged(component)) {
        component.stopAt(state.frozenMediaMs)
        state.needsResync = false
      }
      continue
    }

    if (state.logicalState === 'paused') {
      if (state.needsResync || shouldReconcileFrozenPosition(component.getCurrentTimeMs(), state.frozenMediaMs)) {
        component.seekTo(state.frozenMediaMs)
      }
      if (isEngaged(component)) component.pause()
      state.needsResync = false
      continue
    }

    const expectedMediaMs = resolveExpectedMediaMs(state, timelineMs, getMediaComponent)
    const effectiveEndMs = resolveEffectiveEndMs(state, component)
    const nativeMediaHasEnded = playbackState === 'playing'
      && !state.needsResync
      && effectiveEndMs !== null
      && component.isPaused()
      && component.getCurrentTimeMs() >= effectiveEndMs
    if (effectiveEndMs !== null && (expectedMediaMs >= effectiveEndMs || nativeMediaHasEnded)) {
      state.logicalState = 'stopped'
      state.frozenMediaMs = effectiveEndMs
      component.stopAt(effectiveEndMs)
      state.needsResync = false
      continue
    }

    if (playbackState === 'playing') {
      // A playing master is the source of the logical clock. It must not be
      // seeked from the ticker-derived position during ordinary playback. A sound
      // that gave up waiting for its audio output has no clock: it joins where the scene is.
      if (state.needsResync || component.isAwaitingOutput?.()) component.seekTo(expectedMediaMs)
      if (component.isPaused()) component.play()
      awaitingOutput ||= component.isAwaitingOutput?.() === true
    } else {
      if (state.needsResync || shouldReconcileFrozenPosition(component.getCurrentTimeMs(), expectedMediaMs)) {
        component.seekTo(expectedMediaMs)
      }
      if (isEngaged(component)) component.pause()
      state.frozenMediaMs = expectedMediaMs
    }
    state.needsResync = false
  }
  return awaitingOutput
}

/** Whether the surface plays or has a play request pending, so a pause or stop must reach it. */
function isEngaged(component: MediaSyncRuntimeComponent): boolean {
  return !component.isPaused() || component.isAwaitingOutput?.() === true
}

/** Pauses active native media before a seek reconstructs the solved scene. */
export function pauseActivePlayback(
  timelineMs: number,
  mediaById: ReadonlyMap<string, MediaRuntimeState>,
  getMediaComponent: MediaComponentSurfaceResolver,
): void {
  for (const state of mediaById.values()) {
    if (state.sync === 'independent') continue
    if (state.logicalState === 'idle' || state.logicalState === 'stopped') continue
    state.frozenMediaMs = resolveExpectedMediaMs(state, timelineMs, getMediaComponent)
    state.logicalState = 'paused'
    state.needsResync = true
    getMediaComponent(state.runtimeItemId)?.pause()
  }
}

/**
 * Reads the logical clock from the active masters, the most recently activated first: the first
 * one still playing within its window gives the time; without one, the ticker does.
 */
export function resolveTimelineFromMaster(
  fallbackTimelineMs: number,
  mediaById: ReadonlyMap<string, MediaRuntimeState>,
  getMediaComponent: MediaComponentSurfaceResolver,
): number {
  const activeMasters = [...mediaById.values()]
    .filter((state) => state.sync === 'master' && state.logicalState === 'playing' && state.trackActive)
    .sort((left, right) => right.activationOrder - left.activationOrder)
  for (const master of activeMasters) {
    const resolved = resolveMasterTimelineMs(master, getMediaComponent)
    if (resolved !== undefined) return resolved
  }
  return fallbackTimelineMs
}

/** The scene time one master gives, or undefined when it does not play within its window. */
function resolveMasterTimelineMs(
  master: MediaRuntimeState,
  getMediaComponent: MediaComponentSurfaceResolver,
): number | undefined {
  if (master.sequenceStartMs === null) return undefined
  const component = getMediaComponent(master.runtimeItemId)
  if (component === undefined || component.isPaused()) return undefined
  const currentMediaMs = component.getCurrentTimeMs()
  const effectiveEndMs = resolveEffectiveEndMs(master, component)
  if (effectiveEndMs !== null && currentMediaMs >= effectiveEndMs) return undefined
  const resolved = master.sequenceStartMs + (currentMediaMs - master.sourceStartMs)
  return Number.isFinite(resolved) && resolved >= 0 ? resolved : undefined
}

/** Applies a complete reset for initialization, seek replay, or non-monotonic changes. */
function resetPlaybackStates(
  mediaById: ReadonlyMap<string, MediaRuntimeState>,
  getMediaComponent: MediaComponentSurfaceResolver,
): void {
  for (const state of mediaById.values()) {
    if (state.sync === 'independent') continue
    const component = getMediaComponent(state.runtimeItemId)
    if (state.logicalState !== 'idle') component?.pause()
    component?.setPlaybackWindow?.(0, null)
    state.logicalState = 'idle'
    state.sequenceStartMs = null
    state.sourceStartMs = 0
    state.sourceEndMs = null
    state.frozenMediaMs = 0
    state.activationOrder = 0
    state.needsResync = false
    if (state.transitions.size > 0) component?.applyTransition?.(state.baseValues)
    state.transitions.clear()
  }
}

/** Replays the active compiled broadcasts without recreating media components. */
export function replayBroadcastOccurrences(
  occurrences: readonly BroadcastOccurrence[],
  mediaById: Map<string, MediaRuntimeState>,
  getMediaComponent: MediaComponentSurfaceResolver,
  nextActivation: () => number,
): void {
  resetPlaybackStates(mediaById, getMediaComponent)
  applyBroadcastOccurrences(occurrences, mediaById, getMediaComponent, nextActivation)
}

/** Resolves one media position from its broadcast segment and the sequence clock. */
function resolveExpectedMediaMs(
  state: MediaRuntimeState,
  timelineMs: number,
  getMediaComponent: MediaComponentSurfaceResolver,
): number {
  if (state.sequenceStartMs === null) return state.frozenMediaMs
  const raw = state.sourceStartMs + (timelineMs - state.sequenceStartMs)
  const component = getMediaComponent(state.runtimeItemId)
  const end = state.sourceEndMs ?? (component === undefined ? null : component.getDurationMs())
  return clampMediaWindow(raw, state.sourceStartMs, end)
}

/**
 * Prepares the transitions of one occurrence with the common engine. A transition
 * without `from` starts from the value its property holds at that instant: the value
 * of a previous transition, or the initial value of the perso.
 */
function startTransitions(state: MediaRuntimeState, occurrence: BroadcastOccurrence): void {
  const startMs = occurrence.action.startAt
  for (const [property, spec] of Object.entries(occurrence.broadcast.transition ?? {})) {
    const previous = state.transitions.get(property)
    const from = spec.from ?? (previous === undefined ? state.baseValues[property] ?? 0 : resolveTransitionValue(previous, startMs))
    state.transitions.set(property, {
      tween: prepareTween({ from, to: spec.to, duration: spec.duration, ease: spec.ease ?? 'none' }),
      startMs,
    })
  }
}

/** Resolves one transition at a scene time; before its start it holds its first value. */
function resolveTransitionValue(transition: ActiveTransition, timelineMs: number): number {
  return resolveTween(transition.tween, timelineMs - transition.startMs) as number
}

/** Presents the transitioned properties of one media at the current scene time. */
function applyMediaTransition(
  state: MediaRuntimeState,
  timelineMs: number,
  component: MediaSyncRuntimeComponent,
): void {
  if (state.transitions.size === 0 || component.applyTransition === undefined) return
  component.applyTransition(Object.fromEntries(
    [...state.transitions].map(([property, transition]) => [property, resolveTransitionValue(transition, timelineMs)]),
  ))
}

/** Resolves the effective segment end from an explicit broadcast window or native duration. */
function resolveEffectiveEndMs(state: MediaRuntimeState, component: MediaSyncRuntimeComponent): number | null {
  const duration = component.getDurationMs()
  if (state.sourceEndMs === null) return duration
  return duration === null ? state.sourceEndMs : Math.min(state.sourceEndMs, duration)
}

/** Clamps one non-negative media position. */
function clampMediaMs(mediaMs: number): number {
  return Math.max(0, mediaMs)
}

/** Clamps one media position to its effective authored/native segment. */
function clampMediaWindow(mediaMs: number, startMs: number, endMs: number | null): number {
  const lower = Math.max(0, startMs)
  return endMs === null ? Math.max(lower, mediaMs) : Math.min(endMs, Math.max(lower, mediaMs))
}

/** Returns true when a paused media position needs boundary reconciliation. */
function shouldReconcileFrozenPosition(currentMs: number, expectedMs: number): boolean {
  return Math.abs(currentMs - expectedMs) > MEDIA_POSITION_TOLERANCE_MS
}

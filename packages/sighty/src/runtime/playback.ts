import type { CodPlayInstance } from 'codplay'
import type { MountedState } from './types'

/**
 * Reads the playback state of one occurrence: where its timeline is, at what
 * speed, and whether it was running. This is the only place that reads it, so
 * a captured state means the same thing wherever it is used (transition
 * rollback, mutation rollback, scene replacement).
 */
export function capturePlaybackState(instance: CodPlayInstance): MountedState {
  const state = instance.telco.getState()
  return {
    timelineMs: state.timelineMs,
    rate: state.rate,
    wasPlaying: state.status === 'playing' && !state.sequenceEnded,
  }
}

/**
 * Puts an occurrence back at a captured playback state: speed, then time, then
 * running or paused.
 */
export async function restorePlaybackState(instance: CodPlayInstance, playback: MountedState): Promise<void> {
  if (instance.telco.rate !== playback.rate) instance.telco.setRate(playback.rate)
  await instance.telco.seek(playback.timelineMs)
  if (playback.wasPlaying) await instance.telco.play()
}

/**
 * Bounds a captured playback state to the duration of the version that takes
 * its place: a time past the end of a shorter version becomes its end.
 */
export function clampPlaybackState(playback: MountedState, durationMs: number): MountedState {
  return { ...playback, timelineMs: Math.min(playback.timelineMs, durationMs) }
}

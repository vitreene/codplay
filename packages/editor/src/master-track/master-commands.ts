/**
 * Commands of the master track: pure `(scene, args) → scene` functions, run by the central command
 * facade like the other libraries. The master track holds the sound that conducts the scene: it
 * takes the duration of the scene while it is there, and gives it back to the author when cleared.
 */

import type { EditorScene, MasterRange } from '../app/commands/types'

/** The end of the master track in scene time, or null when it holds no sound. */
export function masterEndMs(scene: EditorScene): number | null {
  const ranges = scene.masterTrack?.ranges ?? []
  return ranges.length === 0 ? null : Math.max(...ranges.map((range) => range.startMs + range.durationMs))
}

/**
 * Lays a sound on the master track, from the start of the scene. The first state holds one sound:
 * clear the master before placing another. The scene takes its duration from the sound; the
 * author's duration is kept to come back to.
 */
export function placeMaster(scene: EditorScene, args: Pick<MasterRange, 'id' | 'mediaId' | 'source' | 'durationMs'>): EditorScene {
  if ((scene.masterTrack?.ranges.length ?? 0) > 0) throw new Error('placeMaster: the master track already holds a sound')
  if (!(args.durationMs > 0)) throw new Error(`placeMaster: the sound '${args.mediaId}' has no duration`)
  const range: MasterRange = { ...args, startMs: 0 }
  return {
    ...scene,
    masterTrack: { ranges: [range] },
    meta: { ...scene.meta, authorDurationMs: scene.meta.durationMs, durationMs: range.startMs + range.durationMs, durationSource: 'audio-primary' },
  }
}

/** Takes a sound off the master track; with the track empty, the scene goes back to the duration of the author. */
export function clearMaster(scene: EditorScene, args: { rangeId: string }): EditorScene {
  const ranges = (scene.masterTrack?.ranges ?? []).filter((range) => range.id !== args.rangeId)
  if (ranges.length === (scene.masterTrack?.ranges.length ?? 0)) throw new Error(`clearMaster: no sound '${args.rangeId}' on the master track`)
  const { masterTrack: _masterTrack, ...rest } = scene
  if (ranges.length > 0) return { ...scene, masterTrack: { ranges } }
  const { authorDurationMs, ...meta } = scene.meta
  return { ...rest, meta: { ...meta, durationMs: authorDurationMs ?? meta.durationMs, durationSource: 'arbitrary' } }
}

/** Sets the duration of the author; the scene shows it unless a master sound conducts the duration. */
export function setSceneDuration(scene: EditorScene, args: { durationMs: number }): EditorScene {
  if (scene.meta.durationSource === 'audio-primary') return { ...scene, meta: { ...scene.meta, authorDurationMs: args.durationMs } }
  return { ...scene, meta: { ...scene.meta, durationMs: args.durationMs } }
}

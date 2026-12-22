/** The persos of the master track: one native media per sound, which conducts the clock of the scene. */
import type { PersoDoc } from 'codplay'
import type { EditorScene } from '../app/commands/types'
import { EDITOR_V2_ROOT_PERSO_ID } from './types'

/** Id of the perso that plays a range of the master track; the player and the tests find it by it. */
export function masterPersoId(rangeId: string): string {
  return `master-${rangeId}`
}

/**
 * Builds a media perso and its start time for each sound of the master track. The sound starts at
 * its place in scene time, after the lead-in of the build. The media is a video element, which
 * will carry the subtitles of the voice; it shows nothing until they exist.
 */
export function buildMasterPersos(scene: EditorScene, preRollMs: number): Readonly<{
  persos: PersoDoc<'media'>[]
  eventimes: Array<{ name: string; startAt: number }>
}> {
  const ranges = scene.masterTrack?.ranges ?? []
  return {
    persos: ranges.map((range) => ({
      id: masterPersoId(range.id),
      name: masterPersoId(range.id),
      type: 'media',
      initial: {
        move: EDITOR_V2_ROOT_PERSO_ID,
        tag: 'video',
        src: range.source,
        sync: 'master',
        style: { display: 'none' },
      },
      actions: { [`${masterPersoId(range.id)}-start`]: { broadcast: { type: 'START' } } },
    })),
    eventimes: ranges.map((range) => ({ name: `${masterPersoId(range.id)}-start`, startAt: range.startMs + preRollMs })),
  }
}

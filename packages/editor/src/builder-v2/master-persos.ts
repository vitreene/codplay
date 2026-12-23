/** The persos of the master track: one sound per range, which conducts the clock of the scene. */
import type { PersoDoc } from 'codplay'
import type { EditorScene } from '../app/commands/types'

/** Id of the perso that plays a range of the master track; the player and the tests find it by it. */
export function masterPersoId(rangeId: string): string {
  return `master-${rangeId}`
}

/**
 * Builds a sound perso and its start time for each range of the master track. The sound starts at
 * its place in scene time, after the lead-in of the build. A sound has no element on the stage.
 */
export function buildMasterPersos(scene: EditorScene, preRollMs: number): Readonly<{
  persos: PersoDoc<'sound'>[]
  eventimes: Array<{ name: string; startAt: number }>
}> {
  const ranges = scene.masterTrack?.ranges ?? []
  return {
    persos: ranges.map((range) => ({
      id: masterPersoId(range.id),
      name: masterPersoId(range.id),
      type: 'sound',
      initial: { src: range.source, sync: 'master' },
      actions: { [`${masterPersoId(range.id)}-start`]: { broadcast: { type: 'START' } } },
    })),
    eventimes: ranges.map((range) => ({ name: `${masterPersoId(range.id)}-start`, startAt: range.startMs + preRollMs })),
  }
}

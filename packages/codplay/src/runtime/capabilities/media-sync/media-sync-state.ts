import type { CompiledScene } from '../../../scene/compiled'
import { buildTrackRegistry, resolveStoryTrackId } from '../../player/pipeline'
import type { SolvedPerso, SolvedScene } from '../../player/pipeline'
import type { MediaRuntimeState } from './media-sync-types'
import type { MediaSync } from '../../components/media'

/** Whether a perso type plays sound through the media surface and is driven by media-sync. */
export function isSoundPerso(type: string): boolean {
  return type === 'media' || type === 'sound'
}

/** Registers the media states visible in one solved scene without touching playback. */
export function initializeMediaStates(
  scene: SolvedScene,
  mediaById: Map<string, MediaRuntimeState>,
): void {
  const activeIds = new Set<string>()
  const tracks = buildTrackRegistry(scene.scene)
  for (const perso of Object.values(scene.persos)) {
    if (!isSoundPerso(perso.type)) continue
    activeIds.add(perso.key)
    const sync = readInitialSync(scene.scene, perso)
    const kind = perso.type === 'sound' ? 'sound' : 'media'
    const baseValues = readBaseValues(scene.scene, perso)
    const trackId = resolveStoryTrackId({ id: perso.storyId })
    const trackActive = tracks.tracks[trackId]?.active ?? true
    const previous = mediaById.get(perso.key)
    if (previous === undefined) {
      mediaById.set(perso.key, {
        runtimeItemId: perso.key,
        storyId: perso.storyId,
        trackId,
        trackActive,
        sync,
        kind,
        baseValues,
        logicalState: 'idle',
        sequenceStartMs: null,
        sourceStartMs: 0,
        sourceEndMs: null,
        frozenMediaMs: 0,
        activationOrder: 0,
        needsResync: false,
        transitions: new Map(),
      })
    } else {
      previous.storyId = perso.storyId
      previous.trackId = trackId
      previous.trackActive = trackActive
      previous.sync = sync
      previous.kind = kind
      previous.baseValues = baseValues
    }
  }
  for (const runtimeItemId of mediaById.keys()) {
    if (!activeIds.has(runtimeItemId)) mediaById.delete(runtimeItemId)
  }
}

/** Reads the clock relationship from the immutable compiled media declaration. */
export function readInitialSync(scene: CompiledScene, perso: SolvedPerso): MediaSync {
  return (readCompiledInitial(scene, perso)?.sync as MediaSync | undefined) ?? 'auto'
}

/** Value of each animatable property before any transition: the initial volume, full by default. */
function readBaseValues(scene: CompiledScene, perso: SolvedPerso): Readonly<Record<string, number>> {
  const volume = readCompiledInitial(scene, perso)?.volume
  return { volume: typeof volume === 'number' ? volume : 1 }
}

/** The compiled initial declaration of one solved perso. */
function readCompiledInitial(scene: CompiledScene, perso: SolvedPerso) {
  return scene.scene.stories[perso.storyId]?.persos.find((candidate) => candidate.id === perso.persoId)?.initial
}

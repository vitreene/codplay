import type { CodPlayInstance } from 'codplay'
import type { SightyMutationReloadPolicy } from '../types'
import type { ActiveSelection } from '../navigation/types'
import { assertRuntimeAlive, occurrenceKeyForSelection } from './helpers'
import { capturePlaybackState, clampPlaybackState, restorePlaybackState } from './playback'
import { RuntimeBindingManager } from './binding-manager'
import { RuntimePresentationManager } from './presentation-manager'
import { RuntimeSceneOccurrences } from './scene-occurrences'
import { RuntimeScenePreparation } from './scene-preparation'
import type { SceneEntry } from './scene-registry'
import type { SightyRuntimeState } from './state'
import type { MountedState } from './types'

/** Describes one occurrence that has been given the new version of its scene. */
type SwappedOccurrence = Readonly<{
  occurrenceKey: string
  current: CodPlayInstance
}>

/**
 * Replaces one scene by a new version of itself while it plays. A scene is
 * replaced occurrence by occurrence: the new version is prepared first, then
 * each mounted occurrence is exchanged for a new one in the same step, with no
 * transition and no overlap, and takes the playback state of the one it
 * replaces. Occurrences of other scenes are neither recreated nor moved in
 * time.
 *
 * The old occurrences stay alive until the request succeeds, so that a failed
 * request gives them back; the undo log holds that undo and the destruction.
 */
export class RuntimeSceneReplacement<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Prepares scene entries: compilation, libraries and stylesheets. */
  private readonly preparation: RuntimeScenePreparation<SceneKey, SlotName>
  /** Creates, finds and destroys the CodPlay occurrences of scenes. */
  private readonly occurrences: RuntimeSceneOccurrences<SceneKey, SlotName>
  /** Mounts and detaches the physical relations between occurrences and their hosts. */
  private readonly presentation: RuntimePresentationManager<SceneKey, SlotName>
  /** Opens and closes the event bindings between the runtime and the occurrences of the active selections. */
  private readonly bindings: RuntimeBindingManager<SceneKey, SlotName>

  /** Creates the replacement of one runtime over the classes it drives. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    preparation: RuntimeScenePreparation<SceneKey, SlotName>,
    occurrences: RuntimeSceneOccurrences<SceneKey, SlotName>,
    presentation: RuntimePresentationManager<SceneKey, SlotName>,
    bindings: RuntimeBindingManager<SceneKey, SlotName>,
  ) {
    this.state = state
    this.preparation = preparation
    this.occurrences = occurrences
    this.presentation = presentation
    this.bindings = bindings
  }

  /**
   * Replaces one scene. `compiled` is the entry of its new direct source, or
   * undefined when the source is deferred.
   *
   * With no mounted occurrence of the scene, only its entry changes, and the
   * occurrences it keeps unmounted are retired: they will be created again from
   * the new version when a view selects the scene. With mounted occurrences, the
   * new version is prepared, then every occurrence is exchanged:
   * - a mounted occurrence is replaced in its host and rebound, and takes the
   *   playback state of the old one according to the policy;
   * - an occurrence that is retained but not mounted is retired.
   *
   * A `reload` request recreates every occurrence anyway, so it only changes
   * the entry here.
   */
  async replace(
    sceneKey: SceneKey,
    compiled: SceneEntry<SceneKey> | undefined,
    policy: SightyMutationReloadPolicy,
  ): Promise<void> {
    const occurrenceKeys = this.occurrences.keysOf(sceneKey)
    const mounted = this.mountedOccurrences(sceneKey)
    if (policy === 'reload' || mounted.size === 0) {
      this.preparation.replaceEntry(sceneKey, compiled)
      if (policy !== 'reload') for (const occurrenceKey of occurrenceKeys) this.occurrences.retireInstance(occurrenceKey)
      return
    }

    const entry = await this.preparation.prepareReplacement(sceneKey, compiled)
    assertRuntimeAlive(this.state)

    const playbacks = new Map<string, MountedState>()
    for (const occurrenceKey of occurrenceKeys) {
      const instance = this.state.instances.get(occurrenceKey)
      if (instance === undefined || !mounted.has(occurrenceKey)) continue
      const playback = capturePlaybackState(instance)
      playbacks.set(occurrenceKey, playback)
      if (playback.wasPlaying) await instance.telco.pause()
    }
    assertRuntimeAlive(this.state)

    const swapped: SwappedOccurrence[] = []
    for (const occurrenceKey of occurrenceKeys) {
      const selection = mounted.get(occurrenceKey)
      if (selection === undefined && occurrenceKey !== this.occurrences.layoutOccurrenceKey()) {
        this.occurrences.retireInstance(occurrenceKey)
        continue
      }
      swapped.push(this.swap(occurrenceKey, sceneKey, entry, selection))
    }

    for (const { occurrenceKey, current } of swapped) {
      const playback = playbacks.get(occurrenceKey)
      if (playback !== undefined) await this.applyPolicy(current, playback, policy)
    }
  }

  /**
   * Exchanges one mounted occurrence for the one of the new version, in one
   * synchronous step: the new occurrence replaces the old one in its host (or,
   * for the layout, takes over the children of the old layout), then the binding
   * of the old occurrence is closed and that of the new one opened, so that the
   * events of the old one are ignored like those of a scene that left.
   */
  private swap(
    occurrenceKey: string,
    sceneKey: SceneKey,
    entry: SceneEntry<SceneKey>,
    selection: ActiveSelection<SceneKey, SlotName> | undefined,
  ): SwappedOccurrence {
    const { previous, current } = this.occurrences.replaceInstance(occurrenceKey, sceneKey, entry)
    if (selection === undefined) {
      this.presentation.rehost(previous.instanceId)
      const layoutPath = this.state.views.layoutEntry?.path ?? 'layout'
      this.bindings.closeBinding(layoutPath)
      this.bindings.openLayoutBinding()
    } else {
      this.presentation.swapChild(selection.slotAddress, current)
      this.bindings.closeBinding(selection.slotAddress)
      this.bindings.openBindings([selection])
    }
    return { occurrenceKey, current }
  }

  /**
   * Gives a new occurrence the playback state of the old one. `preserve` puts
   * it at the old local time, bounded to the new version's duration, and resumes
   * the playback that was running; `rewind` starts it from zero, in the same
   * running or paused state. Speed is kept in both cases.
   */
  private async applyPolicy(
    instance: CodPlayInstance,
    playback: MountedState,
    policy: SightyMutationReloadPolicy,
  ): Promise<void> {
    const durationMs = instance.telco.getState().durationMs
    await restorePlaybackState(
      instance,
      policy === 'rewind' ? { ...playback, timelineMs: 0 } : clampPlaybackState(playback, durationMs),
    )
  }

  /**
   * Finds the occurrences of one scene that are part of the composition: the
   * layout occurrence, mapped to no selection, and each selection of the scene,
   * mapped by occurrence key. Other occurrences of the scene are retained only.
   */
  private mountedOccurrences(sceneKey: SceneKey): Map<string, ActiveSelection<SceneKey, SlotName> | undefined> {
    const mounted = new Map<string, ActiveSelection<SceneKey, SlotName> | undefined>()
    if (this.state.views.layoutSceneKey() === sceneKey) mounted.set(this.occurrences.layoutOccurrenceKey(), undefined)
    for (const selection of this.state.machine.composition.selections.values()) {
      if (selection.sceneKey === sceneKey) mounted.set(occurrenceKeyForSelection(selection), selection)
    }
    return mounted
  }
}

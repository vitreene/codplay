import { buildComposition } from '../navigation/composition'
import { getStartEntry } from '../navigation/graph-index'
import { sameSelection, type CompositionTransition } from '../navigation/transition'
import type {
  ActiveComposition,
  ActiveSelection,
} from '../navigation/types'
import {
  occurrenceKeyForSelection,
  reportWarning,
} from './helpers'
import type {
  MountedState,
  PresentationRelation,
  ResolvedMount,
  SynchronizationResult,
} from './types'
import type { SightyRuntimeState } from './state'
import { RuntimeBindingManager } from './binding-manager'
import { RuntimePresentationManager } from './presentation-manager'
import { capturePlaybackState } from './playback'
import { RuntimeSceneOccurrences } from './scene-occurrences'

/** Owns logical composition calculation and delegates physical presentation. */
export class RuntimeCompositionManager<SceneKey extends string, SlotName extends string> {
  /** Shared state of the runtime this class belongs to. */
  private readonly state: SightyRuntimeState<SceneKey, SlotName>
  /** Creates and finds the occurrences of the scenes a composition selects. */
  private readonly scenes: RuntimeSceneOccurrences<SceneKey, SlotName>
  /** Opens and closes the event bindings between the runtime and the occurrences of the active selections. */
  private readonly bindings: RuntimeBindingManager<SceneKey, SlotName>
  /** Mounts and detaches the physical relations between occurrences and their hosts. */
  private readonly presentation: RuntimePresentationManager<SceneKey, SlotName>
  /** Tells the slot observers which scene a slot now shows. */
  private readonly notifySlotChange: (slotName: SlotName, sceneKey: SceneKey | undefined) => void
  /** Latest generation each slot address has used, so that a generation is never given twice. */
  private readonly generations = new Map<string, number>()

  /** Creates a composition manager with the binding and warning boundaries. */
  constructor(
    state: SightyRuntimeState<SceneKey, SlotName>,
    scenes: RuntimeSceneOccurrences<SceneKey, SlotName>,
    bindings: RuntimeBindingManager<SceneKey, SlotName>,
    presentation: RuntimePresentationManager<SceneKey, SlotName>,
    notifySlotChange: (slotName: SlotName, sceneKey: SceneKey | undefined) => void,
  ) {
    this.state = state
    this.scenes = scenes
    this.bindings = bindings
    this.presentation = presentation
    this.notifySlotChange = notifySlotChange
  }

  /** Builds the desired composition from the current branch and optional target. */
  buildDesiredComposition(
    target?: ActiveSelection<SceneKey, SlotName>,
  ): ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>> {
    const layoutEntry = this.state.views.requireLayoutEntry()
    const initialAnchor = this.state.views.requireInitialAnchor()
    const generations = new Map<string, number>()
    for (const slot of this.state.views.index.slots) {
      const current = this.state.machine.composition.selections.get(slot.address)
      generations.set(slot.address, current?.generation ?? this.nextGenerationNumber(slot.address))
    }
    return buildComposition(
      this.state.views.index,
      layoutEntry.path,
      initialAnchor,
      target,
      generations,
    )
  }

  /** Assigns the current generation to a route target before transition. */
  withCurrentGeneration(
    target: ActiveSelection<SceneKey, SlotName>,
  ): ActiveSelection<SceneKey, SlotName> {
    const current = this.state.machine.composition.selections.get(target.slotAddress)
    const generation = current !== undefined && sameSelection(current, target)
      ? current.generation
      : this.nextGenerationNumber(target.slotAddress)
    return { ...target, generation }
  }

  /** Returns the next monotone generation without mutating the counter. */
  nextGenerationNumber(slotAddress: string): number {
    const current = this.state.machine.composition.selections.get(slotAddress)?.generation ?? 0
    return Math.max(current, this.generations.get(slotAddress) ?? 0) + 1
  }

  /** Synchronizes physical mounts and commits one logical composition. */
  synchronizeComposition(
    desired: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>,
    transition: CompositionTransition<SceneKey, SlotName>,
    notify: boolean,
    options: Readonly<{ exitedStates?: ReadonlyMap<string, MountedState> }> = {},
  ): SynchronizationResult<SceneKey, SlotName> {
    const previous = this.state.machine.composition
    if (transition.entered.length === 0 && transition.exited.length === 0) {
      // A graph mutation can replace the selected views' action scopes while keeping their occurrences.
      const viewsChanged = [...desired].some(([address, selection]) => previous.selections.get(address)?.entry !== selection.entry)
      const next = viewsChanged ? { ...previous, revision: previous.revision + 1, selections: desired } : previous
      if (viewsChanged) this.state.machine.commitComposition(next)
      return { entered: [], previous, next }
    }

    const desiredMap = new Map(desired)
    const previousStates = options.exitedStates ?? this.captureExitedStates(transition.exited)
    const previousPresentation = this.presentation.capture()
    const enteredMounts = transition.entered.map((selection) => {
      this.scenes.createSelectionInstance(selection)
      return { selection, mount: this.presentation.resolveMount(selection) }
    })

    try {
      this.bindings.closeBindings(transition.exited)
      for (const { selection, mount } of enteredMounts) {
        const reusesRelation = this.presentation.canReuseSelection(selection, mount)
        const replacesActiveOutgoing = mount.replace !== undefined
          && this.presentation.canReplaceHost(mount.host, previous.selections, transition.exited)
        if (!reusesRelation && !replacesActiveOutgoing) this.presentation.detachForHost(mount.host)
        const effectiveMount = replacesActiveOutgoing || mount.replace === undefined
          ? mount
          : { host: mount.host, childInstanceId: mount.childInstanceId }
        this.mountSelection(selection, effectiveMount)
      }
      for (const exited of transition.exited) {
        if (!desiredMap.has(exited.slotAddress) && this.hasNoVisibleView(exited.slotAddress)) {
          this.presentation.detachEmptiedSlot(exited.slotAddress)
        }
      }
      this.state.machine.commitComposition({
        revision: previous.revision + 1,
        layoutPath: previous.layoutPath,
        selections: desiredMap,
      })
      this.bindings.openBindings(transition.entered)
      this.recordGenerations(desiredMap)
      const next = this.state.machine.composition
      if (notify) this.notifyCompositionChanges(previous, next)
      return { entered: transition.entered, previous, next }
    } catch (error: unknown) {
      this.restoreComposition(previous, previousStates, previousPresentation)
      throw error
    }
  }

  /**
   * Tells whether a declared slot holds no visible view. Such a slot has no
   * selection and shows nothing, unlike a slot whose branch is merely inactive,
   * which keeps its physical relation until the branch is active again.
   */
  private hasNoVisibleView(slotAddress: string): boolean {
    const slot = this.state.views.index.slotsByAddress.get(slotAddress)
    return slot !== undefined && getStartEntry(this.state.views.index, slot.graphPath) === undefined
  }

  /** Detaches all physical mounts without destroying scene occurrences. */
  detachAllMounts(): void {
    this.presentation.detachAll()
  }

  /** Captures the complete internal presentation for an operation snapshot. */
  capturePresentation(): readonly PresentationRelation<SceneKey, SlotName>[] {
    return this.presentation.capture()
  }

  /** Restores the complete internal presentation from an operation snapshot. */
  restorePresentation(
    relations: readonly PresentationRelation<SceneKey, SlotName>[],
  ): void {
    this.presentation.restore(relations)
  }

  /** Captures playback states needed when an outgoing transition is reverted. */
  captureExitedStates(
    selections: readonly ActiveSelection<SceneKey, SlotName>[],
  ): ReadonlyMap<string, MountedState> {
    const states = new Map<string, MountedState>()
    for (const selection of selections) {
      const instance = this.state.instances.get(occurrenceKeyForSelection(selection))
      if (instance === undefined) continue
      states.set(selection.slotAddress, capturePlaybackState(instance))
    }
    return states
  }

  /** Pauses every outgoing occurrence before its binding and mount are replaced. */
  async pauseExitedScenes(
    selections: readonly ActiveSelection<SceneKey, SlotName>[],
  ): Promise<void> {
    for (const selection of selections) {
      const instance = this.state.instances.get(occurrenceKeyForSelection(selection))
      if (instance === undefined) continue
      const state = instance.telco.getState()
      if (state.status !== 'playing' || state.sequenceEnded) continue
      try {
        await instance.telco.pause()
      } catch (error: unknown) {
        reportWarning('SIGHTY_PAUSE_FAILED', error)
      }
    }
  }

  /** Restores the previous physical and logical composition after a mount failure. */
  private restoreComposition(
    previous: ActiveComposition<SceneKey, SlotName>,
    previousStates: ReadonlyMap<string, MountedState>,
    previousPresentation: readonly PresentationRelation<SceneKey, SlotName>[],
  ): void {
    this.bindings.closeAllBindings()
    this.presentation.restore(previousPresentation)
    this.state.machine.restoreComposition(previous)
    try {
      this.bindings.openLayoutBinding()
      this.bindings.openBindings([...previous.selections.values()])
      for (const [slotAddress, state] of previousStates) {
        if (!state.wasPlaying) continue
        const selection = previous.selections.get(slotAddress)
        const instance = selection === undefined
          ? undefined
          : this.state.instances.get(occurrenceKeyForSelection(selection))
        if (instance !== undefined) {
          void instance.telco.play().catch((error: unknown) => reportWarning('SIGHTY_RESTORE_PLAY_FAILED', error))
        }
      }
    } catch (restoreError: unknown) {
      this.bindings.closeAllBindings()
      reportWarning('SIGHTY_COMPOSITION_RESTORE_FAILED', restoreError)
    }
  }

  /** Mounts one logical selection through CodPlay’s public instance relation. */
  mountSelection(
    selection: ActiveSelection<SceneKey, SlotName>,
    mount?: ResolvedMount,
  ): void {
    this.presentation.mountSelection(selection, mount)
  }

  /** Reports each changed public slot after a composition commit. */
  notifyCompositionChanges(
    previous: ActiveComposition<SceneKey, SlotName>,
    next: ActiveComposition<SceneKey, SlotName>,
  ): void {
    const addresses = new Set([...previous.selections.keys(), ...next.selections.keys()])
    for (const address of addresses) {
      const before = previous.selections.get(address)
      const after = next.selections.get(address)
      if (before !== undefined && after !== undefined && sameSelection(before, after)) continue
      const slotName = after?.slotName ?? before?.slotName
      if (slotName === undefined) continue
      this.notifySlotChange(slotName, after?.sceneKey)
    }
  }

  /** Records the latest generation used by every active selection. */
  private recordGenerations(selections: ReadonlyMap<string, ActiveSelection<SceneKey, SlotName>>): void {
    for (const [slotAddress, selection] of selections) {
      const current = this.generations.get(slotAddress) ?? 0
      if (selection.generation > current) this.generations.set(slotAddress, selection.generation)
    }
  }

  /** Forgets every generation used: the next composition starts again from the first. */
  forgetGenerations(): void {
    this.generations.clear()
  }

  /** Copies the generations used, for an operation snapshot. */
  captureGenerations(): ReadonlyMap<string, number> {
    return new Map(this.generations)
  }

  /** Puts back the generations an operation snapshot captured. */
  restoreGenerations(captured: ReadonlyMap<string, number>): void {
    this.generations.clear()
    for (const [slotAddress, generation] of captured) this.generations.set(slotAddress, generation)
  }

  /** Returns the scene currently selected in one public slot. */
  getMountedSceneKey(slotName: SlotName): SceneKey | undefined {
    return [...this.state.machine.composition.selections.values()]
      .find((selection) => selection.slotName === slotName)?.sceneKey
  }
}

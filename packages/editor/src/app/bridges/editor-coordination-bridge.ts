import { createActor, type Actor } from 'xstate'
import type {
  CodPlayInstance,
  CodPlaySnapshot,
  CodPlaySnapshotPatch,
  CodPlaySnapshotSetResult,
} from 'codplay'
import type { SequenceEditorController } from '../../sequence-editor/controller'
import type { StyleDefaultCapture } from '../../builder-v2/types'
import type { EditorScene } from '../commands/types'
import type { controllerMachine } from '../controller/controller-machine'
import type { PlaybackHandoffCommand } from '../controller/types'
import { decorEditSessionMachine, editRegistryKey, findDecorPreviewCandidate, type DecorPreviewCandidate } from './decor-edit/decor-edit-session-machine'
import {
  EditorPlayerCommandFacade,
  type EditorPlayerCommandResult,
  type EditorPlayerProgress,
  type EditorPlayerProgressListener,
  type EditorPlayerPresentationFrame,
  type EditorPlayerTransportListener,
  type EditorPlayerTransportState,
} from '../commands/editor-player-command-facade'

/** Transport port consumed by sequence-editor without exposing a CodPlay instance. */
export type EditorCoordinationTransport = Readonly<{
  getState: () => EditorPlayerTransportState | null
  getProgress: () => EditorPlayerProgress | null
  play: () => void
  pause: () => void
  rewind: () => void
  seek: (timelineMs: number) => void
  restartAt: (timelineMs: number) => Promise<void>
  setRate: (rate: number) => void
  onChange: (listener: EditorPlayerTransportListener) => () => void
  onProgress: (listener: EditorPlayerProgressListener) => () => void
}>

/** Logical snapshot port consumed by decor-editor and its Selection Frame integration. */
export type EditorCoordinationSnapshot = Readonly<{
  get: () => CodPlaySnapshot | null
  set: (patches: readonly CodPlaySnapshotPatch[]) => CodPlaySnapshotSetResult | null
  clear: () => void
}>

/** Numeric runtime pose port consumed by authoring overlays; it never exposes item DOM nodes. */
export type EditorCoordinationPresentation = Readonly<{
  get: () => EditorPlayerPresentationFrame | null
}>

/** Decor candidate handed from `decor-editor` to the timeline's keyframe creation. */
export type EditorDecorPreviewCandidate = DecorPreviewCandidate

/**
 * Port de handoff des previews de décor, sans accès à l'instance CodPlay. Les candidats sont les
 * éditions temporaires du registre de la session (M6b) : aucun état en double.
 */
export type EditorCoordinationDecorPreview = Readonly<{
  /** Retourne le candidat le plus proche dans la tolérance demandée. */
  getAt: (itemId: string, timeMs: number, toleranceMs?: number) => EditorDecorPreviewCandidate | null
  /** Raccourci de capture pour la grille de keyframes (demi-pas de 100 ms par défaut). */
  getForKeyframe: (itemId: string, timeMs: number) => EditorDecorPreviewCandidate | null
  /** Retire le candidat consommé par un keyframe : son édition temporaire est soldée. */
  clear: (itemId: string, timeMs: number) => void
}>

const KEYFRAME_PREVIEW_TOLERANCE_MS = 50

type SequenceReconciliationPort = Pick<SequenceEditorController, 'reconcilePlaybackTime' | 'seek' | 'getPlayheadMs' | 'getPlayRange'>

/** Internal editor handoff notification used to resynchronize decor before playback resumes. */
export type EditorPlaybackReconciledListener = (timelineMs: number) => void

/** DOM host port used only to mount editor overlays in the scene region. */
export type EditorSceneHostListener = (host: HTMLElement | null) => void

/**
 * Coordinates autonomous editor modules around the player command facade.
 * It owns no CodPlay instance and never writes the document model.
 */
export class EditorCoordinationBridge {
  readonly transport: EditorCoordinationTransport
  readonly snapshot: EditorCoordinationSnapshot
  readonly presentation: EditorCoordinationPresentation
  readonly decorPreview: EditorCoordinationDecorPreview
  /**
   * The Decor edit session shared by the Decor bridge (gestures, registry, preview) and the
   * timeline (candidates, deferred keyframe captures): one session of edition, one owner.
   */
  readonly editSession = createActor(decorEditSessionMachine).start()
  private sequence: SequenceReconciliationPort | null = null
  private sceneHost: HTMLElement | null = null
  private styleDefaultScene: EditorScene | null = null
  private styleDefaultsByItem: ReadonlyMap<string, StyleDefaultCapture> = new Map()
  private readonly sceneHostListeners = new Set<EditorSceneHostListener>()
  private readonly playbackReconciledListeners = new Set<EditorPlaybackReconciledListener>()
  private readonly machine: Actor<typeof controllerMachine>
  private readonly player: EditorPlayerCommandFacade
  private readonly stopHandoffSubscription: () => void

  /** Creates the bridge between the central controller and the player facade. */
  constructor(
    machine: Actor<typeof controllerMachine>,
    player: EditorPlayerCommandFacade,
  ) {
    this.machine = machine
    this.player = player
    this.transport = {
      getState: () => this.player.getState(),
      getProgress: () => this.player.getProgress(),
      play: () => this.requestPlay(),
      pause: () => this.requestPause(),
      rewind: () => this.requestRewind(),
      seek: (timelineMs) => this.requestSeek(timelineMs),
      restartAt: (timelineMs) => this.restartPlaybackAt(timelineMs),
      setRate: (rate) => { void this.execute({ type: 'setRate', rate }) },
      onChange: (listener) => this.player.onTransportChange(listener),
      onProgress: (listener) => this.player.onPlaybackProgress(listener),
    }
    this.snapshot = {
      get: () => this.player.getSnapshot(),
      set: (patches) => this.player.setSnapshot(patches),
      clear: () => this.player.clearSnapshot(),
    }
    this.presentation = {
      get: () => this.player.getPresentationFrame(),
    }
    const registry = () => this.editSession.getSnapshot().context.registry
    this.decorPreview = {
      getAt: (itemId, timeMs, toleranceMs = 1) => findDecorPreviewCandidate(registry(), itemId, timeMs, toleranceMs),
      getForKeyframe: (itemId, timeMs) => findDecorPreviewCandidate(registry(), itemId, timeMs, KEYFRAME_PREVIEW_TOLERANCE_MS),
      clear: (itemId, timeMs) => {
        const key = editRegistryKey(itemId, timeMs)
        if (registry().get(key)?.temporary === true) this.editSession.send({ type: 'REGISTRY_SET', key, state: null })
      },
    }
    const handoffSubscription = machine.on('playbackHandoffRequested', ({ command }) => {
      void this.handOffPlayback(command)
    })
    this.stopHandoffSubscription = () => handoffSubscription.unsubscribe()
  }

  /** Registers the sequence model as the owner of the author playhead. */
  attachSequenceEditor(sequence: SequenceReconciliationPort): void {
    this.sequence = sequence
  }

  /** Reads the author playhead, owned by the sequence editor; 0 while no timeline is attached. */
  getAuthorTimeMs(): number {
    return this.sequence?.getPlayheadMs() ?? 0
  }

  /** Publishes the stable scene-region host to editor overlays without exposing the player. */
  bindSceneHost(host: HTMLElement): void {
    this.sceneHost = host
    for (const listener of this.sceneHostListeners) listener(host)
  }

  /** Removes the scene-region host only when it is the currently bound host. */
  unbindSceneHost(host: HTMLElement): void {
    if (this.sceneHost !== host) return
    this.sceneHost = null
    for (const listener of this.sceneHostListeners) listener(null)
  }

  /** Returns the current overlay host, never a player item node. */
  getSceneHost(): HTMLElement | null {
    return this.sceneHost
  }

  /** Publishes the transient CSS defaults used by the current compiled scene's ACE tweens. */
  bindStyleDefaults(
    scene: EditorScene,
    defaultsByItem: ReadonlyMap<string, StyleDefaultCapture>,
  ): void {
    this.styleDefaultScene = scene
    this.styleDefaultsByItem = defaultsByItem
  }

  /** Reads measured tween endpoints only for the exact scene revision that produced them. */
  getStyleDefaults(scene: EditorScene, itemId: string): StyleDefaultCapture | undefined {
    if (this.styleDefaultScene !== scene) return undefined
    return this.styleDefaultsByItem.get(itemId)
  }

  /** Subscribes to scene-host lifecycle changes and immediately reports the current host. */
  onSceneHostChange(listener: EditorSceneHostListener): () => void {
    this.sceneHostListeners.add(listener)
    listener(this.sceneHost)
    return () => { this.sceneHostListeners.delete(listener) }
  }

  /** Binds the current V2 player to the separate player facade. */
  bindPlayer(instance: CodPlayInstance, preRollMs: number, authorDurationMs: number): void {
    this.player.bind(instance, preRollMs, authorDurationMs)
  }

  /** Removes the current V2 player binding while keeping the coordination object alive. */
  unbindPlayer(): void {
    this.player.unbind()
  }

  /** Sends the author seek intention to the controller; the scene bridge executes it. */
  requestSeek(timelineMs: number): void {
    this.machine.send({ type: 'SEEK', timelineMs })
  }

  /** Reports the end of an author scrub so the controller can derive keyframe selection once. */
  requestSeekRelease(timelineMs: number): void {
    this.machine.send({ type: 'SEEK_RELEASED', timelineMs })
  }

  /** Moves the sequence editor's author-owned playhead before relaying its seek to the player. */
  requestAuthorSeek(timelineMs: number): void {
    if (this.sequence !== null) {
      this.sequence.seek(timelineMs)
      return
    }
    // Keep non-mounted/unit-test integrations functional; the mounted sequence editor is the
    // normal owner and emits the same `requestSeek` callback through its bridge.
    this.requestSeek(timelineMs)
  }

  /** Requests play after giving the controller the chance to flush pending document edits. */
  requestPlay(): void {
    this.machine.send({ type: 'TELCO_ACTION_REQUEST' })
  }

  /**
   * Loops a playing scene: seeks the player (which pauses it) and plays on from there. The controller
   * stays in `playing`: the author's Play has not ended, so no handoff and no document phase change.
   */
  async restartPlaybackAt(timelineMs: number): Promise<void> {
    const sought = await this.execute({ type: 'seek', timelineMs })
    if (sought.ok) await this.execute({ type: 'play' })
  }

  /** Sends the author pause intention; the controller decides when playback ends. */
  requestPause(): void {
    this.machine.send({ type: 'TELCO_PAUSE_REQUEST' })
  }

  /** Sends the author rewind intention through the same handoff as pause. */
  requestRewind(): void {
    this.machine.send({ type: 'TELCO_REWIND_REQUEST' })
  }

  /** Subscribes to the one-shot player-to-author time handoff after pause or rewind. */
  onPlaybackReconciled(listener: EditorPlaybackReconciledListener): () => void {
    this.playbackReconciledListeners.add(listener)
    return () => { this.playbackReconciledListeners.delete(listener) }
  }

  /** Executes one command through the player facade and exposes its checked result to callers. */
  execute(command: Parameters<EditorPlayerCommandFacade['execute']>[0]): Promise<EditorPlayerCommandResult> {
    return this.player.execute(command)
  }

  /** Subscribes to the acknowledgement emitted after the V2 seek has been applied. */
  onSeekApplied(listener: () => void): () => void {
    const subscription = this.machine.on('seekApplied', listener)
    return () => subscription.unsubscribe()
  }

  /** Releases bridge subscriptions and the module references it owns. */
  destroy(): void {
    this.stopHandoffSubscription()
    this.editSession.stop()
    this.sequence = null
    this.sceneHost = null
    this.styleDefaultScene = null
    this.styleDefaultsByItem = new Map()
    this.sceneHostListeners.clear()
    this.playbackReconciledListeners.clear()
  }

  /** Applies one checked player time to the autonomous sequence and its editor projections. */
  private reconcilePlaybackTime(timelineMs: number): void {
    this.sequence?.reconcilePlaybackTime(timelineMs)
    for (const listener of this.playbackReconciledListeners) listener(timelineMs)
  }

  /** Clamps a natural pause to the active play range end, else to the authored scene boundary (no virtual capsule tails). */
  private clampPauseTimeline(timelineMs: number): number {
    const durationMs = this.machine.getSnapshot().context.scene?.meta.durationMs
    if (durationMs === undefined || !Number.isFinite(durationMs)) return timelineMs
    const endMs = Math.min(durationMs, this.sequence?.getPlayRange()?.outMs ?? durationMs)
    return Math.max(0, Math.min(timelineMs, endMs))
  }

  /** Stops the player for the controller, adopts the resulting time, then reports the handoff. */
  private async handOffPlayback(command: PlaybackHandoffCommand): Promise<void> {
    const result = await this.execute({ type: command })
    if (!result.ok) {
      // Without a bound player there is nothing to stop; any other failure leaves playback running.
      if (result.code === 'PLAYER_NOT_BOUND') this.machine.send({ type: 'PLAYBACK_HANDED_OFF' })
      return
    }
    const timelineMs = this.clampPauseTimeline(result.progress.timelineMs)
    // A virtual capsule outro can extend past author time; use the existing seek once to clamp it.
    if (timelineMs !== result.progress.timelineMs) await this.execute({ type: 'seek', timelineMs })
    this.reconcilePlaybackTime(timelineMs)
    this.machine.send({ type: 'PLAYBACK_HANDED_OFF', timelineMs })
  }
}

import { createActor } from 'xstate'
import {
  sequenceEditorMachine,
  applySnapToMs,
  type MachineContext,
  type MachineViewport,
  type MachineSelection,
  type PlayRange,
  type CentralSelectionEcho,
} from './machine'
import type {
  EditorScene, Item, Transition, LayoutProfile, DisplayConfig, Waveform,
} from './types'
import { resolveKeyframeChannel } from './types'
import type { Command } from '../app/controller/types'
import { timeToPixel, pixelToTime } from './render/geometry'
import { createId } from '../app/commands/ids'
import { MIN_PLAY_RANGE_MS, ZOOM_FIT_MARGIN } from './constants'

// ─── Public snapshot type ────────────────────────────────────────────────────

export type SequenceEditorSnapshot = {
  context: MachineContext
  value: string
}

export type Unsubscribe = () => void

// ─── Default empty scene ─────────────────────────────────────────────────────

function emptyScene(): EditorScene {
  return {
    id: createId('scene'),
    meta: {
      title: 'Untitled',
      durationMs: 10000,
      durationSource: 'arbitrary',
      timeUnit: 's',
      capsuleOrder: 'forward',
    },
    items: [],
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
  }
}

/** Returns the real entry/exit keyframes used by the V2 clip controls. */
function timelineBoundaryKeyframes(item: Item): { first?: Item['keyframes'][number]; last?: Item['keyframes'][number] } {
  const keyframes = [...item.keyframes]
    .filter((keyframe) => resolveKeyframeChannel(keyframe) === 'pose')
    .sort((left, right) => left.timeMs - right.timeMs)
  return {
    first: keyframes[0],
    last: keyframes.length > 1 ? keyframes.at(-1) : undefined,
  }
}

// ─── Controller ──────────────────────────────────────────────────────────────

export class SequenceEditorController {
  private actor: ReturnType<typeof createActor<typeof sequenceEditorMachine>>

  constructor(initialScene?: EditorScene) {
    const scene = initialScene ?? emptyScene()
    this.actor = createActor(sequenceEditorMachine, { input: { scene } })
    this.actor.start()
  }

  destroy(): void {
    this.actor.stop()
  }

  // ── Subscription ────────────────────────────────────────────────────────────

  subscribe(callback: (snapshot: SequenceEditorSnapshot) => void): () => void {
    callback(this.getSnapshot())
    const sub = this.actor.subscribe(s => {
      callback({ context: s.context, value: String(s.value) })
    })
    return () => sub.unsubscribe()
  }

  getSnapshot(): SequenceEditorSnapshot {
    const s = this.actor.getSnapshot()
    return { context: s.context, value: String(s.value) }
  }

  // ── Émission vers le contrôleur central (§"unicité de la source" — cette machine ne possède
  // plus `scene`/`selection`, elle émet ce qui a changé) ────────────────────────────────────────

  /** Une ou plusieurs commandes à appliquer via `RUN_COMMAND`/`RUN_TRANSACTION` central. */
  onCommand(cb: (commands: Command[]) => void): Unsubscribe {
    const sub = this.actor.on('commandBatch', (e) => {
      if (e.commands.length > 0) cb(e.commands)
    })
    return () => sub.unsubscribe()
  }

  /** Entry and exit of an editing gesture of the timeline (keyframe drag, range drawing). */
  onEditGesture(cb: (active: boolean) => void): Unsubscribe {
    const sub = this.actor.on('editGestureChanged', (e) => cb(e.active))
    return () => sub.unsubscribe()
  }

  /** The playhead must be presented by the player at this time (an author seek, never an adopted playback time). */
  onPlayheadRelay(cb: (timeMs: number) => void): Unsubscribe {
    const sub = this.actor.on('playheadRelayed', (e) => cb(e.timeMs))
    return () => sub.unsubscribe()
  }

  /** The playing player reached its end and the range loops: playback restarts at this time. */
  onLoopRestart(cb: (inMs: number) => void): Unsubscribe {
    const sub = this.actor.on('loopRestartRequested', (e) => cb(e.inMs))
    return () => sub.unsubscribe()
  }

  /** The playing player reached its end and nothing loops: playback pauses. */
  onPauseRequest(cb: () => void): Unsubscribe {
    const sub = this.actor.on('pauseRequested', () => cb())
    return () => sub.unsubscribe()
  }

  /** Intention de sélection — le contrôleur central reste l'unique possesseur de `selection`. */
  onSelectionRequest(cb: (itemIds: string[], keyframeId?: string) => void): Unsubscribe {
    const sub = this.actor.on('selectionRequested', (e) => cb(e.itemIds, e.keyframeId))
    return () => sub.unsubscribe()
  }

  /**
   * Écho autoritaire du contrôleur central après un commit — remplace `scene`/`selection` SANS
   * toucher playhead/geste en cours (`SCENE.SYNC`, distinct de `deserialize()`/`SCENE.LOAD` qui
   * réinitialise tout : réservé au chargement d'un document DIFFÉRENT, jamais appelé ici).
   */
  syncFromCenter(scene: EditorScene, selection: CentralSelectionEcho): void {
    this.send({ type: 'SCENE.SYNC', scene, selection })
  }

  // ── Context accessors ───────────────────────────────────────────────────────

  getScene(): EditorScene        { return this.actor.getSnapshot().context.scene }
  getViewport(): MachineViewport { return this.actor.getSnapshot().context.viewport }
  getPlayheadMs(): number        { return this.actor.getSnapshot().context.playheadMs }
  getSelection(): MachineSelection { return this.actor.getSnapshot().context.selection }

  private send(event: Parameters<typeof this.actor.send>[0]): void {
    this.actor.send(event)
  }

  // ── Viewport ────────────────────────────────────────────────────────────────

  zoom(factor: number, focusPx?: number): void {
    const vp = this.getViewport()
    const ppm = vp.pixelsPerMs > 0 ? vp.pixelsPerMs : 0.001
    const focusMs = focusPx !== undefined
      ? vp.startMs + focusPx / ppm
      : vp.startMs + vp.viewWidthPx / (2 * ppm)
    this.send({ type: 'VIEWPORT.ZOOM', factor, focusMs })
  }

  /**
   * Fixe le zoom à une valeur absolue (px/s) en ancrant sur le bord gauche du
   * viewport (`focusPx = 0`). À utiliser pour les sliders — évite la dérive
   * du `startMs` quand le centre calculé dépasse la durée de la scène.
   */
  setZoom(pxPerSec: number): void {
    const currentPxPerSec = this.getViewport().pixelsPerMs * 1000
    if (Math.abs(currentPxPerSec - pxPerSec) < 0.01) return
    this.zoom(pxPerSec / currentPxPerSec, 0)
  }

  /** Positionne le viewport sur un startMs absolu — utilisé par la scrollbar. */
  scrollToMs(startMs: number): void {
    this.send({ type: 'VIEWPORT.SCROLL', startMs })
  }

  /** Démarre un pan pointer-driven. pointerPx = clientX au moment du pointerdown. */
  panStart(pointerPx: number): void {
    this.send({ type: 'VIEWPORT.PAN_START', pointerPx })
  }

  /** Continue le pan. pointerPx = clientX courant. */
  panMove(pointerPx: number): void {
    this.send({ type: 'VIEWPORT.PAN_MOVE', pointerPx })
  }

  /** Termine le pan. */
  panEnd(): void {
    this.send({ type: 'VIEWPORT.PAN_END' })
  }

  /** deltaPx > 0 → avance dans le temps (scroll vers la droite) */
  pan(deltaPx: number): void {
    this.send({ type: 'VIEWPORT.PAN_START', pointerPx: 0 })
    this.send({ type: 'VIEWPORT.PAN_MOVE', pointerPx: -deltaPx })
    this.send({ type: 'VIEWPORT.PAN_END' })
  }

  setViewMode(mode: 'full-sequence' | 'text-priority'): void {
    this.send({ type: 'VIEWPORT.SET_MODE', mode })
  }

  notifyResize(widthPx: number, heightPx: number): void {
    this.send({ type: 'VIEWPORT.RESIZE', widthPx, heightPx })
  }

  setLayoutProfile(profile: LayoutProfile): void {
    this.send({ type: 'VIEWPORT.SET_LAYOUT_PROFILE', profile })
  }

  setDisplayConfig(config: Partial<DisplayConfig>): void {
    const current = this.actor.getSnapshot().context.displayConfig
    this.send({ type: 'VIEWPORT.SET_DISPLAY_CONFIG', config: { ...current, ...config } })
  }

  // ── Playhead ────────────────────────────────────────────────────────────────

  seek(timeMs: number): void { this.send({ type: 'PLAYHEAD.SET', timeMs }) }

  /** Presents the current playhead to the player, whether or not it was already relayed. */
  relayPlayhead(): void { this.send({ type: 'PLAYHEAD.RELAY' }) }

  /** Stop: the playhead goes to `timeMs` and the player presents it, unless it is idle on that time already. */
  stopPlayhead(timeMs: number, presentedByPlayer: boolean): void {
    this.send({ type: 'PLAYHEAD.STOP', timeMs, presentedByPlayer })
  }

  /** The playing player reached the end of the range (of the scene without a range). */
  reachPlaybackEnd(): void { this.send({ type: 'PLAYBACK.END_REACHED' }) }

  /** The loop restart the machine asked for is over. */
  endLoopRestart(): void { this.send({ type: 'LOOP.RESTART_DONE' }) }

  /** Adopts one player time at the end of a transport handoff without emitting a seek. */
  reconcilePlaybackTime(timelineMs: number): void {
    this.send({ type: 'PLAYHEAD.RECONCILE', timelineMs })
  }

  // ── Play range ───────────────────────────────────────────────────────────────

  setPlayRange(inMs: number, outMs: number): void {
    const clamped = {
      inMs: Math.max(0, Math.min(inMs, outMs)),
      outMs: Math.min(outMs, this.getScene().meta.durationMs),
    }
    if (clamped.outMs - clamped.inMs < MIN_PLAY_RANGE_MS) return
    this.send({ type: 'PLAYRANGE.SET', inMs: clamped.inMs, outMs: clamped.outMs })
  }

  clearPlayRange(): void {
    this.send({ type: 'PLAYRANGE.CLEAR' })
  }

  /**
   * Sets the range start at the playhead. The end stays when it lies after the playhead; otherwise
   * (no range, or a playhead past the end) the range runs to the scene end.
   */
  markPlayRangeIn(): void {
    const headMs = this.getPlayheadMs()
    const outMs = this.getPlayRange()?.outMs
    this.setPlayRange(headMs, outMs !== undefined && outMs > headMs ? outMs : this.getScene().meta.durationMs)
  }

  /**
   * Sets the range end at the playhead. The start stays when it lies before the playhead; otherwise
   * (no range, or a playhead before the start) the range starts at zero.
   */
  markPlayRangeOut(): void {
    const headMs = this.getPlayheadMs()
    const inMs = this.getPlayRange()?.inMs
    this.setPlayRange(inMs !== undefined && inMs < headMs ? inMs : 0, headMs)
  }

  /** Drags one range edge to a time, keeping at least the shortest range between the two edges. */
  movePlayRangeEdge(edge: 'in' | 'out', timeMs: number): void {
    const range = this.getPlayRange()
    if (range === null) return
    if (edge === 'in') this.setPlayRange(Math.min(timeMs, range.outMs - MIN_PLAY_RANGE_MS), range.outMs)
    else this.setPlayRange(range.inMs, Math.max(timeMs, range.inMs + MIN_PLAY_RANGE_MS))
  }

  toggleLoopPlayRange(): void {
    this.send({ type: 'PLAYRANGE.LOOP_TOGGLE' })
  }

  isLoopingPlayRange(): boolean {
    return this.actor.getSnapshot().context.loopPlayRange
  }

  getPlayRange(): PlayRange | null {
    return this.actor.getSnapshot().context.playRange
  }

  // ── Follow playhead ──────────────────────────────────────────────────────────

  toggleFollowPlayhead(): void {
    this.send({ type: 'FOLLOW.TOGGLE' })
  }

  isFollowingPlayhead(): boolean {
    return this.actor.getSnapshot().context.followPlayhead
  }

  // ── Zoom to range ────────────────────────────────────────────────────────────

  zoomToRange(): void {
    const range = this.getPlayRange()
    if (!range) return
    const { viewWidthPx } = this.getViewport()
    const durationMs = range.outMs - range.inMs
    if (durationMs <= 0) return
    const newPixelsPerMs = viewWidthPx / durationMs
    this.send({ type: 'VIEWPORT.ZOOM', factor: newPixelsPerMs / this.getViewport().pixelsPerMs, focusMs: range.inMs })
    this.send({ type: 'VIEWPORT.SCROLL', startMs: range.inMs })
  }

  /**
   * Frames what the author is looking at: the life of the selected item, from its first to its
   * last keyframe (or its capsule-timed bounds), else the whole scene.
   */
  zoomToFit(): void {
    const { scene, selection, virtualKeyframes } = this.actor.getSnapshot().context
    const item = selection.trackId === null ? undefined : scene.items.find((candidate) => candidate.id === selection.trackId)
    const times = item === undefined ? [] : [
      ...item.keyframes.map((keyframe) => keyframe.timeMs),
      ...virtualKeyframes.filter((keyframe) => keyframe.trackId === item.id).map((keyframe) => keyframe.timeMs),
    ]
    if (times.length < 2 || Math.min(...times) === Math.max(...times)) this.zoomToSpan(0, scene.meta.durationMs)
    else this.zoomToSpan(Math.min(...times), Math.max(...times))
  }

  /** Zooms so that `inMs`–`outMs` fills the view with a small margin, centred when the zoom reaches its bound. */
  private zoomToSpan(inMs: number, outMs: number): void {
    const durationMs = outMs - inMs
    if (durationMs <= 0) return
    const { viewWidthPx, pixelsPerMs } = this.getViewport()
    const newPixelsPerMs = (viewWidthPx * (1 - 2 * ZOOM_FIT_MARGIN)) / durationMs
    this.send({ type: 'VIEWPORT.ZOOM', factor: newPixelsPerMs / pixelsPerMs, focusMs: inMs })
    const shown = this.getViewport()
    this.send({ type: 'VIEWPORT.SCROLL', startMs: (inMs + outMs) / 2 - shown.viewWidthPx / (2 * shown.pixelsPerMs) })
  }

  // ── Clip draw ────────────────────────────────────────────────────────────────

  clipPlace(trackId: string, pointerMs: number): void {
    this.send({ type: 'CLIP.PLACE', trackId, pointerMs })
  }

  clipStartDraw(trackId: string, pointerMs: number): void {
    const item = this.getSnapshot().context.scene.items.find(i => i.id === trackId)
    const boundaries = item === undefined ? {} : timelineBoundaryKeyframes(item)
    const introId = boundaries.first?.id ?? ''
    const outroId = boundaries.last?.id ?? ''
    this.send({ type: 'CLIP.START_DRAW', trackId, pointerMs, introId, outroId })
  }

  clipDrawMove(pointerMs: number): void {
    this.send({ type: 'CLIP.DRAW_MOVE', pointerMs })
  }

  clipDrawEnd(): void {
    this.send({ type: 'CLIP.DRAW_END' })
  }

  // ── Drag (incremental, for pointer events) ──────────────────────────────────

  dragStartKeyframe(trackId: string, keyframeId: string): void {
    this.send({ type: 'DRAG.START_KEYFRAME', trackId, keyframeId })
  }

  dragMove(pointerMs: number): void {
    this.send({ type: 'DRAG.MOVE', pointerMs })
  }

  dragEnd(): void {
    this.send({ type: 'DRAG.END' })
  }

  dragCancel(): void {
    this.send({ type: 'DRAG.CANCEL' })
  }

  // ── Selection ───────────────────────────────────────────────────────────────

  selectTrack(trackId: string | null): void {
    this.send({ type: 'TRACK.SELECT', trackId })
  }

  selectKeyframe(trackId: string, keyframeId: string | null): void {
    this.send({ type: 'KEYFRAME.SELECT', trackId, keyframeId })
  }

  selectMarker(markerId: string | null): void {
    this.send({ type: 'MARKER.SELECT', markerId })
  }

  // ── Keyframes ───────────────────────────────────────────────────────────────

  addKeyframe(trackId: string, timeMs: number): string {
    const id = createId('kf')
    this.send({ type: 'KEYFRAME.ADD', trackId, timeMs, id })
    return id
  }

  removeKeyframe(trackId: string, keyframeId: string): void {
    this.send({ type: 'KEYFRAME.REMOVE', trackId, keyframeId })
  }

  clearTrack(trackId: string): void {
    this.send({ type: 'KEYFRAME.CLEAR_TRACK', trackId })
  }

  clearCapsule(trackId: string): void {
    this.send({ type: 'KEYFRAME.CLEAR_CAPSULE', trackId })
  }

  moveKeyframe(trackId: string, keyframeId: string, timeMs: number): void {
    const snapped = this.snapToGrid(timeMs)
    this.send({ type: 'DRAG.START_KEYFRAME', trackId, keyframeId })
    this.send({ type: 'DRAG.MOVE', pointerMs: snapped })
    this.send({ type: 'DRAG.END' })
  }

  /** Locks a linked bound at its current instant (double-click on its handle). */
  lockKeyframeBound(trackId: string, keyframeId: string): void {
    this.send({ type: 'KEYFRAME.LOCK_BOUND', trackId, keyframeId })
  }

  renameKeyframe(trackId: string, keyframeId: string, name: string | null): void {
    this.send({ type: 'KEYFRAME.RENAME', trackId, keyframeId, name })
  }

  assignDecor(trackId: string, keyframeId: string, decorId: string): void {
    this.send({ type: 'KEYFRAME.ASSIGN_DECOR', trackId, keyframeId, decorId })
  }

  setTransitionIn(trackId: string, keyframeId: string, def: Transition | null): void {
    this.send({ type: 'KEYFRAME.SET_TRANSITION_IN', trackId, keyframeId, def })
  }

  setTransitionOut(trackId: string, keyframeId: string, def: Transition | null): void {
    this.send({ type: 'KEYFRAME.SET_TRANSITION_OUT', trackId, keyframeId, def })
  }

  // ── Track (items) ───────────────────────────────────────────────────────────
  //
  // Pas de `addTrack` ici : créer un item est une opération de STRUCTURE du document (type,
  // contenu, décor initial) qui appartient à la façade centrale (`createItem` + `assignType` +
  // `assignContent`, composées en transaction) — jamais une opération timeline. L'ancien
  // `addTrack`/`TRACK.ADD` (un item déjà entièrement formé posé en un seul appel) n'était exercé
  // par aucun geste réel de `mount.ts`, seulement par des tests — retiré, pas migré comme API
  // publique : il n'y a pas de besoin réel à conserver ici.

  removeTrack(trackId: string): void {
    this.send({ type: 'TRACK.REMOVE', trackId })
  }

  /** Changes an item's parent and position relative to siblings through the central attachItem command. */
  moveTrack(
    trackId: string,
    parentId: string | null,
    order?: string,
    placement?: Readonly<{ beforeItemId?: string; afterItemId?: string }>,
  ): void {
    this.send({ type: 'TRACK.MOVE', trackId, parentId, order, ...placement })
  }

  toggleVisibility(trackId: string): void {
    this.send({ type: 'TRACK.TOGGLE_VISIBILITY', trackId })
  }

  resetKeyframes(trackId: string): void {
    this.send({ type: 'TRACK.RESET_KEYFRAMES', trackId })
  }

  // ── Markers ──────────────────────────────────────────────────────────────────

  addMarkerTrack(label: string, color?: string): string {
    const id = createId('mtrack')
    this.send({ type: 'MARKER_TRACK.ADD', markerTrackId: id, label, color })
    return id
  }

  removeMarkerTrack(markerTrackId: string): void {
    this.send({ type: 'MARKER_TRACK.REMOVE', markerTrackId })
  }

  renameMarkerTrack(markerTrackId: string, label: string): void {
    this.send({ type: 'MARKER_TRACK.RENAME', markerTrackId, label })
  }

  toggleMarkerTrackVisibility(markerTrackId: string): void {
    this.send({ type: 'MARKER_TRACK.TOGGLE_VISIBILITY', markerTrackId })
  }

  addMarker(markerTrackId: string, timeMs: number, label?: string): string {
    const id = createId('marker')
    this.send({ type: 'MARKER.ADD', markerTrackId, marker: { id, timeMs, label: label ?? '' } })
    return id
  }

  moveMarker(markerId: string, timeMs: number): void {
    this.send({ type: 'MARKER.MOVE', markerId, timeMs })
  }

  removeMarker(markerId: string): void {
    this.send({ type: 'MARKER.REMOVE', markerId })
  }

  attachMarker(trackId: string, keyframeId: string, markerId: string): void {
    this.send({ type: 'KEYFRAME.ATTACH_MARKER', trackId, keyframeId, markerId })
  }

  detachMarker(trackId: string, keyframeId: string): void {
    this.send({ type: 'KEYFRAME.DETACH_MARKER', trackId, keyframeId })
  }

  // ── Audio (analysis of the sounds on the master track, read from their media) ─────────────────

  /** Gives the timeline the waveform of a master sound; it is analysis data, not a document edit. */
  setWaveform(mediaId: string, waveform: Waveform): void {
    this.send({ type: 'WAVEFORM.LOADED', mediaId, waveform })
  }

  /** Takes a sound off the master track: the scene gets back the duration the author had given it. */
  clearMaster(rangeId: string): void {
    this.send({ type: 'MASTER.CLEAR', rangeId })
  }

  // ── Duration ─────────────────────────────────────────────────────────────────

  setDuration(durationMs: number): void {
    this.send({ type: 'SCENE.SET_DURATION', durationMs })
  }

  // ── Serialization ────────────────────────────────────────────────────────────

  serialize(): EditorScene {
    return structuredClone(this.getScene())
  }

  deserialize(scene: EditorScene): void {
    this.send({ type: 'SCENE.LOAD', scene })
  }

  // ── Coordinate utilities ─────────────────────────────────────────────────────

  msToPixel(timeMs: number): number {
    const ctx = this.actor.getSnapshot().context
    return timeToPixel(timeMs, ctx.viewport, ctx.layoutProfile)
  }

  pixelToMs(px: number): number {
    const ctx = this.actor.getSnapshot().context
    return pixelToTime(px, ctx.viewport, ctx.layoutProfile)
  }

  clampToViewport(timeMs: number): number {
    const { startMs, endMs } = this.getViewport()
    return Math.max(startMs, Math.min(timeMs, endMs))
  }

  snapToGrid(timeMs: number): number {
    const ctx = this.actor.getSnapshot().context
    const thresholdMs = ctx.layoutProfile.snapThresholdPx / ctx.viewport.pixelsPerMs
    return applySnapToMs(timeMs, ctx.snapGrid, thresholdMs)
  }
}

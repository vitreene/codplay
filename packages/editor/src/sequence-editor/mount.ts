import './sequence-editor.css'

import type { MachineContext, VirtualKeyframe } from './machine'
import type { SequenceEditorController } from './controller'
import { formatTimeMs, ZOOM_SLIDER_STEPS } from './constants'
import { createTimeRuler, renderTimeRuler, RANGE_EDGE_ATTRIBUTE } from './render/time-ruler'
import { createTrackLabelList, renderTrackLabelList } from './render/track-label-list'
import { createTrackRowArea, renderTrackRows } from './render/track-row'
import { createPlayheadOverlay, renderPlayhead } from './render/playhead-line'
import { createCueRow, renderCueRow } from './render/cue-row'
import { createMarkerTrackRows, renderMarkerTrackRows } from './render/marker-row'
import { createWaveformRow, renderWaveformRow } from './render/waveform-row'
import { descendantIds, findParentClipBounds, sliderStepOfZoom, zoomAtSliderStep } from './utils'
import { runPointerSession } from './pointer-session'
import { isSameAuthorTime } from '../app/config/author-time'

/**
 * Un `<button>` dont le `textContent` est un glyphe Unicode seul (▶/■/≫/⊡/×) expose ce nœud texte
 * au hit-test du pointeur — WebKit peut router un clic dessus vers sa machinerie de sélection de
 * texte au lieu de le laisser remonter en `click` sur le bouton (`-webkit-user-select:none` sur le
 * conteneur, déjà posé, ne suffit pas dans tous les cas : signalé toujours reproductible). Le
 * contenu généré par CSS (`::before`/`content: attr(...)`) n'est jamais sélectionnable par
 * construction (aucun moteur ne permet de sélectionner du texte généré) — aucun nœud texte réel
 * dans le bouton, donc rien à intercepter. Pas de balisage ajouté, seulement l'attribut de données
 * que la règle `::before` de `sequence-editor.css` consomme.
 */
function setButtonGlyph(btn: HTMLButtonElement, glyph: string): void {
  btn.dataset.glyph = glyph
}

export interface MountSequenceEditorOptions {
  /** Transport générique fourni par le bridge de coordination, jamais une référence CodPlay. */
  transport?: SequenceEditorTransport
  /** Notifié à chaque changement de playhead auteur — le bridge décide comment le player se déplace. */
  onPlayheadChange?: (timeMs: number) => void
  /** Notifié une fois au relâchement d'un scrub auteur, avec la dernière position du playhead. */
  onPlayheadRelease?: (timeMs: number) => void
  /** What the app lets the master track receive: a sound dragged from the bin or a file from the desktop. */
  masterDrop?: SequenceEditorMasterDrop
  /** True when the app has nothing for Escape to cancel (no gesture, creation or selection), so Escape may act as Stop. */
  escapeStops?: () => boolean
}

/** The drop of a sound on the master track, decided by the app: the timeline only shows the target and relays the gesture. */
export interface SequenceEditorMasterDrop {
  /** True while the master track belongs to what is edited, so the row is shown even when empty. */
  available: () => boolean
  /** Tells whether a drag carries something the empty master track can receive now. */
  accepts: (transfer: DataTransfer) => boolean
  /** Lays the dropped sound on the master track. */
  drop: (transfer: DataTransfer) => void
}

/** Transport state intentionally reduced to the values needed by sequence-editor. */
export interface SequenceEditorTransportState {
  status: string
  timelineMs: number
  durationMs: number
  rate: number
}

/** Transport progress intentionally separate from the author-owned playhead. */
export interface SequenceEditorTransportProgress {
  timelineMs: number
  durationMs: number
}

/** Player commands and observations consumed by the autonomous sequence-editor view. */
export interface SequenceEditorTransport {
  getState: () => SequenceEditorTransportState | null
  getProgress: () => SequenceEditorTransportProgress | null
  play: () => void
  pause: () => void
  rewind: () => void
  seek: (timelineMs: number) => void
  /** Seeks a playing scene and plays on from there, without ending the author's Play (range loop). */
  restartAt: (timelineMs: number) => Promise<void>
  setRate: (rate: number) => void
  onChange: (listener: (state: SequenceEditorTransportState) => void) => () => void
  onProgress: (listener: (progress: SequenceEditorTransportProgress) => void) => () => void
}

export interface SequenceEditorMountHandle {
  destroy(): void
}

/**
 * Monte le sequence-editor dans `container`, piloté par `controller` — un seul contrôleur pour
 * toute la durée du montage (changer de scène = `destroy()` puis remonter avec un nouveau
 * contrôleur, pas de remplacement à chaud). Assemble les modules `create*`/`render*` déjà
 * existants ; ne contient aucune logique de démo (pas de sélecteur de fixture — c'est
 * l'appelant qui choisit quelle scène charger dans le contrôleur avant de monter).
 */
export function mountSequenceEditor(
  container: HTMLElement,
  controller: SequenceEditorController,
  options: MountSequenceEditorOptions = {},
): SequenceEditorMountHandle {
  const ctrl = controller

  // ── Proximity guard ──────────────────────────────────────────────────────────

  function isTooCloseToExisting(trackId: string, rawMs: number, ctx: MachineContext): boolean {
    const { pixelsPerMs } = ctx.viewport
    const thresholdMs = ctx.layoutProfile.keyframeHandleSizePx / pixelsPerMs
    const track = ctx.scene.items.find((i) => i.id === trackId)
    if (track) {
      for (const kf of track.keyframes) {
        if (Math.abs(kf.timeMs - rawMs) < thresholdMs) return true
      }
    }
    for (const vkf of ctx.virtualKeyframes) {
      if (vkf.trackId === trackId && Math.abs(vkf.timeMs - rawMs) < thresholdMs) return true
    }
    return false
  }

  // ── Collapse state (UI-only) ──────────────────────────────────────────────────

  let collapsedCapsuleIds = new Set<string>()

  function onToggleCollapse(capsuleId: string): void {
    if (collapsedCapsuleIds.has(capsuleId)) {
      collapsedCapsuleIds.delete(capsuleId)
    } else {
      collapsedCapsuleIds.add(capsuleId)
    }
    render(ctrl.getSnapshot())
  }

  // ── Transport (fourni par le bridge de coordination) ────────────────────────────

  const transport = options.transport ?? null
  let unsubscribeTransportChange: (() => void) | null = null
  let unsubscribeTransportProgress: (() => void) | null = null
  // What the machine asks of the player: the author's time, a loop restart, a pause at the playback end.
  const unsubscribeRelay = options.onPlayheadChange === undefined ? null : ctrl.onPlayheadRelay(options.onPlayheadChange)
  const unsubscribeLoopRestart = transport === null ? null : ctrl.onLoopRestart((inMs) => {
    void transport.restartAt(inMs).finally(() => ctrl.endLoopRestart())
  })
  const unsubscribePauseRequest = transport === null ? null : ctrl.onPauseRequest(() => transport.pause())

  // ── Build container ──────────────────────────────────────────────────────────

  container.style.cssText = 'display:flex;flex-direction:column;height:100%;background:#111827'

  const toolbar = document.createElement('div')
  toolbar.classList.add('seq-toolbar')

  const btnPlay = document.createElement('button')
  btnPlay.classList.add('seq-toolbar__btn')
  setButtonGlyph(btnPlay, '▶')
  btnPlay.title = 'Play / Pause'

  const btnStop = document.createElement('button')
  btnStop.classList.add('seq-toolbar__btn')
  setButtonGlyph(btnStop, '■')
  btnStop.title = 'Stop'

  const btnRangeIn = document.createElement('button')
  btnRangeIn.classList.add('seq-toolbar__btn')
  setButtonGlyph(btnRangeIn, '[')
  btnRangeIn.title = 'Poser le début de la plage à la tête de lecture'

  const btnRangeOut = document.createElement('button')
  btnRangeOut.classList.add('seq-toolbar__btn')
  setButtonGlyph(btnRangeOut, ']')
  btnRangeOut.title = 'Poser la fin de la plage à la tête de lecture'

  const btnLoop = document.createElement('button')
  btnLoop.classList.add('seq-toolbar__btn')
  setButtonGlyph(btnLoop, '↻')
  btnLoop.title = 'Lire la plage en boucle'
  btnLoop.style.display = 'none'

  const timeDisplay = document.createElement('span')
  timeDisplay.classList.add('seq-toolbar__time')

  const zoomWrap = document.createElement('div')
  zoomWrap.classList.add('seq-toolbar__zoom')
  const zoomFit = document.createElement('button')
  zoomFit.classList.add('seq-toolbar__zoom-fit')
  zoomFit.textContent = 'zoom'
  zoomFit.title = 'Montrer toute la scène, ou la durée de l’item sélectionné'
  const zoomSlider = document.createElement('input')
  zoomSlider.type = 'range'
  zoomSlider.min = '0'
  zoomSlider.max = String(ZOOM_SLIDER_STEPS)
  zoomWrap.append(zoomFit, zoomSlider)

  const unitLabel = document.createElement('span')
  unitLabel.classList.add('seq-toolbar__label')
  unitLabel.textContent = 'unité'

  const unitBtn = document.createElement('button')
  unitBtn.classList.add('seq-toolbar__btn')
  setButtonGlyph(unitBtn, 's')
  unitBtn.title = 'Basculer unité de temps (s / ms)'

  const followLabel = document.createElement('span')
  followLabel.classList.add('seq-toolbar__label')
  followLabel.textContent = 'suivre'

  const btnFollow = document.createElement('button')
  btnFollow.classList.add('seq-toolbar__btn')
  setButtonGlyph(btnFollow, '≫')
  btnFollow.title = 'Suivre la tête de lecture (mode paginé)'

  const btnZoomRange = document.createElement('button')
  btnZoomRange.classList.add('seq-toolbar__btn')
  setButtonGlyph(btnZoomRange, '⊡')
  btnZoomRange.title = 'Zoom sur le clip'
  btnZoomRange.style.display = 'none'

  const btnClearRange = document.createElement('button')
  btnClearRange.classList.add('seq-toolbar__btn')
  setButtonGlyph(btnClearRange, '×')
  btnClearRange.title = 'Effacer le clip'
  btnClearRange.style.display = 'none'

  // Everything about the play range stays together, right after Stop.
  const rangeGroup = document.createElement('div')
  rangeGroup.classList.add('seq-toolbar__group')
  rangeGroup.append(btnRangeIn, btnRangeOut, btnLoop, btnZoomRange, btnClearRange)

  toolbar.append(btnPlay, btnStop, rangeGroup, timeDisplay, zoomWrap, unitLabel, unitBtn, followLabel, btnFollow)

  const editor = document.createElement('div')
  editor.classList.add('seq-editor')
  editor.style.flex = '1'
  editor.style.minHeight = '0'

  const corner = document.createElement('div')
  corner.classList.add('seq-corner')

  const rulerWrapper = document.createElement('div')
  rulerWrapper.classList.add('seq-ruler-wrapper')
  const ruler = createTimeRuler()
  rulerWrapper.appendChild(ruler)

  const labels = createTrackLabelList()

  const timeline = document.createElement('div')
  timeline.classList.add('seq-timeline')
  const timelineInner = document.createElement('div')
  timelineInner.classList.add('seq-timeline-inner')
  timeline.appendChild(timelineInner)

  const cueRow = createCueRow()
  const markerRow = createMarkerTrackRows()
  const markerAddSpacer = document.createElement('div')
  markerAddSpacer.classList.add('seq-marker-track-add-spacer')
  const waveformRow = createWaveformRow()
  const trackRows = createTrackRowArea()
  const playheadOverlay = createPlayheadOverlay()
  playheadOverlay.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none'

  timelineInner.append(cueRow, markerRow, markerAddSpacer, waveformRow, trackRows, playheadOverlay)

  // ── Master track drop (the app decides what is accepted; the row only shows the target) ─────────

  const masterDrop = options.masterDrop
  if (masterDrop !== undefined) {
    waveformRow.addEventListener('dragover', (event) => {
      if (event.dataTransfer === null || !masterDrop.accepts(event.dataTransfer)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      waveformRow.classList.add('seq-waveform--drop')
    })
    waveformRow.addEventListener('dragleave', () => waveformRow.classList.remove('seq-waveform--drop'))
    waveformRow.addEventListener('drop', (event) => {
      waveformRow.classList.remove('seq-waveform--drop')
      if (event.dataTransfer === null || !masterDrop.accepts(event.dataTransfer)) return
      event.preventDefault()
      masterDrop.drop(event.dataTransfer)
    })
  }
  editor.append(corner, rulerWrapper, labels, timeline)

  const infobar = document.createElement('div')
  infobar.classList.add('seq-infobar')

  const mainArea = document.createElement('div')
  mainArea.classList.add('seq-main')
  mainArea.append(editor, infobar)

  const dragOverlay = document.createElement('div')
  dragOverlay.classList.add('seq-drag-overlay')
  container.appendChild(dragOverlay)

  container.append(toolbar, mainArea)

  // ── Timeline pan (pointer drag on background) ─────────────────────────────────

  function startPan(e: PointerEvent): void {
    if (ctrl.getSnapshot().value !== 'idle') return
    dragOverlay.classList.add('active')
    ctrl.panStart(e.clientX)

    function onMove(ev: PointerEvent): void {
      ctrl.panMove(ev.clientX)
    }

    function onUp(): void {
      ctrl.panEnd()
      dragOverlay.classList.remove('active')
      dragOverlay.removeEventListener('pointermove', onMove)
      dragOverlay.removeEventListener('pointerup', onUp)
    }

    dragOverlay.addEventListener('pointermove', onMove)
    dragOverlay.addEventListener('pointerup', onUp)
  }

  /** A pointer x in the scrolling content (scroll included), the frame `ctrl.pixelToMs` expects. */
  function timelineContentPx(clientX: number): number {
    return clientX - timeline.getBoundingClientRect().left + timeline.scrollLeft
  }

  // ── Clip draw (drag on capsule row, threshold-gated) ─────────────────────────

  function startClipDrag(trackId: string, e: PointerEvent): void {
    if (ctrl.getSnapshot().value !== 'idle') return
    const startClientX = e.clientX

    function onMoveWindow(ev: PointerEvent): void {
      if (Math.abs(ev.clientX - startClientX) <= 4) return
      window.removeEventListener('pointermove', onMoveWindow)
      window.removeEventListener('pointerup', onUpWindow)
      dragOverlay.classList.add('active')
      dragOverlay.addEventListener('pointermove', onMoveOverlay)
      dragOverlay.addEventListener('pointerup', onUpOverlay)
      ctrl.clipStartDraw(trackId, ctrl.pixelToMs(timelineContentPx(startClientX)))
      ctrl.clipDrawMove(ctrl.pixelToMs(timelineContentPx(ev.clientX)))
    }

    function onUpWindow(): void {
      window.removeEventListener('pointermove', onMoveWindow)
      window.removeEventListener('pointerup', onUpWindow)
    }

    function onMoveOverlay(ev: PointerEvent): void {
      ctrl.clipDrawMove(ctrl.pixelToMs(timelineContentPx(ev.clientX)))
    }

    function onUpOverlay(): void {
      ctrl.clipDrawEnd()
      dragOverlay.classList.remove('active')
      dragOverlay.removeEventListener('pointermove', onMoveOverlay)
      dragOverlay.removeEventListener('pointerup', onUpOverlay)
    }

    window.addEventListener('pointermove', onMoveWindow)
    window.addEventListener('pointerup', onUpWindow)
  }

  function onTimelinePointerDown(e: PointerEvent): void {
    if (e.button !== 0) return
    // La sélection de texte native pendant un drag est bloquée par CSS (`user-select:none` +
    // `-webkit-user-select:none` sur `.seq-editor`, toujours actif, pas quelque chose que le JS
    // doit "rattraper" via `preventDefault()`) — vérifié en conditions réelles (Safari) : la
    // sélection reste vide au drag, avec ou sans `preventDefault` ici. Un `preventDefault()`
    // systématique sur ce pointerdown avait été ajouté par erreur pour ce même besoin ; retiré —
    // il s'appliquait aussi au cas d'un simple double-clic (aucun drag prévu), risque inutile.
    if (e.altKey) {
      startPan(e)
      return
    }
    if (e.target instanceof Element && e.target.closest('.seq-kf')) return
    const rowEl = (e.target as HTMLElement).closest('[data-track-id]') as HTMLElement | null
    if (rowEl?.dataset.kind === 'capsule') {
      startClipDrag(rowEl.dataset.trackId!, e)
    }
  }
  timeline.addEventListener('pointerdown', onTimelinePointerDown)

  function onTimelineDblClick(e: MouseEvent): void {
    if (!e.altKey) return
    const rowEl = (e.target as HTMLElement).closest('[data-track-id]') as HTMLElement | null
    if (rowEl?.dataset.kind !== 'capsule') return
    ctrl.clipPlace(rowEl.dataset.trackId!, ctrl.pixelToMs(timelineContentPx(e.clientX)))
  }
  timeline.addEventListener('dblclick', onTimelineDblClick)

  // ── Timeline zoom (ctrl/meta + wheel, or trackpad pinch) ──────────────────────

  function onTimelineWheel(e: WheelEvent): void {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    const rect = timeline.getBoundingClientRect()
    const focusPx = e.clientX - rect.left
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
    ctrl.zoom(factor, focusPx)
  }
  timeline.addEventListener('wheel', onTimelineWheel, { passive: false })

  // ── Keyframe drag ─────────────────────────────────────────────────────────────

  /** Starts a keyframe drag: a release completes it, a cancellation abandons it without any edit. */
  function startKeyframeDrag(trackId: string, kfId: string, e: PointerEvent): void {
    ctrl.dragStartKeyframe(trackId, kfId)
    runPointerSession(dragOverlay, e.pointerId, {
      onMove: (ev) => ctrl.dragMove(ctrl.pixelToMs(timelineContentPx(ev.clientX))),
      onEnd: (apply) => (apply ? ctrl.dragEnd() : ctrl.dragCancel()),
    })
  }

  /** Materializes one projected boundary at a bounded author time. */
  function materializeVirtualKeyframe(vkf: VirtualKeyframe, requestedTimeMs = vkf.timeMs): void {
    const ctx = ctrl.getSnapshot().context
    const bounds = findParentClipBounds(vkf.trackId, ctx.scene.items, ctx.scene.meta.durationMs)
    const timeMs = Math.max(bounds.minMs, Math.min(bounds.maxMs, requestedTimeMs))
    ctrl.addKeyframe(vkf.trackId, timeMs)
  }

  let cancelVirtualKeyframeDrag: (() => void) | null = null

  /**
   * Drags a virtual boundary before materializing it. A click does not write: it selects the item
   * and places the playhead on the bound, where a Decor edit targets that inherited bound.
   */
  function startVirtualKeyframeDrag(vkf: VirtualKeyframe, e: PointerEvent): void {
    cancelVirtualKeyframeDrag?.()
    const pointerId = e.pointerId
    const startClientX = e.clientX
    let moved = false

    function cleanup(): void {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      window.removeEventListener('keydown', onKeyDown)
      if (moved) dragOverlay.classList.remove('active')
      if (cancelVirtualKeyframeDrag === cleanup) cancelVirtualKeyframeDrag = null
    }

    function onMove(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return
      if (!moved && Math.abs(ev.clientX - startClientX) <= 4) return
      moved = true
      dragOverlay.classList.add('active')
      ev.preventDefault()
    }

    function onUp(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return
      cleanup()
      if (!moved) {
        afterClick(() => {
          ctrl.selectTrack(vkf.trackId)
          ctrl.seek(vkf.timeMs)
        })
        return
      }
      const requestedTimeMs = ctrl.pixelToMs(timelineContentPx(ev.clientX))
      materializeVirtualKeyframe(vkf, requestedTimeMs)
    }

    function onCancel(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return
      cleanup()
    }

    function onKeyDown(ev: KeyboardEvent): void {
      if (ev.key === 'Escape') cleanup()
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    window.addEventListener('keydown', onKeyDown)
    cancelVirtualKeyframeDrag = cleanup
  }

  /**
   * Runs a release effect that redraws the rows once the click is delivered: a row removed during
   * `pointerup` receives neither `click` nor `dblclick`.
   */
  function afterClick(effect: () => void): void {
    window.setTimeout(effect)
  }

  // ── Marker drag ────────────────────────────────────────────────────────────────

  function startMarkerDrag(markerId: string): void {
    dragOverlay.classList.add('active')
    ctrl.selectMarker(markerId)

    function onMove(ev: PointerEvent): void {
      const rawMs = ctrl.pixelToMs(timelineContentPx(ev.clientX))
      const snapped = ctrl.snapToGrid(rawMs)
      ctrl.moveMarker(markerId, Math.max(0, snapped))
    }

    function onUp(): void {
      dragOverlay.classList.remove('active')
      dragOverlay.removeEventListener('pointermove', onMove)
      dragOverlay.removeEventListener('pointerup', onUp)
    }

    dragOverlay.addEventListener('pointermove', onMove)
    dragOverlay.addEventListener('pointerup', onUp)
  }

  // ── Seek (click) ou création de segment (Maj+glisser) — depuis la règle ET depuis le corps de
  // la timeline (n'importe où dans la bande où la tête de lecture se trouve réellement : cue row,
  // marqueurs, waveform, pistes — pas seulement la fine bande de graduations au-dessus, contre-
  // intuitive comme seul point d'accroche). Les éléments plus spécifiques (poignée de kf, drapeau
  // de marqueur, …) appellent déjà `stopPropagation()` sur leur propre pointerdown — ce geste
  // générique ne les court-circuite donc jamais, il ne réagit que sur l'espace resté libre. ──────

  /**
   * Drags one edge of the play range. Window listeners carry the gesture: the ruler is rebuilt at each
   * range change, so the pressed element does not survive the first move.
   */
  function startRangeEdgeDrag(e: PointerEvent, edge: 'in' | 'out'): void {
    const pointerId = e.pointerId
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return
      const rect = rulerWrapper.getBoundingClientRect()
      ctrl.movePlayRangeEdge(edge, ctrl.pixelToMs(ev.clientX - rect.left + timeline.scrollLeft))
    }
    const end = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  /** A press on a range edge starts its drag and never reaches the playhead scrub below it. */
  ruler.addEventListener('pointerdown', (e) => {
    const edge = (e.target as Element).closest(`[${RANGE_EDGE_ATTRIBUTE}]`)?.getAttribute(RANGE_EDGE_ATTRIBUTE)
    if (e.button !== 0 || (edge !== 'in' && edge !== 'out')) return
    e.stopPropagation()
    startRangeEdgeDrag(e, edge)
  })

  function startPlayheadScrub(e: PointerEvent): void {
    if (e.button !== 0) return
    // La règle reste la référence horizontale commune, même quand le geste démarre ailleurs dans
    // le corps de la timeline — les deux zones sont alignées sur le même axe temporel.
    const rect = rulerWrapper.getBoundingClientRect()
    const startMs = ctrl.pixelToMs(e.clientX - rect.left + timeline.scrollLeft)
    // Décidé au tout début du geste, jamais pendant : un glisser simple doit rester un scrub continu
    // de la tête de lecture du début à la fin — le seuil de 5px qui basculait automatiquement en
    // création de segment rendait le scrub impossible (retour utilisateur direct). Le segment est un
    // geste secondaire, explicite (Maj+glisser), jamais une conséquence accidentelle d'un glisser.
    const rangeMode = e.shiftKey
    const pointerId = e.pointerId

    // PAS de `setPointerCapture` ici (contrairement à un drag de poignée/marqueur, qui n'a aucun
    // enfant concurrent) : la règle capture proprement, mais le corps de la timeline porte les
    // pistes, dont le double-clic (ajout de kf, `track-row.ts`) a besoin que `click`/`dblclick`
    // continuent de cibler la ligne réellement cliquée — une capture ici les redirigerait tous vers
    // ce conteneur, et le double-clic ne pourrait plus jamais atteindre son propre gestionnaire.
    // `window` reçoit `pointermove`/`pointerup` même hors des bornes de l'élément, sans ce risque.
    ctrl.seek(startMs)

    function onMove(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return
      const curMs = ctrl.pixelToMs(ev.clientX - rect.left + timeline.scrollLeft)
      if (rangeMode) {
        const inMs = Math.min(startMs, curMs)
        const outMs = Math.max(startMs, curMs)
        ctrl.setPlayRange(inMs, outMs)
      } else {
        ctrl.seek(curMs)
      }
    }

    function onUp(ev: PointerEvent): void {
      if (ev.pointerId !== pointerId) return
      if (rangeMode) {
        const curMs = ctrl.pixelToMs(ev.clientX - rect.left + timeline.scrollLeft)
        const inMs = Math.min(startMs, curMs)
        const outMs = Math.max(startMs, curMs)
        ctrl.setPlayRange(inMs, outMs)
      } else {
        // The pointerup position is authoritative when the last pointermove was coalesced by the
        // browser. The release notification is sent only after this final author seek.
        ctrl.seek(ctrl.pixelToMs(ev.clientX - rect.left + timeline.scrollLeft))
        // The release redraws the rows: the selection follows the released time.
        const releasedMs = ctrl.getPlayheadMs()
        afterClick(() => options.onPlayheadRelease?.(releasedMs))
      }
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }
  rulerWrapper.addEventListener('pointerdown', startPlayheadScrub)
  timelineInner.addEventListener('pointerdown', startPlayheadScrub)

  // ── Controls ──────────────────────────────────────────────────────────────────

  /**
   * Plays from the active play range: from its start, or from the playhead when the author placed
   * it before the range. Without a range, plays from the playhead as before.
   */
  function onPlayClick(): void {
    if (!transport) return
    if (transport.getState()?.status === 'playing') {
      transport.pause()
      return
    }
    const range = ctrl.getPlayRange()
    if (range !== null && ctrl.getPlayheadMs() >= range.inMs) ctrl.seek(range.inMs)
    transport.play()
  }
  btnPlay.addEventListener('click', onPlayClick)

  /**
   * Resets the author playhead to the play range start (zero without range) and presents that frame.
   * The machine decides whether the player is given the time; it is told what the player presents.
   */
  function onStopClick(): void {
    const stopMs = ctrl.getPlayRange()?.inMs ?? 0
    const transportState = transport?.getState() ?? null
    const transportProgress = transport?.getProgress() ?? null
    const presentedByPlayer = transportState !== null
      && transportState.status !== 'playing'
      && transportProgress !== null
      && isSameAuthorTime(transportProgress.timelineMs, stopMs)
    ctrl.stopPlayhead(stopMs, presentedByPlayer)
    options.onPlayheadRelease?.(stopMs)
  }
  btnStop.addEventListener('click', onStopClick)

  function onZoomInput(): void {
    ctrl.setZoom(zoomAtSliderStep(Number(zoomSlider.value)))
  }
  zoomSlider.addEventListener('input', onZoomInput)

  function onZoomFitClick(): void {
    ctrl.zoomToFit()
  }
  zoomFit.addEventListener('click', onZoomFitClick)

  function onFollowClick(): void {
    ctrl.toggleFollowPlayhead()
  }
  btnFollow.addEventListener('click', onFollowClick)

  function onZoomRangeClick(): void {
    ctrl.zoomToRange()
  }
  btnZoomRange.addEventListener('click', onZoomRangeClick)

  function onClearRangeClick(): void {
    ctrl.clearPlayRange()
  }
  btnClearRange.addEventListener('click', onClearRangeClick)

  function onRangeInClick(): void {
    ctrl.markPlayRangeIn()
  }
  btnRangeIn.addEventListener('click', onRangeInClick)

  function onRangeOutClick(): void {
    ctrl.markPlayRangeOut()
  }
  btnRangeOut.addEventListener('click', onRangeOutClick)

  function onLoopClick(): void {
    ctrl.toggleLoopPlayRange()
  }
  btnLoop.addEventListener('click', onLoopClick)

  function onUnitClick(): void {
    const next = ctrl.getSnapshot().context.displayConfig.timeUnit === 's' ? 'ms' : 's'
    ctrl.setDisplayConfig({ timeUnit: next })
    setButtonGlyph(unitBtn, next)
  }
  unitBtn.addEventListener('click', onUnitClick)

  // ── Render ────────────────────────────────────────────────────────────────────

  let scrollSyncing = false
  /**
   * `renderTrackRows` fait `container.innerHTML = ''` puis reconstruit toutes les lignes — aucune
   * de leurs propriétés ne dépend de `playheadMs` (positions = `kf.timeMs`, jamais la tête de
   * lecture). Sans ce filtre, chaque scrub/tick détruit et recrée les nœuds DOM des lignes
   * en continu — un double-clic en cours (ajout de kf) perd sa cible entre les deux clics, puisque
   * le navigateur exige le même nœud pour reconnaître un `dblclick` (signalé en test réel : "la
   * tête de lecture capte le click", un simple clic pour scruter suffit à casser le geste suivant).
   */
  let lastRowsInputs: readonly unknown[] | null = null

  function render(snap: { context: MachineContext }): void {
    const ctx = snap.context
    const displayedTimeMs = transport?.getState()?.status === 'playing'
      ? transport.getProgress()?.timelineMs ?? ctx.playheadMs
      : ctx.playheadMs
    timeDisplay.textContent = formatTimeMs(displayedTimeMs, ctx.displayConfig.timeUnit)
    btnFollow.classList.toggle('seq-toolbar__btn--active', ctx.followPlayhead)
    const hasRange = ctx.playRange !== null
    btnLoop.style.display = hasRange ? '' : 'none'
    btnLoop.classList.toggle('seq-toolbar__btn--active', ctx.loopPlayRange)
    btnZoomRange.style.display = hasRange ? '' : 'none'
    btnClearRange.style.display = hasRange ? '' : 'none'

    const currentStep = sliderStepOfZoom(ctx.viewport.pixelsPerMs * 1000)
    if (Number(zoomSlider.value) !== currentStep) zoomSlider.value = String(currentStep)

    const timelineW = timeline.clientWidth
    if (Math.abs(timelineW - ctx.viewport.viewWidthPx) > 1) {
      ctrl.notifyResize(timelineW, timeline.clientHeight)
    }

    const totalPx = ctx.scene.meta.durationMs * ctx.viewport.pixelsPerMs
    timelineInner.style.minWidth = `${totalPx}px`

    const expectedScrollLeft = ctx.viewport.startMs * ctx.viewport.pixelsPerMs
    if (Math.abs(timeline.scrollLeft - expectedScrollLeft) > 1) {
      scrollSyncing = true
      timeline.scrollLeft = expectedScrollLeft
      scrollSyncing = false
    }

    renderTimeRuler(ruler, ctx)
    const showMaster = ctx.scene.masterTrack !== undefined || (masterDrop?.available() ?? false)
    renderTrackLabelList(
      labels,
      ctx,
      (id) => ctrl.selectTrack(id),
      (id) => ctrl.toggleVisibility(id),
      onToggleCollapse,
      collapsedCapsuleIds,
      () => {},
      (id) => ctrl.toggleMarkerTrackVisibility(id),
      () => {
        const label = window.prompt('Nom de la piste de marqueurs :')
        if (!label) return
        ctrl.addMarkerTrack(label)
      },
      (id) => ctrl.removeMarkerTrack(id),
      (placement) => ctrl.moveTrack(placement.trackId, placement.parentId, undefined, placement),
      (trackId) => {
        const scene = ctrl.getScene()
        const root = scene.items.find((item) => item.id === trackId)
        const selectedTrackId = ctrl.getSelection().trackId
        const removedIds = new Set(root === undefined ? [] : [root.id, ...descendantIds(scene.items, root.id)])
        if (selectedTrackId !== null && removedIds.has(selectedTrackId)) ctrl.selectTrack(null)
        ctrl.removeTrack(trackId)
      },
      showMaster ? (rangeId) => ctrl.clearMaster(rangeId) : undefined,
    )
    markerAddSpacer.style.height = `${ctx.layoutProfile.rowHeightMarkers + 1}px`
    const rowsInputs = [ctx.viewport, ctx.scene, ctx.selection, ctx.interaction, ctx.virtualKeyframes, ctx.layoutProfile]
    if (lastRowsInputs === null || rowsInputs.some((input, index) => input !== lastRowsInputs![index])) {
      lastRowsInputs = rowsInputs
      renderTrackRows(
        trackRows,
        ctx,
        (trackId, rawMs) => {
          if (isTooCloseToExisting(trackId, rawMs, ctx)) return
          ctrl.addKeyframe(trackId, rawMs)
        },
        (trackId, kfId) => ctrl.selectKeyframe(trackId, kfId),
        collapsedCapsuleIds,
        startKeyframeDrag,
        (vkf: VirtualKeyframe) => {
          materializeVirtualKeyframe(vkf)
        },
        startVirtualKeyframeDrag,
        // Double-click on a linked bound fixes its current instant.
        (trackId, kfId) => ctrl.lockKeyframeBound(trackId, kfId),
      )
    }
    renderCueRow(cueRow, ctx)
    renderMarkerTrackRows(
      markerRow,
      ctx,
      (markerTrackId, rawMs) => ctrl.addMarker(markerTrackId, Math.max(0, rawMs)),
      (markerId) => ctrl.selectMarker(markerId),
      startMarkerDrag,
    )
    renderWaveformRow(waveformRow, ctx, showMaster)
    renderPlayhead(playheadOverlay, ctx, displayedTimeMs)
    renderInfobar(infobar, ctx)
  }

  function renderInfobar(bar: HTMLElement, ctx: MachineContext): void {
    bar.innerHTML = ''
    const { selection, scene, displayConfig } = ctx

    function btn(label: string, action: () => void): HTMLButtonElement {
      const b = document.createElement('button')
      b.className = 'seq-infobar__btn'
      b.textContent = label
      b.addEventListener('click', action)
      return b
    }
    function span(text: string): HTMLSpanElement {
      const s = document.createElement('span')
      s.textContent = text
      return s
    }

    if (selection.keyframeId) {
      const track = scene.items.find((i) => i.id === selection.trackId)
      const kf = track?.keyframes.find((k) => k.id === selection.keyframeId)
      if (!kf || !track) return
      bar.append(
        span(`kf: ${formatTimeMs(kf.timeMs, displayConfig.timeUnit)}${kf.name ? ' — ' + kf.name : ''}  décor: ${kf.decorId}`),
        btn('Supprimer', () => ctrl.removeKeyframe(track.id, kf.id)),
        btn('Vider la ligne', () => ctrl.clearTrack(track.id)),
      )
    } else if (selection.trackId) {
      const track = scene.items.find((i) => i.id === selection.trackId)
      if (!track) return
      bar.append(
        span(`${track.label ?? track.id}  (${track.type})  ${track.keyframes.length} kf`),
        btn('Vider la ligne', () => ctrl.clearTrack(track.id)),
      )
      if (track.type === 'capsule') {
        bar.append(btn('Vider la capsule', () => ctrl.clearCapsule(track.id)))
      }
    }
  }

  // Delete / Backspace → remove selected kf or marker
  function onKeyDown(e: KeyboardEvent): void {
    if (e.key !== 'Delete' && e.key !== 'Backspace') return
    if ((e.target as HTMLElement).closest('input, textarea, select')) return
    const { selection } = ctrl.getSnapshot().context
    if (selection.keyframeId && selection.trackId) {
      ctrl.removeKeyframe(selection.trackId, selection.keyframeId)
    } else if (selection.markerId) {
      ctrl.removeMarker(selection.markerId)
    }
  }
  document.addEventListener('keydown', onKeyDown)

  /** True when a key typed into `target` belongs to a field being written in. */
  function isTyping(target: EventTarget | null): boolean {
    return target instanceof HTMLElement && (target.closest('input, textarea, select') !== null || target.isContentEditable)
  }

  /**
   * Space presses Play/Pause and Escape presses Stop, outside a field. Escape stops only as a last
   * resort: what the app or the timeline cancels with it (gesture, creation, selection, menu, drag) comes first.
   */
  function onTransportKeyDown(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return
    if (e.key === ' ') {
      // Also keeps a focused button from being pressed by the same Space.
      e.preventDefault()
      if (!e.repeat) onPlayClick()
      return
    }
    if (e.key !== 'Escape' || e.defaultPrevented) return
    if (ctrl.getSnapshot().context.interaction !== null || cancelVirtualKeyframeDrag !== null) return
    if (options.escapeStops?.() === false) return
    onStopClick()
  }
  document.addEventListener('keydown', onTransportKeyDown)

  /** A focused button is pressed when Space is released: Space belongs to Play/Pause outside a field. */
  function onTransportKeyUp(e: KeyboardEvent): void {
    if (e.key === ' ' && !isTyping(e.target)) e.preventDefault()
  }
  document.addEventListener('keyup', onTransportKeyUp)

  // ── Scroll sync ───────────────────────────────────────────────────────────────

  function onLabelsScroll(): void {
    if (scrollSyncing) return
    scrollSyncing = true
    timeline.scrollTop = labels.scrollTop
    scrollSyncing = false
  }
  labels.addEventListener('scroll', onLabelsScroll)

  function onTimelineScroll(): void {
    if (scrollSyncing) return
    scrollSyncing = true
    labels.scrollTop = timeline.scrollTop
    scrollSyncing = false

    const { pixelsPerMs } = ctrl.getViewport()
    ctrl.scrollToMs(timeline.scrollLeft / pixelsPerMs)
  }
  timeline.addEventListener('scroll', onTimelineScroll)

  // ── Resize observer ───────────────────────────────────────────────────────────

  const ro = new ResizeObserver(() => ctrl.notifyResize(timeline.clientWidth, timeline.clientHeight))
  ro.observe(timeline)

  // ── Boot ──────────────────────────────────────────────────────────────────────

  if (transport) {
    const initialState = transport.getState()
    if (initialState) setButtonGlyph(btnPlay, initialState.status === 'playing' ? '⏸' : '▶')
    unsubscribeTransportChange = transport.onChange((state) => {
      setButtonGlyph(btnPlay, state.status === 'playing' ? '⏸' : '▶')
      render(ctrl.getSnapshot())
    })
    unsubscribeTransportProgress = transport.onProgress((progress) => {
      const ctx = ctrl.getSnapshot().context
      // Playback ends with the active play range, or with the scene without one: the machine then restarts
      // a looped range at its start (once, whatever the progress notifications that follow) or pauses.
      const endMs = ctx.playRange?.outMs ?? ctx.scene.meta.durationMs
      if (transport.getState()?.status === 'playing' && progress.timelineMs >= endMs) ctrl.reachPlaybackEnd()
      render(ctrl.getSnapshot())
    })
  }

  ctrl.notifyResize(timeline.clientWidth, timeline.clientHeight)
  // A mount presents the playhead to the player once, as the first render did.
  ctrl.relayPlayhead()
  const unsubscribe = ctrl.subscribe(render)

  return {
    destroy(): void {
      cancelVirtualKeyframeDrag?.()
      unsubscribe()
      ro.disconnect()
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('keydown', onTransportKeyDown)
      document.removeEventListener('keyup', onTransportKeyUp)
      unsubscribeTransportChange?.()
      unsubscribeTransportProgress?.()
      unsubscribeRelay?.()
      unsubscribeLoopRestart?.()
      unsubscribePauseRequest?.()
      container.innerHTML = ''
    },
  }
}

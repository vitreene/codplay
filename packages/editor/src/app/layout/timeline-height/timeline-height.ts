import { Store } from '../../store/store'

const PREFERENCE_KEY = 'editor.timeline-height'
const MIN_SCENE_HEIGHT = 200
/** The smallest height of the track area. */
export const MIN_TIMELINE_HEIGHT = 160

/** A separator drag in progress: where the pointer and the track area started. */
type ResizeStart = Readonly<{ pointerId: number; y: number; height: number; handle: HTMLElement }>

/** What the layout knows of the track area's height: the height the author chose, and the drag in progress. */
type TimelineHeightState = Readonly<{ preferred: number | null; drag: ResizeStart | null }>

/** The layout parts the height depends on. */
type LayoutElements = Readonly<{ layout: HTMLElement; scene: HTMLElement; resizer: HTMLElement; telco: HTMLElement; topBar: HTMLElement }>

/**
 * The height of the track editor under the scene: the height the author chose (kept between
 * sessions), the separator drag that changes it, and the rebalancing of the scene and the track area
 * when the page or the aspect-ratio player changes size. Without a chosen height the track area
 * takes what the scene leaves.
 */
export class TimelineHeight {
  private readonly store: Store<TimelineHeightState>
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'>
  private syncFrame: number | null = null
  private observer: ResizeObserver | null = null

  constructor(storage: Pick<Storage, 'getItem' | 'setItem'>) {
    this.storage = storage
    const saved = storage.getItem(PREFERENCE_KEY)
    const preferred = saved === null ? null : Number(saved)
    this.store = new Store<TimelineHeightState>({
      preferred: preferred !== null && Number.isFinite(preferred) && preferred > 0 ? preferred : null,
      drag: null,
    })
  }

  /** The height the author chose, or null while the track area takes what the scene leaves. */
  get preferred(): number | null {
    return this.store.getState().preferred
  }

  /** Starts following the separator and the layout; returns what stops it. */
  start(): () => void {
    const stopDragClass = this.store.subscribeTo(
      (state) => state.drag !== null,
      (dragging) => document.getElementById('editor-app-layout')?.classList.toggle('app-layout--resizing-timeline', dragging),
    )
    const onPointerDown = this.onPointerDown.bind(this)
    const onPointerMove = this.onPointerMove.bind(this)
    const onPointerUp = this.onPointerUp.bind(this)
    const observerFrame = window.requestAnimationFrame(this.observeLayout.bind(this))
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('pointermove', onPointerMove, true)
    document.addEventListener('pointerup', onPointerUp, true)
    document.addEventListener('pointercancel', onPointerUp, true)
    return () => {
      stopDragClass()
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('pointermove', onPointerMove, true)
      document.removeEventListener('pointerup', onPointerUp, true)
      document.removeEventListener('pointercancel', onPointerUp, true)
      window.cancelAnimationFrame(observerFrame)
      if (this.syncFrame !== null) window.cancelAnimationFrame(this.syncFrame)
      this.observer?.disconnect()
    }
  }

  /** The layout parts the height depends on, or null while one of them is not mounted. */
  private elements(): LayoutElements | null {
    const layout = document.getElementById('editor-app-layout')
    const scene = document.getElementById('editor-scene-region')
    const resizer = document.getElementById('editor-timeline-resizer')
    const telco = document.getElementById('editor-telco-region')
    const topBar = document.getElementById('editor-top-bar')
    if (!(layout instanceof HTMLElement) || !(scene instanceof HTMLElement)
      || !(resizer instanceof HTMLElement) || !(telco instanceof HTMLElement) || !(topBar instanceof HTMLElement)) return null
    return { layout, scene, resizer, telco, topBar }
  }

  /** Computes the space left after the ratio-constrained scene and clamps a track height. */
  private bounds({ layout, scene, resizer, telco, topBar }: LayoutElements) {
    const availableHeight = layout.clientHeight - topBar.offsetHeight - resizer.offsetHeight - telco.offsetHeight
    const maximum = Math.max(MIN_TIMELINE_HEIGHT, availableHeight - MIN_SCENE_HEIGHT)
    const aspectRatio = getComputedStyle(scene.firstElementChild ?? scene).aspectRatio
    const [aspectWidth, aspectHeight] = aspectRatio.split('/').map(Number.parseFloat)
    const sceneRatio = Number.isFinite(aspectWidth) && Number.isFinite(aspectHeight) && aspectHeight !== 0
      ? aspectWidth / aspectHeight
      : 16 / 9
    // The scene keeps a margin inside its region: it takes the width that margin leaves, and the region adds the margin
    // and its own border back to its height.
    const region = getComputedStyle(scene)
    const marginX = Number.parseFloat(region.paddingLeft) + Number.parseFloat(region.paddingRight)
    const marginY = Number.parseFloat(region.paddingTop) + Number.parseFloat(region.paddingBottom)
    const sceneHeightAtAvailableWidth = (scene.clientWidth - marginX) / sceneRatio + marginY + (scene.offsetHeight - scene.clientHeight)
    const automaticHeight = availableHeight - sceneHeightAtAvailableWidth
    return { maximum, automaticHeight }
  }

  /** Applies one track height and keeps the separator's accessibility range in sync; `persist` keeps it as the author's choice. */
  private apply(requestedHeight: number, persist: boolean): void {
    const elements = this.elements()
    if (elements === null) return
    const bounds = this.bounds(elements)
    const height = Math.round(Math.max(MIN_TIMELINE_HEIGHT, Math.min(bounds.maximum, requestedHeight)))
    elements.layout.style.setProperty('--app-timeline-height', `${height}px`)
    elements.resizer.setAttribute('aria-valuemin', String(MIN_TIMELINE_HEIGHT))
    elements.resizer.setAttribute('aria-valuemax', String(Math.round(bounds.maximum)))
    elements.resizer.setAttribute('aria-valuenow', String(height))
    if (persist) {
      this.store.setState({ preferred: height })
      this.storage.setItem(PREFERENCE_KEY, String(height))
    }
  }

  /** Rebalances the scene and the track area when the page or its aspect-ratio player changes size. */
  private sync(): void {
    this.syncFrame = null
    const elements = this.elements()
    if (elements === null) return
    this.apply(this.preferred ?? this.bounds(elements).automaticHeight, false)
  }

  /** Coalesces layout observations into one page-frame update. */
  private schedule(): void {
    if (this.syncFrame !== null) return
    this.syncFrame = window.requestAnimationFrame(this.sync.bind(this))
  }

  /** Applies the first height, then follows the size of the layout and of the player. */
  private observeLayout(): void {
    this.sync()
    const layout = document.getElementById('editor-app-layout')
    const player = document.querySelector<HTMLElement>('.app-region-content--scene-player')
    if (layout === null) return
    this.observer = new ResizeObserver(this.schedule.bind(this))
    this.observer.observe(layout)
    if (player !== null) this.observer.observe(player)
  }

  /** Starts a drag on the dedicated separator without entering document command history. */
  private onPointerDown(event: PointerEvent): void {
    const target = event.target
    if (!(target instanceof HTMLElement) || target.id !== 'editor-timeline-resizer') return
    const timeline = document.getElementById('editor-timeline-region')
    if (!(timeline instanceof HTMLElement)) return
    event.preventDefault()
    this.store.setState({ drag: { pointerId: event.pointerId, y: event.clientY, height: timeline.offsetHeight, handle: target } })
    target.setPointerCapture(event.pointerId)
  }

  /** Updates the track area during an active separator drag. */
  private onPointerMove(event: PointerEvent): void {
    const start = this.store.getState().drag
    if (start === null || start.pointerId !== event.pointerId) return
    event.preventDefault()
    const preferred = start.height - (event.clientY - start.y)
    this.store.setState({ preferred })
    this.apply(preferred, false)
  }

  /** Persists the selected track height when a pointer drag ends. */
  private onPointerUp(event: PointerEvent): void {
    const start = this.store.getState().drag
    if (start === null || start.pointerId !== event.pointerId) return
    const timeline = document.getElementById('editor-timeline-region')
    if (timeline instanceof HTMLElement) this.apply(timeline.offsetHeight, true)
    this.store.setState({ drag: null })
  }
}

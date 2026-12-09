// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { SequenceEditorController } from '../../src/sequence-editor/controller'
import {
  mountSequenceEditor,
  type SequenceEditorTransport,
  type SequenceEditorTransportProgress,
  type SequenceEditorTransportState,
} from '../../src/sequence-editor/mount'
import type { EditorScene } from '../../src/sequence-editor/types'

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
  }
})

/** An empty 10 s scene: only the playhead, the play range and the transport matter here. */
function scene(): EditorScene {
  return {
    id: 'play-range',
    meta: { title: 'Range', durationMs: 10_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [],
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
  }
}

/** A transport that records its commands and lets the test publish state and progress. */
function createTransport() {
  const calls: string[] = []
  let state: SequenceEditorTransportState = { status: 'paused', timelineMs: 0, durationMs: 10_000, rate: 1 }
  const stateListeners = new Set<(state: SequenceEditorTransportState) => void>()
  const progressListeners = new Set<(progress: SequenceEditorTransportProgress) => void>()
  const transport: SequenceEditorTransport = {
    getState: () => state,
    getProgress: () => ({ timelineMs: state.timelineMs, durationMs: 10_000 }),
    play: () => { calls.push('play') },
    pause: () => { calls.push('pause') },
    rewind: () => { calls.push('rewind') },
    seek: () => {},
    restartAt: (timelineMs) => { calls.push(`restartAt:${timelineMs}`); return Promise.resolve() },
    setRate: () => {},
    onChange: (listener) => { stateListeners.add(listener); return () => stateListeners.delete(listener) },
    onProgress: (listener) => { progressListeners.add(listener); return () => progressListeners.delete(listener) },
  }
  return {
    transport,
    calls,
    /** Publishes a playing status, as the player does once Play has started. */
    startPlaying: () => {
      state = { ...state, status: 'playing' }
      for (const listener of stateListeners) listener(state)
    },
    /** Publishes one playback progress. */
    progress: (timelineMs: number) => {
      state = { ...state, timelineMs }
      for (const listener of progressListeners) listener({ timelineMs, durationMs: 10_000 })
    },
  }
}

/** Finds one toolbar button by its title. */
function button(container: HTMLElement, title: string): HTMLButtonElement {
  return container.querySelector<HTMLButtonElement>(`button[title="${title}"]`)!
}

describe('sequence-editor — Play and Stop follow the active play range', () => {
  let controller: SequenceEditorController | undefined
  let mounted: { destroy(): void } | undefined

  afterEach(() => {
    mounted?.destroy()
    controller?.destroy()
    mounted = undefined
    controller = undefined
    document.body.replaceChildren()
  })

  /** Mounts the editor on a fresh scene with a recording transport and relayed seeks. */
  function mount() {
    controller = new SequenceEditorController(scene())
    const fake = createTransport()
    const relayed: number[] = []
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller, {
      transport: fake.transport,
      onPlayheadChange: (timeMs) => relayed.push(timeMs),
    })
    return { controller, fake, relayed, container }
  }

  it('starts from the range start when the playhead is inside the range', () => {
    const { controller, fake, relayed, container } = mount()
    controller.setPlayRange(2000, 6000)
    controller.seek(4000)
    relayed.length = 0

    button(container, 'Play / Pause').click()

    expect(controller.getPlayheadMs()).toBe(2000)
    expect(relayed).toEqual([2000])
    expect(fake.calls).toEqual(['play'])
  })

  it('starts from the playhead the author placed before the range', () => {
    const { controller, fake, relayed, container } = mount()
    controller.setPlayRange(2000, 6000)
    controller.seek(500)
    relayed.length = 0

    button(container, 'Play / Pause').click()

    expect(controller.getPlayheadMs()).toBe(500)
    expect(relayed).toEqual([])
    expect(fake.calls).toEqual(['play'])
  })

  it('starts from the range start when the playhead is after the range', () => {
    const { controller, container } = mount()
    controller.setPlayRange(2000, 6000)
    controller.seek(8000)

    button(container, 'Play / Pause').click()

    expect(controller.getPlayheadMs()).toBe(2000)
  })

  it('pauses when the playback reaches the end of the range, not before', () => {
    const { controller, fake } = mount()
    controller.setPlayRange(2000, 6000)
    fake.startPlaying()

    fake.progress(5900)
    expect(fake.calls).toEqual([])
    fake.progress(6000)
    expect(fake.calls).toEqual(['pause'])
  })

  it('pauses at the end of the scene when no range is active', () => {
    const { fake } = mount()
    fake.startPlaying()

    fake.progress(6000)
    expect(fake.calls).toEqual([])
    fake.progress(10_000)
    expect(fake.calls).toEqual(['pause'])
  })

  it('stops on the range start, and on zero without a range', () => {
    const { controller, container } = mount()
    controller.setPlayRange(2000, 6000)
    controller.seek(5000)

    button(container, 'Stop').click()
    expect(controller.getPlayheadMs()).toBe(2000)

    controller.clearPlayRange()
    button(container, 'Stop').click()
    expect(controller.getPlayheadMs()).toBe(0)
  })

  it('restarts at the range start instead of pausing when the range loops, once per end', () => {
    const { controller, fake } = mount()
    controller.setPlayRange(2000, 6000)
    controller.toggleLoopPlayRange()
    fake.startPlaying()

    fake.progress(5900)
    expect(fake.calls).toEqual([])
    fake.progress(6000)
    // A restart is under way: the progress notifications that follow do not start a second one.
    fake.progress(6016)
    expect(fake.calls).toEqual(['restartAt:2000'])
  })

  it('ignores the loop when no range is active', () => {
    const { controller, fake } = mount()
    controller.toggleLoopPlayRange()
    fake.startPlaying()

    fake.progress(10_000)
    expect(fake.calls).toEqual(['pause'])
  })
})

describe('sequence-editor — the loop icon of the transport bar', () => {
  let controller: SequenceEditorController | undefined
  let mounted: { destroy(): void } | undefined

  afterEach(() => {
    mounted?.destroy()
    controller?.destroy()
    mounted = undefined
    controller = undefined
    document.body.replaceChildren()
  })

  function mount() {
    controller = new SequenceEditorController(scene())
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller, { transport: createTransport().transport })
    return { controller, container }
  }

  it('appears after the range icons only while a range is defined, with the range actions', () => {
    const { controller, container } = mount()
    const loop = button(container, 'Lire la plage en boucle')
    expect(loop.style.display).toBe('none')
    expect(button(container, 'Zoom sur le clip').style.display).toBe('none')

    controller.setPlayRange(3000, 7000)
    expect(loop.style.display).toBe('')
    expect(button(container, 'Zoom sur le clip').style.display).toBe('')
    expect(button(container, 'Effacer le clip').style.display).toBe('')

    controller.clearPlayRange()
    expect(loop.style.display).toBe('none')
  })

  it('toggles the loop and keeps the choice when the range is cleared', () => {
    const { controller, container } = mount()
    controller.setPlayRange(3000, 7000)
    const loop = button(container, 'Lire la plage en boucle')

    loop.click()
    expect(controller.isLoopingPlayRange()).toBe(true)
    expect(loop.classList.contains('seq-toolbar__btn--active')).toBe(true)

    controller.clearPlayRange()
    expect(controller.isLoopingPlayRange()).toBe(true)
    loop.click()
    expect(controller.isLoopingPlayRange()).toBe(false)
    expect(loop.classList.contains('seq-toolbar__btn--active')).toBe(false)
  })

  it('leaves the infobar to the selection information', () => {
    const { controller, container } = mount()
    controller.setPlayRange(3000, 7000)
    expect(container.querySelector('.seq-infobar')?.textContent).toBe('')
  })
})

describe('sequence-editor — the range start and end icons of the transport bar', () => {
  let controller: SequenceEditorController | undefined
  let mounted: { destroy(): void } | undefined

  afterEach(() => {
    mounted?.destroy()
    controller?.destroy()
    mounted = undefined
    controller = undefined
    document.body.replaceChildren()
  })

  const IN = 'Poser le début de la plage à la tête de lecture'
  const OUT = 'Poser la fin de la plage à la tête de lecture'

  function mount() {
    controller = new SequenceEditorController(scene())
    const fake = createTransport()
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller, { transport: fake.transport })
    return { controller, container, fake }
  }

  it('sit with the other range icons in one group right of Stop, and create a range from the playhead', () => {
    const { controller, container } = mount()
    const group = button(container, 'Stop').nextElementSibling!
    expect(group.classList.contains('seq-toolbar__group')).toBe(true)
    expect([...group.children].map((b) => (b as HTMLElement).title)).toEqual([
      IN, OUT, 'Lire la plage en boucle', 'Zoom sur le clip', 'Effacer le clip',
    ])

    controller.seek(3000)
    button(container, IN).click()
    expect(controller.getPlayRange()).toEqual({ inMs: 3000, outMs: 10_000 })

    controller.seek(7000)
    button(container, OUT).click()
    expect(controller.getPlayRange()).toEqual({ inMs: 3000, outMs: 7000 })
  })

  it('are always shown, with or without a range, stopped or playing', () => {
    const { controller, container, fake } = mount()
    const shown = () => [IN, OUT].map((title) => button(container, title).style.display)
    expect(shown()).toEqual(['', ''])

    controller.setPlayRange(3000, 7000)
    expect(shown()).toEqual(['', ''])

    fake.startPlaying()
    expect(shown()).toEqual(['', ''])
  })

  it('start a new range from the playhead when the mark lies on the wrong side', () => {
    const { controller, container } = mount()
    controller.setPlayRange(3000, 7000)

    controller.seek(8000)
    button(container, IN).click()
    expect(controller.getPlayRange()).toEqual({ inMs: 8000, outMs: 10_000 })

    controller.seek(2000)
    button(container, OUT).click()
    expect(controller.getPlayRange()).toEqual({ inMs: 0, outMs: 2000 })
  })

  it('keep the other bound when the mark lies on the right side', () => {
    const { controller, container } = mount()
    controller.setPlayRange(3000, 7000)

    controller.seek(4000)
    button(container, IN).click()
    expect(controller.getPlayRange()).toEqual({ inMs: 4000, outMs: 7000 })

    controller.seek(6000)
    button(container, OUT).click()
    expect(controller.getPlayRange()).toEqual({ inMs: 4000, outMs: 6000 })
  })
})

describe('sequence-editor — the play range edges are draggable on the ruler', () => {
  let controller: SequenceEditorController | undefined
  let mounted: { destroy(): void } | undefined

  afterEach(() => {
    mounted?.destroy()
    controller?.destroy()
    mounted = undefined
    controller = undefined
    document.body.replaceChildren()
  })

  function mount() {
    controller = new SequenceEditorController(scene())
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller, { transport: createTransport().transport })
    return { controller, container }
  }

  /** Looks the grip up again at each call: the ruler is rebuilt whenever the range changes. */
  const grip = (container: HTMLElement, edge: 'in' | 'out') => container.querySelector(`[data-range-edge="${edge}"]`)!
  const pointer = (type: string, target: EventTarget, clientX: number) =>
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX }))

  it('offers one grip per edge only while a range is defined', () => {
    const { controller, container } = mount()
    expect(container.querySelectorAll('[data-range-edge]')).toHaveLength(0)

    controller.setPlayRange(3000, 7000)
    expect(grip(container, 'in')).not.toBeNull()
    expect(grip(container, 'out')).not.toBeNull()

    controller.clearPlayRange()
    expect(container.querySelectorAll('[data-range-edge]')).toHaveLength(0)
  })

  it('moves the pressed edge with the pointer, the other edge and the playhead stay', () => {
    const { controller, container } = mount()
    controller.setPlayRange(3000, 7000)
    controller.seek(5000)

    pointer('pointerdown', grip(container, 'in'), controller.msToPixel(3000))
    pointer('pointermove', window, controller.msToPixel(2000))
    expect(controller.getPlayRange()).toEqual({ inMs: 2000, outMs: 7000 })
    pointer('pointermove', window, controller.msToPixel(2500))
    pointer('pointerup', window, controller.msToPixel(2500))
    expect(controller.getPlayRange()).toEqual({ inMs: 2500, outMs: 7000 })

    pointer('pointerdown', grip(container, 'out'), controller.msToPixel(7000))
    pointer('pointermove', window, controller.msToPixel(8000))
    pointer('pointerup', window, controller.msToPixel(8000))
    expect(controller.getPlayRange()).toEqual({ inMs: 2500, outMs: 8000 })
    expect(controller.getPlayheadMs()).toBe(5000)
  })

  it('never lets an edge cross the other one, nor leave the scene', () => {
    const { controller, container } = mount()
    controller.setPlayRange(3000, 7000)

    pointer('pointerdown', grip(container, 'in'), controller.msToPixel(3000))
    pointer('pointermove', window, controller.msToPixel(9000))
    pointer('pointerup', window, controller.msToPixel(9000))
    expect(controller.getPlayRange()).toEqual({ inMs: 6900, outMs: 7000 })

    pointer('pointerdown', grip(container, 'out'), controller.msToPixel(7000))
    pointer('pointermove', window, controller.msToPixel(60_000))
    pointer('pointerup', window, controller.msToPixel(60_000))
    expect(controller.getPlayRange()).toEqual({ inMs: 6900, outMs: 10_000 })
  })

  it('stops following the pointer once released', () => {
    const { controller, container } = mount()
    controller.setPlayRange(3000, 7000)

    pointer('pointerdown', grip(container, 'out'), controller.msToPixel(7000))
    pointer('pointerup', window, controller.msToPixel(7000))
    pointer('pointermove', window, controller.msToPixel(9000))
    expect(controller.getPlayRange()).toEqual({ inMs: 3000, outMs: 7000 })
  })
})

describe('sequence-editor — gestures on a timeline framed on the play range', () => {
  let controller: SequenceEditorController | undefined
  let mounted: { destroy(): void } | undefined

  afterEach(() => {
    mounted?.destroy()
    controller?.destroy()
    mounted = undefined
    controller = undefined
    document.body.replaceChildren()
  })

  /** A mounted editor whose view starts at the range start (what « Zoom sur le clip » does). */
  function mountFramed() {
    controller = new SequenceEditorController(scene())
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller, { transport: createTransport().transport })
    controller.setPlayRange(3000, 7000)
    button(container, 'Zoom sur le clip').click()
    const timeline = container.querySelector<HTMLElement>('.seq-timeline')!
    return { controller, container, timeline, ruler: container.querySelector<HTMLElement>('.seq-ruler-wrapper')! }
  }

  /**
   * The screen x of a time as the ruler draws it, read from the drawn range start (3 000 ms): jsdom
   * lays out nothing, so the ruler origin is 0 and its drawn position is the pointer x to use.
   */
  const rulerX = (controller: SequenceEditorController, ruler: HTMLElement, timeMs: number) => {
    const startEdgeX = Number(ruler.querySelector('.seq-ruler__range-in')!.getAttribute('x1'))
    return startEdgeX + (timeMs - 3000) * controller.getViewport().pixelsPerMs
  }

  it('frames the range: the content scrolls to the view start', () => {
    const { controller, timeline } = mountFramed()
    const { startMs, pixelsPerMs } = controller.getViewport()
    expect(startMs).toBeGreaterThan(0)
    expect(timeline.scrollLeft).toBeCloseTo(startMs * pixelsPerMs)
  })

  it('seeks to the time under the pointer on the ruler', () => {
    const { controller, ruler } = mountFramed()
    ruler.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: rulerX(controller, ruler, 5000) }))
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, cancelable: true, button: 0, clientX: rulerX(controller, ruler, 5000) }))
    expect(controller.getPlayheadMs()).toBeCloseTo(5000)
  })

  it('drags a range edge to the time under the pointer', () => {
    const { controller, ruler } = mountFramed()
    const grip = ruler.querySelector('[data-range-edge="out"]')!
    grip.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, clientX: rulerX(controller, ruler, 7000) }))
    window.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, cancelable: true, button: 0, clientX: rulerX(controller, ruler, 6000) }))
    window.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, cancelable: true, button: 0, clientX: rulerX(controller, ruler, 6000) }))
    expect(controller.getPlayRange()?.outMs).toBeCloseTo(6000)
  })

  it('draws the ruler graduations and range edges on the visible width', () => {
    const { controller, ruler } = mountFramed()
    const { startMs, pixelsPerMs } = controller.getViewport()
    const edge = ruler.querySelector('.seq-ruler__range-in')!
    // The range start is the view start: it is drawn at the margin, whatever the scroll.
    expect(Number(edge.getAttribute('x1'))).toBeCloseTo(controller.msToPixel(3000) - startMs * pixelsPerMs)
    expect(Number(edge.getAttribute('x1'))).toBeCloseTo(6)
  })
})

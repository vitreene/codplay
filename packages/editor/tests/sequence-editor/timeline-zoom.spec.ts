import { afterEach, describe, expect, it } from 'vitest'
import { SequenceEditorController } from '../../src/sequence-editor/controller'
import { ZOOM_MAX_PX_PER_SEC, ZOOM_MIN_PX_PER_SEC, ZOOM_SLIDER_STEPS } from '../../src/sequence-editor/constants'
import type { EditorScene, Item } from '../../src/sequence-editor/types'
import { sliderStepOfZoom, zoomAtSliderStep } from '../../src/sequence-editor/utils'

/** A text item living from `fromMs` to `toMs`. */
function item(id: string, fromMs: number, toMs: number): Item {
  return {
    id,
    type: 'text',
    label: id,
    parentId: null,
    order: 'a',
    visible: true,
    contentId: null,
    initialDecorId: 'decor-init',
    keyframes: [
      { id: `${id}-in`, timeMs: fromMs, decorId: 'decor-init' },
      { id: `${id}-out`, timeMs: toMs, decorId: 'decor-init' },
    ],
  }
}

/** A 20 s scene holding the given items. */
function scene(items: Item[]): EditorScene {
  return {
    id: 'zoom',
    meta: { title: 'Zoom', durationMs: 20_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items,
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
  }
}

describe('sequence-editor — zoom slider', () => {
  it('spreads the zoom evenly: each step multiplies it by the same factor', () => {
    expect(zoomAtSliderStep(0)).toBeCloseTo(ZOOM_MIN_PX_PER_SEC, 9)
    expect(zoomAtSliderStep(ZOOM_SLIDER_STEPS)).toBeCloseTo(ZOOM_MAX_PX_PER_SEC, 9)
    expect(zoomAtSliderStep(ZOOM_SLIDER_STEPS / 2)).toBeCloseTo(Math.sqrt(ZOOM_MIN_PX_PER_SEC * ZOOM_MAX_PX_PER_SEC), 9)
    expect(zoomAtSliderStep(300) / zoomAtSliderStep(200)).toBeCloseTo(zoomAtSliderStep(800) / zoomAtSliderStep(700), 9)
  })

  it('shows on the slider the step of the current zoom', () => {
    expect(sliderStepOfZoom(zoomAtSliderStep(437))).toBe(437)
    expect(sliderStepOfZoom(ZOOM_MIN_PX_PER_SEC)).toBe(0)
  })
})

describe('sequence-editor — zoom to fit', () => {
  let controller: SequenceEditorController | undefined

  afterEach(() => {
    controller?.destroy()
    controller = undefined
  })

  /** A controller 1000 px wide on a scene, with the given items selected. */
  function setup(items: Item[], selected: string[] = []): SequenceEditorController {
    const document = scene(items)
    controller = new SequenceEditorController(document)
    controller.notifyResize(1000, 300)
    controller.syncFromCenter(document, { itemIds: selected })
    return controller
  }

  it('shows the whole scene when nothing is selected', () => {
    const editor = setup([item('a', 4000, 6000)])
    editor.zoomToFit()
    const viewport = editor.getViewport()
    expect(viewport.startMs).toBe(0)
    expect(viewport.endMs).toBeGreaterThanOrEqual(20_000)
    expect(viewport.endMs).toBeLessThan(23_000)
  })

  it('frames the life of the selected item, centred with a margin', () => {
    const editor = setup([item('a', 4000, 8000)], ['a'])
    editor.zoomToFit()
    const viewport = editor.getViewport()
    expect(viewport.startMs).toBeLessThan(4000)
    expect(viewport.endMs).toBeGreaterThan(8000)
    expect((viewport.startMs + viewport.endMs) / 2).toBeCloseTo(6000, 6)
    expect(viewport.endMs - viewport.startMs).toBeLessThan(4800)
  })

  it('centres a short item at the largest zoom', () => {
    const editor = setup([item('a', 10_000, 10_050)], ['a'])
    editor.zoomToFit()
    const viewport = editor.getViewport()
    expect(viewport.pixelsPerMs * 1000).toBeCloseTo(ZOOM_MAX_PX_PER_SEC, 9)
    expect((viewport.startMs + viewport.endMs) / 2).toBeCloseTo(10_025, 6)
  })
})

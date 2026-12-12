// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { TimelineHeight } from '../../src/app/layout/timeline-height/timeline-height'

/** An in-memory storage, standing for the browser's. */
function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

/** The parts of the layout the height depends on. */
function mountLayout() {
  document.body.innerHTML = `
    <div id="editor-app-layout">
      <div id="editor-top-bar"></div>
      <div id="editor-scene-region"><div></div></div>
      <div id="editor-timeline-resizer"></div>
      <div id="editor-timeline-region"></div>
      <div id="editor-telco-region"></div>
    </div>`
  const resizer = document.getElementById('editor-timeline-resizer')!
  Object.assign(resizer, { setPointerCapture: () => undefined })
  return { layout: document.getElementById('editor-app-layout')!, resizer }
}

/** A pointer event of the separator drag. */
function pointer(type: string, init: { clientY: number }): Event {
  return Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientY: init.clientY }), { pointerId: 1 })
}

describe('TimelineHeight', () => {
  let stop: (() => void) | undefined
  afterEach(() => { stop?.(); stop = undefined; document.body.innerHTML = '' })

  it('takes the height the author chose in an earlier session', () => {
    expect(new TimelineHeight(memoryStorage({ 'editor.timeline-height': '320' })).preferred).toBe(320)
  })

  it.each(['0', '-4', 'abc'])('ignores a saved height that is not a positive number (%s)', (saved) => {
    expect(new TimelineHeight(memoryStorage({ 'editor.timeline-height': saved })).preferred).toBeNull()
  })

  it('has no chosen height before the author drags the separator', () => {
    expect(new TimelineHeight(memoryStorage()).preferred).toBeNull()
  })

  it('marks the layout while the separator is dragged, and keeps the height it ends on', () => {
    const { layout, resizer } = mountLayout()
    const storage = memoryStorage()
    const timelineHeight = new TimelineHeight(storage)
    stop = timelineHeight.start()

    resizer.dispatchEvent(pointer('pointerdown', { clientY: 400 }))
    expect(layout.classList.contains('app-layout--resizing-timeline')).toBe(true)

    document.dispatchEvent(pointer('pointerup', { clientY: 350 }))
    expect(layout.classList.contains('app-layout--resizing-timeline')).toBe(false)
    expect(timelineHeight.preferred).toBe(Number(storage.values.get('editor.timeline-height')))
    expect(timelineHeight.preferred).toBeGreaterThan(0)
  })

  it('ignores a pointer that did not start the drag, and a press elsewhere than on the separator', () => {
    const { layout } = mountLayout()
    stop = new TimelineHeight(memoryStorage()).start()

    layout.dispatchEvent(pointer('pointerdown', { clientY: 400 }))
    expect(layout.classList.contains('app-layout--resizing-timeline')).toBe(false)
  })

  it('stops following the pointer once stopped', () => {
    const { layout, resizer } = mountLayout()
    const stopFollowing = new TimelineHeight(memoryStorage()).start()
    stopFollowing()
    resizer.dispatchEvent(pointer('pointerdown', { clientY: 400 }))
    expect(layout.classList.contains('app-layout--resizing-timeline')).toBe(false)
  })
})

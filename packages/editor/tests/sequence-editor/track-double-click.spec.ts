// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { runCommand } from '../../src/app/commands/facade'
import { resolveSceneBounds } from '../../src/scene-bounds/scene-bounds'
import { SequenceEditorController } from '../../src/sequence-editor/controller'
import { mountSequenceEditor } from '../../src/sequence-editor/mount'
import type { EditorScene } from '../../src/sequence-editor/types'
import type { Command } from '../../src/app/controller/types'

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
  }
})

/** One item with two pose keyframes, leaving room to add one on its track. */
function scene(): EditorScene {
  return {
    id: 'track-double-click',
    meta: { title: 'Double click', durationMs: 10_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [{
      id: 'item', type: 'bloc', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'decor',
      keyframes: [{ id: 'first', timeMs: 1_000, decorId: 'decor' }, { id: 'last', timeMs: 9_000, decorId: 'decor' }],
    }],
    contents: {},
    decors: { decor: { id: 'decor' } },
    zones: {},
    markerTracks: {},
  }
}

/** Builds a primary pointer event with an explicit pointer id, whatever the DOM provides. */
function pointerEvent(type: string, clientX: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  return event
}

describe('sequence-editor — double click on a track', () => {
  let controller: SequenceEditorController | undefined
  let mounted: { destroy(): void } | undefined

  afterEach(() => {
    vi.useRealTimers()
    mounted?.destroy()
    controller?.destroy()
    mounted = undefined
    controller = undefined
    document.body.replaceChildren()
  })

  it('keeps the pressed row until its click is delivered, then adds the keyframe', () => {
    vi.useFakeTimers()
    controller = new SequenceEditorController(scene())
    const batches: Command[][] = []
    const releases: number[] = []
    controller.onCommand((commands) => batches.push(commands))
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller, {
      // As the bridge does: a released seek echoes the selection, which redraws the rows.
      onPlayheadRelease: (timeMs) => {
        releases.push(timeMs)
        controller!.syncFromCenter(controller!.getScene(), { itemIds: ['item'] })
      },
    })
    const row = () => container.querySelector<HTMLElement>('.seq-row[data-track-id="item"]')!

    for (let click = 0; click < 2; click += 1) {
      const pressed = row()
      pressed.dispatchEvent(pointerEvent('pointerdown', 200))
      pressed.dispatchEvent(pointerEvent('pointerup', 200))
      // The browser sends `click` and `dblclick` to the released row only while it is still there.
      expect(pressed.isConnected).toBe(true)
      if (click === 1) pressed.dispatchEvent(pointerEvent('dblclick', 200))
      vi.runAllTimers()
    }

    expect(releases).toHaveLength(2)
    expect(batches.flat().map((command) => command.name)).toEqual(['createNamedKeyframe'])
  })

  it('adds an intermediate keyframe to a newly created item: its outro stays linked where it was', () => {
    const born = runCommand({ ...scene(), items: [] }, { name: 'createItem', args: { itemId: 'item', geometry: {}, introTimeMs: 100 } })
    const before = resolveSceneBounds(born).nodes.get('item')!.outro
    controller = new SequenceEditorController(born)
    const batches: Command[][] = []
    controller.onCommand((commands) => batches.push(commands))
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller)

    container.querySelector<HTMLElement>('.seq-row[data-track-id="item"]')!.dispatchEvent(pointerEvent('dblclick', 200))
    const after = batches.flat().reduce(runCommand, born)

    const keyframes = after.items[0]!.keyframes
    expect(keyframes.map((keyframe) => keyframe.autoBound)).toEqual([undefined, undefined, 'outro'])
    expect(keyframes[1]!.timeMs).toBeGreaterThan(100)
    expect(keyframes[1]!.timeMs).toBeLessThan(before.timeMs)
    expect(resolveSceneBounds(after).nodes.get('item')!.outro).toEqual(before)
  })

  it('keeps a pressed virtual bound until its click is delivered, then materialises it', () => {
    vi.useFakeTimers()
    controller = new SequenceEditorController({ ...scene(), items: [{ ...scene().items[0]!, keyframes: [] }] })
    const batches: Command[][] = []
    const selections: string[][] = []
    controller.onCommand((commands) => batches.push(commands))
    controller.onSelectionRequest((itemIds) => selections.push([...itemIds]))
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller)
    const bound = () => container.querySelector<SVGGElement>('[data-kf-id="vkf-item-intro"]')!

    for (let click = 0; click < 2; click += 1) {
      const pressed = bound()
      pressed.dispatchEvent(pointerEvent('pointerdown', 200))
      pressed.dispatchEvent(pointerEvent('pointerup', 200))
      expect(pressed.isConnected).toBe(true)
      if (click === 1) pressed.dispatchEvent(pointerEvent('dblclick', 200))
      vi.runAllTimers()
    }

    expect(selections.length).toBeGreaterThan(0)
    expect(batches.flat().map((command) => command.name)).toEqual(['createNamedKeyframe'])
  })
})

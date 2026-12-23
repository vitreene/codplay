// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { SequenceEditorController } from '../../src/sequence-editor/controller'
import { mountSequenceEditor, type SequenceEditorTransport } from '../../src/sequence-editor/mount'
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

/** An empty 10 s scene: only the transport matters here. */
function scene(): EditorScene {
  return {
    id: 'transport-keys',
    meta: { title: 'Keys', durationMs: 10_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [],
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
  }
}

/** A paused transport that records the commands it receives. */
function createTransport(calls: string[]): SequenceEditorTransport {
  return {
    getState: () => ({ status: 'paused', timelineMs: 0, durationMs: 10_000, rate: 1 }),
    getProgress: () => ({ timelineMs: 0, durationMs: 10_000 }),
    play: () => { calls.push('play') },
    pause: () => { calls.push('pause') },
    rewind: () => { calls.push('rewind') },
    seek: () => {},
    restartAt: () => Promise.resolve(),
    setRate: () => {},
    onChange: () => () => {},
    onProgress: () => () => {},
  }
}

/** Presses a key on `target`, as the browser delivers it to the document. */
function press(target: EventTarget, key: string, type: 'keydown' | 'keyup' = 'keydown'): KeyboardEvent {
  const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true })
  target.dispatchEvent(event)
  return event
}

describe('sequence-editor — Space and Escape', () => {
  let controller: SequenceEditorController | undefined
  let mounted: { destroy(): void } | undefined

  afterEach(() => {
    mounted?.destroy()
    controller?.destroy()
    mounted = undefined
    controller = undefined
    document.body.replaceChildren()
  })

  /** Mounts the editor with a recording transport; `escapeStops` stands for the app's answer. */
  function mount(escapeStops = () => true) {
    controller = new SequenceEditorController(scene())
    const calls: string[] = []
    const container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller, { transport: createTransport(calls), escapeStops })
    return { controller, calls, container }
  }

  it('presses Play/Pause with Space, but not while a field is written in', () => {
    const { calls, container } = mount()
    const space = press(document.body, ' ')
    expect(calls).toEqual(['play'])
    expect(space.defaultPrevented).toBe(true)

    const field = document.createElement('input')
    container.append(field)
    press(field, ' ')
    expect(calls).toEqual(['play'])
  })

  it('keeps a focused button from being pressed by the Space that plays', () => {
    const { calls, container } = mount()
    const stop = container.querySelector<HTMLButtonElement>('button[title="Stop"]')!
    press(stop, ' ')
    expect(press(stop, ' ', 'keyup').defaultPrevented).toBe(true)
    expect(calls).toEqual(['play'])
  })

  it('presses Stop with Escape when nothing else takes it', () => {
    const { controller } = mount()
    controller.seek(4000)
    press(document.body, 'Escape')
    expect(controller.getPlayheadMs()).toBe(0)
  })

  it('leaves Escape to what the app cancels first', () => {
    const { controller } = mount(() => false)
    controller.seek(4000)
    press(document.body, 'Escape')
    expect(controller.getPlayheadMs()).toBe(4000)
  })

  it('leaves Escape alone once another listener consumed it', () => {
    const { controller } = mount()
    controller.seek(4000)
    const consume = (event: KeyboardEvent): void => event.preventDefault()
    document.body.addEventListener('keydown', consume)
    press(document.body, 'Escape')
    document.body.removeEventListener('keydown', consume)
    expect(controller.getPlayheadMs()).toBe(4000)
  })
})

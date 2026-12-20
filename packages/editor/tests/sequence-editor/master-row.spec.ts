// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { SequenceEditorController } from '../../src/sequence-editor/controller'
import { mountSequenceEditor, type SequenceEditorMasterDrop } from '../../src/sequence-editor/mount'
import { masterWaveform } from '../../src/sequence-editor/render/waveform-row'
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

/** A scene with nothing on its master track, or one sound when `withSound` is set. */
function scene(withSound = false): EditorScene {
  return {
    id: 'master-row',
    meta: { title: 'Master', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [],
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
    ...(withSound ? { masterTrack: { ranges: [{ id: 'range-1', mediaId: 'm-voice', source: '/api/media/m-voice.mp3', startMs: 0, durationMs: 4200 }] } } : {}),
  }
}

/** A drop target that records what reaches it. */
function recordingDrop(overrides: Partial<SequenceEditorMasterDrop> = {}): SequenceEditorMasterDrop & { dropped: DataTransfer[] } {
  const dropped: DataTransfer[] = []
  return { available: () => true, accepts: () => true, drop: (transfer) => dropped.push(transfer), dropped, ...overrides }
}

/** A drag event carrying a transfer, as the browser delivers it to the waveform row. */
function dragEvent(type: 'dragover' | 'dragleave' | 'drop'): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], dropEffect: '' } })
  return event
}

describe('sequence-editor — master track row', () => {
  let controller: SequenceEditorController | undefined
  let mounted: { destroy(): void } | undefined
  let container: HTMLElement

  function mount(initial: EditorScene, masterDrop?: SequenceEditorMasterDrop): void {
    controller = new SequenceEditorController(initial)
    container = document.createElement('div')
    document.body.append(container)
    mounted = mountSequenceEditor(container, controller, masterDrop === undefined ? {} : { masterDrop })
  }
  const waveformRow = () => container.querySelector<HTMLCanvasElement>('.seq-waveform')!
  const masterLabel = () => container.querySelector<HTMLElement>('.seq-label-row--master')

  afterEach(() => {
    mounted?.destroy()
    controller?.destroy()
    mounted = undefined
    controller = undefined
    document.body.replaceChildren()
  })

  it('shows an empty master row that invites a sound, as soon as the app makes the master track available', () => {
    mount(scene(), recordingDrop())
    expect(waveformRow().style.display).toBe('')
    expect(masterLabel()?.textContent).toBe('Master — déposer un son')
    expect(masterLabel()?.querySelector('.seq-label-row__remove')).toBeNull()
  })

  it('shows no master row where the app does not offer the master track and no sound is laid', () => {
    mount(scene(), recordingDrop({ available: () => false }))
    expect(waveformRow().style.display).toBe('none')
    expect(masterLabel()).toBeNull()
    mounted?.destroy()
    controller?.destroy()
    mount(scene())
    expect(masterLabel()).toBeNull()
  })

  it('names the master track and offers to clear its sound, which asks the document to clear that range', () => {
    mount(scene(true))
    expect(masterLabel()?.textContent).toContain('Master')
    const commands: unknown[] = []
    controller!.onCommand((batch) => commands.push(...batch))
    masterLabel()!.querySelector<HTMLButtonElement>('.seq-label-row__remove')!.click()
    expect(commands).toEqual([{ name: 'clearMaster', args: { rangeId: 'range-1' } }])
  })

  it('relays an accepted drop to the app and highlights the row while it is over it', () => {
    const target = recordingDrop()
    mount(scene(), target)
    const over = dragEvent('dragover')
    waveformRow().dispatchEvent(over)
    expect(over.defaultPrevented).toBe(true)
    expect(waveformRow().classList.contains('seq-waveform--drop')).toBe(true)
    waveformRow().dispatchEvent(dragEvent('dragleave'))
    expect(waveformRow().classList.contains('seq-waveform--drop')).toBe(false)

    waveformRow().dispatchEvent(dragEvent('drop'))
    expect(target.dropped).toHaveLength(1)
  })

  it('leaves a drag the app does not accept alone', () => {
    const target = recordingDrop({ accepts: () => false })
    mount(scene(), target)
    const over = dragEvent('dragover')
    waveformRow().dispatchEvent(over)
    expect(over.defaultPrevented).toBe(false)
    expect(waveformRow().classList.contains('seq-waveform--drop')).toBe(false)
    waveformRow().dispatchEvent(dragEvent('drop'))
    expect(target.dropped).toEqual([])
  })

  it('draws the waveform of the first master sound where it starts, once its analysis is given', () => {
    mount(scene(true))
    expect(masterWaveform(controller!.getSnapshot().context)).toBeUndefined()
    const waveform = { durationSec: 4.2, points: 2, min: [-0.5, -0.2], max: [0.5, 0.2] }
    controller!.setWaveform('m-voice', waveform)
    expect(masterWaveform(controller!.getSnapshot().context)).toEqual({ waveform, startMs: 0 })
  })
})

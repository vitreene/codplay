import type { MachineContext, MachineViewport } from '../machine'
import type { LayoutProfile, Waveform } from '../types'
import { timeToPixel } from './geometry'

/** Stroke colour used when the stylesheet does not define `--seq-waveform-stroke`. */
const FALLBACK_STROKE = '#3b82f6'

export function createWaveformRow(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.classList.add('seq-waveform')
  return canvas
}

/** The waveform of the first sound on the master track, with the scene time it starts at; undefined until its analysis is loaded. */
export function masterWaveform(ctx: MachineContext): { waveform: Waveform; startMs: number } | undefined {
  const range = ctx.scene.masterTrack?.ranges[0]
  const waveform = range === undefined ? undefined : ctx.waveforms[range.mediaId]
  return range === undefined || waveform === undefined ? undefined : { waveform, startMs: range.startMs }
}

/** Draws the master row: shown whenever the master track belongs to the edited view, with the waveform once it is loaded. */
export function renderWaveformRow(canvas: HTMLCanvasElement, ctx: MachineContext, visible: boolean): void {
  canvas.style.display = visible ? '' : 'none'
  if (!visible) return

  const { viewport, layoutProfile } = ctx
  const h = layoutProfile.rowHeightWaveform
  const w = canvas.clientWidth || canvas.width

  // Setting the size clears the bitmap: an empty master row stays blank without a drawing context.
  canvas.width = w
  canvas.height = h

  const master = masterWaveform(ctx)
  const gc = master === undefined ? null : canvas.getContext('2d')
  // A canvas does not resolve `var()`: the stroke colour is read from the computed style of the row.
  const stroke = getComputedStyle(canvas).getPropertyValue('--seq-waveform-stroke').trim()
  if (master !== undefined && gc) drawWaveform(gc, master.waveform, master.startMs, stroke || FALLBACK_STROKE, viewport, layoutProfile, w, h)
}

function drawWaveform(
  gc: CanvasRenderingContext2D,
  wf: Waveform,
  startMs: number,
  stroke: string,
  viewport: MachineViewport,
  layoutProfile: LayoutProfile,
  width: number,
  height: number,
): void {
  const msPerSample = (wf.durationSec * 1000) / wf.points
  const mid = height / 2

  gc.strokeStyle = stroke
  gc.lineWidth = 1
  gc.beginPath()

  for (let i = 0; i < wf.points; i++) {
    const x = timeToPixel(startMs + i * msPerSample, viewport, layoutProfile)
    if (x < 0 || x > width) continue
    const ampMax = (wf.max[i] ?? 0) * mid
    const ampMin = (wf.min[i] ?? 0) * mid
    gc.moveTo(x, mid - ampMax)
    gc.lineTo(x, mid - ampMin)
  }

  gc.stroke()
}

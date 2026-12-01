import {
  IMAGE_FRAMING_CENTER,
  IMAGE_FRAMING_DECIMALS,
} from '../app/config/image-framing'
import type { MediaFit } from '../app/commands/types'

/** Position of an image in its frame, in percent of the free space on each axis (`object-position`). */
export type FramingPosition = Readonly<{ x: number; y: number }>

type Size = Readonly<{ width: number; height: number }>

const PERCENT_PAIR = /^\s*(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%\s*$/

/** Reads an `object-position` written as two percentages; anything else places the image at the center. */
export function parseFramingPosition(value: string | undefined): FramingPosition {
  const match = value === undefined ? null : PERCENT_PAIR.exec(value)
  return match === null ? IMAGE_FRAMING_CENTER : { x: Number(match[1]), y: Number(match[2]) }
}

/** Writes a position as the percent pair the decor interpolates between keyframes. */
export function formatFramingPosition(position: FramingPosition): string {
  const round = (value: number): number => Number(value.toFixed(IMAGE_FRAMING_DECIMALS))
  return `${round(position.x)}% ${round(position.y)}%`
}

/** Clamps a percentage to the image: past 0 or 100 the frame would show nothing of it. */
function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, value))
}

/**
 * The position an image takes once dragged by `delta`, in the unit of `box` (both are local to the
 * frame, so a rotation or a scale of the item is already undone). The image is laid out as CSS does:
 * scaled to cover or to be contained in `box`, then shifted by `position × free space` on each axis.
 * An axis without free space does not move; with nothing to measure, the start position is kept.
 */
export function framingAfterDrag({ start, delta, box, natural, fit }: Readonly<{
  start: FramingPosition
  delta: FramingPosition
  box: Size
  natural: Size
  fit: MediaFit
}>): FramingPosition {
  if (box.width <= 0 || box.height <= 0 || natural.width <= 0 || natural.height <= 0) return start
  const ratios = [box.width / natural.width, box.height / natural.height]
  const scale = fit === 'cover' ? Math.max(...ratios) : Math.min(...ratios)
  const freeX = box.width - natural.width * scale
  const freeY = box.height - natural.height * scale
  /** The offset of the image is `free × position`: dragging it by `d` moves the position by `d / free`. */
  const move = (position: number, drag: number, free: number): number =>
    Math.abs(free) < 1e-6 ? position : clampPercent(position + (drag / free) * 100)
  return { x: move(start.x, delta.x, freeX), y: move(start.y, delta.y, freeY) }
}

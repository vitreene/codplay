import { selectionFrameLinearTransform } from '@codplay/selection-frame/v2'
import type { MediaFit } from '../app/commands/types'
import type { SelectionFrameValue } from '../decor-editor/types'
import { formatFramingPosition, framingAfterDrag, parseFramingPosition, type FramingPosition } from './framing-position'

/** What a framing drag needs to know of the selected picture when it begins. */
export type FramingDragSource = Readonly<{
  /** Content frame of the picture as displayed, with its turn and scale. */
  frame: SelectionFrameValue
  /** Size the browser reads from the picture file: only its proportions matter. */
  natural: Readonly<{ width: number; height: number }>
  fit: MediaFit
  /** `object-position` the decor gives the picture when the drag begins; undefined when it gives none. */
  position: string | undefined
}>

/** The decor circuit a framing drag goes through, supplied by the bridge that owns it. */
export type FramingDragIo = Readonly<{
  /** Reads the selected picture, or null when it cannot be framed. */
  read: () => FramingDragSource | null
  /** Previews a position on the decor, as a palette field does while it is being changed. */
  write: (position: string) => void
  /** Ends the interaction: the decor commits what was previewed. */
  commit: () => void
  /** Drops what was previewed. */
  abort: () => void
}>

export type FramingDrag = Readonly<{
  /** Moves the image by `delta` scene pixels since the drag began. */
  move: (delta: FramingPosition) => void
  /** Ends the drag: committed on release, dropped when cancelled. */
  end: (apply: boolean) => void
}>

type Session = Readonly<{ source: FramingDragSource; start: FramingPosition; inverse: Readonly<{ a: number; b: number; c: number; d: number }> }>

/**
 * A drag of the image inside its frame. The pointer moves in the scene; the image lives in the local
 * space of the item, turned and scaled with it: the inverse of the frame's linear transform brings
 * the distance back before the position is computed. The source is read once, when the drag begins,
 * because the decor value changes under the drag as it previews.
 */
export function createFramingDrag(io: FramingDragIo): FramingDrag {
  let session: Session | null = null

  /** Reads the picture and inverts its transform; null when either is not usable. */
  function begin(): Session | null {
    const source = io.read()
    if (source === null) return null
    const { a, b, c, d } = selectionFrameLinearTransform(source.frame)
    const determinant = a * d - b * c
    if (Math.abs(determinant) < 1e-9) return null
    return {
      source,
      start: parseFramingPosition(source.position),
      inverse: { a: d / determinant, b: -b / determinant, c: -c / determinant, d: a / determinant },
    }
  }

  return {
    move(delta): void {
      session ??= begin()
      if (session === null) return
      const { source, start, inverse } = session
      const local = { x: inverse.a * delta.x + inverse.c * delta.y, y: inverse.b * delta.x + inverse.d * delta.y }
      const next = framingAfterDrag({
        start,
        delta: local,
        box: { width: source.frame.width, height: source.frame.height },
        natural: source.natural,
        fit: source.fit,
      })
      io.write(formatFramingPosition(next))
    },
    end(apply): void {
      if (session === null) return
      session = null
      if (apply) io.commit()
      else io.abort()
    },
  }
}

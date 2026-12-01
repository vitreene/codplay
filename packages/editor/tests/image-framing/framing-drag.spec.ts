import { describe, expect, it } from 'vitest'
import type { SelectionFrameValue } from '../../src/decor-editor/types'
import { createFramingDrag, type FramingDragSource } from '../../src/image-framing/framing-drag'

/** A 320 × 160 frame showing an 800 × 160 picture: it covers the frame and 480 px hang out sideways. */
function source(overrides: Partial<FramingDragSource> = {}, frame: Partial<SelectionFrameValue> = {}): FramingDragSource {
  return {
    frame: { x: 80, y: 80, width: 320, height: 160, ...frame },
    natural: { width: 800, height: 160 },
    fit: 'cover',
    position: undefined,
    ...overrides,
  }
}

/** A drag wired to recorders, so that what it asks of the decor circuit can be read back. */
function setup(read: () => FramingDragSource | null) {
  const written: string[] = []
  const ends: string[] = []
  const drag = createFramingDrag({
    read,
    write: (value) => written.push(value),
    commit: () => ends.push('commit'),
    abort: () => ends.push('abort'),
  })
  return { drag, written, ends }
}

describe('framing drag', () => {
  it('writes the position the pointer asks for, from the center when the decor gives none', () => {
    const { drag, written } = setup(() => source())
    drag.move({ x: 48, y: 0 })
    expect(written).toEqual(['40% 50%'])
  })

  it('starts from the position the decor gives, read once when the drag begins', () => {
    let position: string | undefined = '30% 70%'
    const { drag, written } = setup(() => source({ position }))
    drag.move({ x: 48, y: 0 })
    // What was written is read back as the decor value: the drag must still start from where it began.
    position = '20% 70%'
    drag.move({ x: 96, y: 0 })
    expect(written).toEqual(['20% 70%', '10% 70%'])
  })

  it('undoes the turn and the scale of the item, so that the image follows the pointer on the screen', () => {
    // Turned a quarter, the frame shows its own horizontal axis downwards: a drag down is a drag along it.
    const { drag, written } = setup(() => source({}, { rotate: 90 }))
    drag.move({ x: 0, y: 48 })
    expect(written).toEqual(['40% 50%'])
  })

  it('divides the drag by the scale of the item, since the image is scaled with it', () => {
    const { drag, written } = setup(() => source({}, { scaleX: 2, scaleY: 2 }))
    drag.move({ x: 96, y: 0 })
    expect(written).toEqual(['40% 50%'])
  })

  it('commits on release and abandons on cancel, once each', () => {
    const { drag, ends } = setup(() => source())
    drag.move({ x: 10, y: 0 })
    drag.end(true)
    drag.end(true)
    drag.move({ x: 10, y: 0 })
    drag.end(false)
    expect(ends).toEqual(['commit', 'abort'])
  })

  it('does nothing when the picture cannot be read', () => {
    const { drag, written, ends } = setup(() => null)
    drag.move({ x: 10, y: 0 })
    drag.end(true)
    expect(written).toEqual([])
    expect(ends).toEqual([])
  })

  it('writes nothing for a frame that has collapsed', () => {
    const { drag, written } = setup(() => source({}, { affineProjection: { matrix: { a: 0, b: 0, c: 0, d: 0 }, origin: { x: 0, y: 0 } } }))
    drag.move({ x: 10, y: 0 })
    expect(written).toEqual([])
  })
})

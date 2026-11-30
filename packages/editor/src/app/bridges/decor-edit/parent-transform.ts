import { invertMatrix } from 'ace'
import { selectionFrameLinearTransform } from '@codplay/selection-frame/v2'
import type { SelectionFrameDelta } from '@codplay/selection-frame/v2'
import type { SelectionFrameValue } from '../../../decor-editor/types'
import { ZERO_CONTENT_BOX_INSETS_PX } from '../../../motion-editor/content-box'
import { normalizeAngleDegrees, presentationItemPoseToContentFrame } from '../../../motion-editor/geometry'
import { frameRotationOrigin } from './frame-delta'

/**
 * Affine map from the coordinates an item is authored in, relative to its parent, to scene host
 * coordinates. The parent capsule may move, rotate and scale them.
 */
export type ParentTransform = Readonly<{ a: number; b: number; c: number; d: number; e: number; f: number }>

/** Maps one whole frame through a transform: its pivot first, then its axes. */
export function frameThroughTransform(frame: SelectionFrameValue, transform: ParentTransform): SelectionFrameValue {
  const origin = frameRotationOrigin(frame)
  const own = selectionFrameLinearTransform(frame)
  const matrix = {
    a: transform.a * own.a + transform.c * own.b,
    b: transform.b * own.a + transform.d * own.b,
    c: transform.a * own.c + transform.c * own.d,
    d: transform.b * own.c + transform.d * own.d,
  }
  const pivot = { x: origin.fx * frame.width, y: origin.fy * frame.height }
  const at = { x: frame.x + pivot.x, y: frame.y + pivot.y }
  const pose = {
    origin: {
      x: transform.a * at.x + transform.c * at.y + transform.e - (matrix.a * pivot.x + matrix.c * pivot.y),
      y: transform.b * at.x + transform.d * at.y + transform.f - (matrix.b * pivot.x + matrix.d * pivot.y),
    },
    matrix,
    localWidth: frame.width,
    localHeight: frame.height,
  }
  return presentationItemPoseToContentFrame(pose, frame.width, frame.height, origin, ZERO_CONTENT_BOX_INSETS_PX)
}

/** Maps one scene frame back into the parent's coordinates; unchanged under a flattened parent. */
export function frameRelativeToParent(frame: SelectionFrameValue, parent: ParentTransform): SelectionFrameValue {
  const inverse = invertMatrix(parent)
  return inverse === null ? frame : frameThroughTransform(frame, inverse)
}

/**
 * Expresses one scene gesture in the parent's coordinates: pointer travel through the inverse axes,
 * and a rotation as the authored angle that turns the item's displayed axis by the same amount.
 * The pivot is a fraction of the item box and needs no conversion.
 */
export function deltaRelativeToParent(
  delta: SelectionFrameDelta,
  parent: ParentTransform,
  authored: SelectionFrameValue,
): SelectionFrameDelta {
  const inverse = invertMatrix({ ...parent, e: 0, f: 0 })
  if (inverse === null || delta.kind === 'pivot') return delta
  if (delta.kind !== 'rotate') {
    return { ...delta, dx: inverse.a * delta.dx + inverse.c * delta.dy, dy: inverse.b * delta.dx + inverse.d * delta.dy }
  }
  const angle = (authored.rotate ?? 0) * Math.PI / 180
  const axis = {
    x: parent.a * Math.cos(angle) + parent.c * Math.sin(angle),
    y: parent.b * Math.cos(angle) + parent.d * Math.sin(angle),
  }
  const turn = delta.dr * Math.PI / 180
  const turned = {
    x: axis.x * Math.cos(turn) - axis.y * Math.sin(turn),
    y: axis.x * Math.sin(turn) + axis.y * Math.cos(turn),
  }
  const back = Math.atan2(inverse.b * turned.x + inverse.d * turned.y, inverse.a * turned.x + inverse.c * turned.y)
  return { ...delta, dr: normalizeAngleDegrees((back - angle) * 180 / Math.PI) }
}

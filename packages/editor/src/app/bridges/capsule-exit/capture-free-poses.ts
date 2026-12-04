import { captureHtmlPose, createHtmlPoseCaptureContext } from 'codplay/runtime/motion/html-pose'
import { resolveInitialOffset, resolveKeyframeOffset } from '../../../builder-v2/decor-resolution'
import { automaticCell, capsulePlacesItem, placementReferenceAt, type PlacementReference } from '../../../capsule-editor/capsule-placement'
import { cqwToPx } from '../../../decor-editor/units'
import type { EditorScene, FreePose, Item, OffsetData } from '../../commands/types'
import { frameToOffsetPatch } from '../decor-edit/frame-projection'
import { frameThroughTransform } from '../decor-edit/parent-transform'
import { itemFrameNode } from '../presentation-reading'
import { SegmentChain } from '../../../segment-model/segment-chain'

/**
 * Frames, in scene coordinates (cqw), that keep an item looking the same once it leaves its capsule
 * for the root: one for its initial state and one per pose keyframe. Each starts from the rendered
 * area (cell or zone) that places the item at that pose, with the capsule's rotation and scale, then
 * applies the item's own offset. Each pose defines its position and its size; its rotation, scale
 * and pivot only when the capsule turns or scales it, so that the rotation and scale segments of the
 * item are not cut (`plan/2026-12-02-modele-de-segments-plan.md`, step 2). Null when the capsule does
 * not place the item or is not rendered. A capsule that moves is captured at the presented instant.
 */
export function captureFreePoses(host: HTMLElement, scene: EditorScene, item: Item): FreePose[] | null {
  if (item.parentId === null || !capsulePlacesItem(scene, item)) return null
  const capsule = itemFrameNode(host, item.parentId)
  if (capsule === null) return null
  const context = createHtmlPoseCaptureContext(host)
  const root = captureHtmlPose(host, context)

  const poses = [null, ...SegmentChain.poseKeyframes(item)].map((keyframe) => {
    const area = placementAreaNode(host, capsule, scene, item, placementReferenceAt(scene, item, keyframe?.id ?? null))
    if (area === null) return null
    const { origin, layoutOrigin, matrix, parentMatrix, localWidth, localHeight } = captureHtmlPose(area.node, context)
    if (!(localWidth > 0) || !(localHeight > 0)) return null
    // The item's own frame stands for its area when no target does: its own transform is left out.
    const axes = area.isItem ? parentMatrix : matrix
    const at = area.isItem ? layoutOrigin! : origin
    const transform = { a: axes.a, b: axes.b, c: axes.c, d: axes.d, e: at.x - root.origin.x, f: at.y - root.origin.y }
    const offset: OffsetData = (keyframe === null ? resolveInitialOffset(scene, item) : resolveKeyframeOffset(scene, item, keyframe)) ?? {}
    // The item fills its area, border and padding included: its free frame is that same border box.
    const local = {
      x: cqwToPx(offset.translate?.x ?? 0, root.localWidth),
      y: cqwToPx(offset.translate?.y ?? 0, root.localWidth),
      width: localWidth,
      height: localHeight,
      rotate: offset.rotate ?? 0,
      scaleX: offset.scale?.x ?? 1,
      scaleY: offset.scale?.y ?? 1,
      rotationOrigin: offset.rotationOrigin ?? { fx: 0.5, fy: 0.5 },
    }
    const frame = frameThroughTransform(local, transform)
    const turnsOrScales = [axes.a - 1, axes.b, axes.c, axes.d - 1].some((value) => Math.abs(value) > 1e-6)
    return { keyframeId: keyframe?.id ?? null, offset: frameToOffsetPatch(frame, root.localWidth) as OffsetData, turnsOrScales }
  })
  if (!poses.every((pose) => pose !== null)) return null
  const carried = poses.some((pose) => pose!.turnsOrScales)
  return poses.map((pose): FreePose => {
    const { translate, width, height } = pose!.offset
    return { keyframeId: pose!.keyframeId, offset: carried ? pose!.offset : { translate, width, height } }
  })
}

/**
 * Rendered node of the area that places the item. An automatic place has a target when the item also
 * takes another one; otherwise the item never leaves it and its own frame stands for it.
 */
function placementAreaNode(
  host: HTMLElement,
  capsule: HTMLElement,
  scene: EditorScene,
  item: Item,
  reference: PlacementReference,
): { node: HTMLElement; isItem: boolean } | null {
  if (reference.kind === 'auto') {
    const cell = automaticCell(scene, item)
    const target = cell === null ? null : placementAreaNode(host, capsule, scene, item, { kind: 'cell', ...cell })
    if (target !== null) return target
    const node = itemFrameNode(host, item.id)
    return node === null ? null : { node, isItem: true }
  }
  // A cell is only named by its row and column: it is looked up among its own capsule's targets.
  const [attribute, value] = reference.kind === 'zone'
    ? ['data-editor-zone-target', reference.zoneId]
    : ['data-editor-cell-target', `${reference.row}:${reference.col}`]
  const node = [...capsule.querySelectorAll<HTMLElement>(`[${attribute}]`)]
    .find((candidate) => candidate.getAttribute(attribute) === value && candidate.parentElement?.closest('[data-item-id]') === capsule)
  return node === undefined ? null : { node, isItem: false }
}

import type { CodPlaySnapshot } from 'codplay'
import { rotateSelectionFrameAffine } from '@codplay/selection-frame/v2'
import type { SelectionFrameDelta } from '@codplay/selection-frame/v2'
import { resolveOffsetAsStyle } from '../../../builder-v2/decor-resolution'
import { applyFrameDelta } from './frame-delta'
import { deltaRelativeToParent, type ParentTransform } from './parent-transform'
import type { Target } from './decor-target'
import type { DecorPatch, OffsetPatch, SelectionFrameValue } from '../../../decor-editor/types'
import { modificationsFromDecorPatch, modificationsToDecorPatch } from '../../../decor-editor/modified-properties'
import { cqwToPx, offsetValuesPxToPatch, pxToCqw } from '../../../decor-editor/units'
import { readLogicalLength, readLogicalNumber, readRotationOrigin, snapshotItemStyle } from '../presentation-reading'
import { frameWithRotationAtPathAnchor, motionPathAnchorForFrame, normalizeAngleDegrees } from '../../../motion-editor/geometry'

/** Selection Frame projection between logical cqw frames, scene pixels and sparse offset patches. */

/** Resolves a logical frame from snapshot state, with document offset only as a missing-field fallback. */
export function readLogicalFrame(snapshot: CodPlaySnapshot | null, itemId: string, fallback: DecorPatch): SelectionFrameValue | null {
  const style = snapshotItemStyle(snapshot, itemId)
  const offset = fallback.offset
  const x = readLogicalLength(style.x) ?? offset?.translate?.x ?? offset?.x ?? undefined
  const y = readLogicalLength(style.y) ?? offset?.translate?.y ?? offset?.y ?? undefined
  const width = readLogicalLength(style.width) ?? offset?.width ?? undefined
  const height = readLogicalLength(style.height) ?? offset?.height ?? undefined
  if (x === undefined || y === undefined || width === undefined || height === undefined) return null
  return {
    x,
    y,
    width,
    height,
    rotate: readLogicalNumber(style.rotate) ?? offset?.rotate ?? 0,
    scaleX: readLogicalNumber(style.scaleX) ?? offset?.scale?.x ?? 1,
    scaleY: readLogicalNumber(style.scaleY) ?? offset?.scale?.y ?? 1,
    rotationOrigin: readRotationOrigin(style['transform-origin'])
      ?? readRotationOrigin(fallback.style?.['transform-origin'])
      ?? offset?.rotationOrigin,
  }
}

/** Projects one logical frame into the local pixel coordinate system of the scene root. */
export function logicalFrameToPx(value: SelectionFrameValue, rootWidthPx: number): SelectionFrameValue {
  return {
    x: cqwToPx(value.x, rootWidthPx),
    y: cqwToPx(value.y, rootWidthPx),
    width: cqwToPx(value.width, rootWidthPx),
    height: cqwToPx(value.height, rootWidthPx),
    rotate: value.rotate ?? 0,
    scaleX: value.scaleX ?? 1,
    scaleY: value.scaleY ?? 1,
    rotationOrigin: value.rotationOrigin === undefined ? undefined : { ...value.rotationOrigin },
  }
}

/** Converts one local pixel frame to the unitless structured offset vocabulary. */
export function frameToOffsetPatch(value: SelectionFrameValue, rootWidthPx: number): OffsetPatch {
  const patch = offsetValuesPxToPatch(value, rootWidthPx)
  return patch.rotate === undefined
    ? patch
    : { ...patch, rotate: normalizeAngleDegrees(patch.rotate) }
}

/** The pose fields each kind of Selection Frame gesture may change; the frame writes nothing else. */
const GESTURE_FIELDS: Readonly<Record<SelectionFrameDelta['kind'], readonly (keyof OffsetPatch)[]>> = {
  move: ['translate'],
  resize: ['translate', 'width', 'height'],
  rotate: ['translate', 'rotate'],
  pivot: ['translate', 'rotationOrigin'],
}

/**
 * Converts ordinary frame gestures to pose edits. Zone offset handles scale separately. Given the
 * kind of gesture, only the fields it may change are kept: a difference between the displayed and
 * the authored frame is not an edit (`plan/2026-12-02-modele-de-segments-plan.md`, step 2).
 */
export function frameGesturePatch(base: SelectionFrameValue, candidate: SelectionFrameValue, rootWidthPx: number, kind?: SelectionFrameDelta['kind']): DecorPatch {
  const { scale: _baseScale, ...baseOffset } = frameToOffsetPatch(base, rootWidthPx)
  const { scale: _candidateScale, ...candidateOffset } = frameToOffsetPatch(candidate, rootWidthPx)
  const patch = modificationsToDecorPatch(modificationsFromDecorPatch(
    { offset: baseOffset },
    { offset: candidateOffset },
  ))
  if (kind === undefined || patch.offset === undefined) return patch
  const offset = Object.fromEntries(Object.entries(patch.offset).filter(([field]) => GESTURE_FIELDS[kind].includes(field as keyof OffsetPatch)))
  return Object.keys(offset).length === 0 ? {} : { offset }
}

/** Stores the authored tangent-relative offset while keeping its gesture path anchor fixed. */
export function authorFrameForGesture(
  displayedFrame: SelectionFrameValue,
  authoredRotate: number,
  pathAnchor = motionPathAnchorForFrame(displayedFrame),
): SelectionFrameValue {
  return frameWithRotationAtPathAnchor(
    displayedFrame,
    normalizeAngleDegrees(authoredRotate),
    pathAnchor,
  )
}

/**
 * Snapshot style previewing one Decor patch: the patch style and offset, plus — for the item the
 * Selection Frame edits — its displayed frame in cqw. The preview is logical state only: the item's
 * single element shows it through CodPlay's writer (`item-presentation-spec`).
 */
export function previewStyle(
  patch: DecorPatch,
  contentFrame: SelectionFrameValue | null,
  rootWidthPx: number | null,
  framedTarget: Pick<Target, 'itemType'> | null,
): Record<string, unknown> {
  const style: Record<string, unknown> = {
    ...(patch.style ?? {}),
    ...resolveOffsetAsStyle(patch.offset),
  }
  if (rootWidthPx === null || contentFrame === null || framedTarget === null) return style
  Object.assign(style, {
    x: pxToCqw(contentFrame.x, rootWidthPx),
    y: pxToCqw(contentFrame.y, rootWidthPx),
    width: pxToCqw(contentFrame.width, rootWidthPx),
    height: pxToCqw(contentFrame.height, rootWidthPx),
    rotate: contentFrame.rotate ?? 0,
    scaleX: contentFrame.scaleX ?? 1,
    scaleY: contentFrame.scaleY ?? 1,
    'transform-origin': `${(contentFrame.rotationOrigin?.fx ?? 0.5) * 100}% ${(contentFrame.rotationOrigin?.fy ?? 0.5) * 100}%`,
  })
  return style
}

/** What a gesture candidate is projected from. */
type GestureCandidateInput = Readonly<{
  delta: SelectionFrameDelta
  displayedBase: SelectionFrameValue
  authoredBase: SelectionFrameValue
  authoredBaseRotate: number
  tangentMotion: boolean
  sourceRepresentation: boolean
  zoneOffsetGesture: boolean
  /** Transform of the parent of a contained item; null at the scene root. */
  parent: ParentTransform | null
  /** Display projection of an authored frame on the tangent path (path moves only). */
  displayForAuthor: (frame: SelectionFrameValue) => SelectionFrameValue
}>

/** What the three projections of one gesture candidate share. */
type CandidateFacts = Readonly<{
  input: GestureCandidateInput
  /** The displayed base moved by the delta, before any tangent or authored-source adjustment. */
  rawDisplayCandidate: SelectionFrameValue
  /** A rotation on a tangent segment: it turns the displayed angle and keeps the authored one whole. */
  tangentRotation: boolean
  /** The step a rotation turns. */
  rotationDelta: number
  /** The gesture edits the authored frame directly. */
  editsAuthorSource: boolean
  /** The parent a contained item is authored in; null for a zone-offset gesture, a tangent motion or an item at the root. */
  containedIn: ParentTransform | null
}>

/**
 * Projects one Selection Frame delta into the authored frame written to the document, the frame
 * displayed by the Selection Frame and the base frame the sparse patch is measured from. A tangent
 * segment keeps its authored angle relative to the path; a `source` representation edits the
 * authored frame directly (`item-presentation-spec`).
 */
export function resolveGestureCandidate(input: GestureCandidateInput): { authorFrame: SelectionFrameValue; displayFrame: SelectionFrameValue; patchBaseFrame: SelectionFrameValue } {
  const { delta, displayedBase, tangentMotion, sourceRepresentation } = input
  const rawDisplayCandidate = applyFrameDelta(displayedBase, delta)
  const tangentRotation = tangentMotion && delta.kind === 'rotate'
  // On the tangent the displayed angle is the heading plus the authored one: the gesture's whole
  // step turns both, and the authored angle stays whole.
  const rotationDelta = tangentRotation && delta.kind === 'rotate'
    ? delta.dr
    : normalizeAngleDegrees((rawDisplayCandidate.rotate ?? 0) - (displayedBase.rotate ?? 0))
  const facts: CandidateFacts = {
    input,
    rawDisplayCandidate,
    tangentRotation,
    rotationDelta,
    editsAuthorSource: sourceRepresentation && !input.zoneOffsetGesture && !tangentMotion,
    // A contained item is authored in its parent's coordinates: the gesture is applied there.
    containedIn: input.zoneOffsetGesture || tangentMotion ? null : input.parent,
  }
  const authorFrame = candidateAuthorFrame(facts)
  return { authorFrame, displayFrame: candidateDisplayFrame(facts, authorFrame), patchBaseFrame: candidatePatchBase(facts) }
}

/** The frame the gesture writes to the document. */
function candidateAuthorFrame({ input, rawDisplayCandidate, tangentRotation, rotationDelta, editsAuthorSource, containedIn }: CandidateFacts): SelectionFrameValue {
  const { delta, displayedBase, authoredBase, authoredBaseRotate, tangentMotion, sourceRepresentation } = input
  if (containedIn !== null) return applyFrameDelta(authoredBase, deltaRelativeToParent(delta, containedIn, authoredBase))
  if (tangentRotation) {
    return frameWithRotationAtPathAnchor(
      authoredBase,
      normalizeAngleDegrees(authoredBaseRotate + rotationDelta),
      motionPathAnchorForFrame(authoredBase),
    )
  }
  if (editsAuthorSource) {
    return {
      ...authoredBase,
      x: authoredBase.x + (rawDisplayCandidate.x - displayedBase.x),
      y: authoredBase.y + (rawDisplayCandidate.y - displayedBase.y),
      ...(delta.kind === 'resize' ? {
        width: authoredBase.width + (rawDisplayCandidate.width - displayedBase.width),
        height: authoredBase.height + (rawDisplayCandidate.height - displayedBase.height),
      } : {}),
      ...(delta.kind === 'rotate' ? {
        rotate: normalizeAngleDegrees(Math.round(authoredBaseRotate + rotationDelta)),
      } : {}),
      ...(delta.kind === 'pivot' ? { rotationOrigin: rawDisplayCandidate.rotationOrigin } : {}),
    }
  }
  if (delta.kind === 'move' && sourceRepresentation) return applyFrameDelta(authoredBase, delta)
  return tangentMotion ? authorFrameForGesture(rawDisplayCandidate, authoredBaseRotate) : rawDisplayCandidate
}

/** The frame the Selection Frame displays for the candidate. */
function candidateDisplayFrame({ input, rawDisplayCandidate, tangentRotation, rotationDelta }: CandidateFacts, authorFrame: SelectionFrameValue): SelectionFrameValue {
  const { delta, displayedBase, tangentMotion } = input
  if (tangentRotation) {
    const displayedRotate = (displayedBase.rotate ?? 0) + rotationDelta
    return rotateSelectionFrameAffine(
      displayedBase,
      displayedRotate,
      frameWithRotationAtPathAnchor(
        displayedBase,
        displayedRotate,
        motionPathAnchorForFrame(displayedBase),
      ),
    )
  }
  // Size and pivot edits keep the live affine orientation; only a path move recalculates its tangent.
  return tangentMotion && delta.kind === 'move' ? input.displayForAuthor(authorFrame) : rawDisplayCandidate
}

/** The frame the sparse patch of the gesture is measured from. */
function candidatePatchBase({ input, tangentRotation, editsAuthorSource, containedIn }: CandidateFacts): SelectionFrameValue {
  const { delta, displayedBase, authoredBase, authoredBaseRotate, tangentMotion } = input
  if (containedIn !== null || editsAuthorSource || delta.kind === 'move' || tangentRotation) return authoredBase
  return tangentMotion ? authorFrameForGesture(displayedBase, authoredBaseRotate) : displayedBase
}

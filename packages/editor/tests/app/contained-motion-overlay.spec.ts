import { describe, expect, it } from 'vitest'
import {
  resolveMotionOverlayGhosts,
  resolveMotionOverlaySegments,
  type MotionProjectionView,
} from '../../src/app/bridges/decor-edit/motion-projection'
import type { ParentTransform } from '../../src/app/bridges/decor-edit/parent-transform'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { frameVisualCenter } from '../../src/motion-editor/geometry'

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 }

/** An item contained in a capsule, moving between two pose keyframes authored relative to it. */
const item: Item = {
  id: 'child', type: 'bloc', parentId: 'capsule', order: 'a', visible: true, contentId: null, initialDecorId: 'first',
  keyframes: [
    { id: 'start', timeMs: 0, decorId: 'first' },
    { id: 'end', timeMs: 1_000, decorId: 'second' },
  ],
}

const scene: EditorScene = {
  id: 'overlay',
  meta: { title: 'Overlay', durationMs: 2_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
  items: [item],
  contents: {},
  decors: {
    first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 20, height: 10 } },
    second: { id: 'second', offset: { translate: { x: 40, y: 30 }, width: 20, height: 10 } },
  },
  zones: {},
  markerTracks: {},
}

/** Projects the whole overlay of the contained item under one parent transform. */
function project(parent: ParentTransform | null) {
  const view: MotionProjectionView = {
    authorTimeMs: 1_500,
    frameTarget: null,
    displayFrame: null,
    authorFrame: null,
    frameInsets: NO_INSETS,
    parent,
    commitCandidate: null,
    frameOwnsEndpoint: false,
    gestureActive: false,
    endpointInsets: () => NO_INSETS,
  }
  const projected = resolveMotionOverlaySegments(scene, item, null, 1_000, null, 1_500, view)
  const ghosts = resolveMotionOverlayGhosts(scene, item, null, 1_000, 1_500, projected.segments, projected.selection, view)
  return {
    anchors: projected.segments.flatMap((segment) => [segment.sourceGeometry.pathAnchor, segment.targetGeometry.pathAnchor, segment.control]),
    ghosts: ghosts.map((ghost) => frameVisualCenter(ghost.geometry.frame)),
  }
}

describe('trajectory overlay of a contained item', () => {
  it.each([
    ['moved', { a: 1, b: 0, c: 0, d: 1, e: 120, f: 90 }],
    ['rotated', { a: 0, b: 1, c: -1, d: 0, e: 400, f: 50 }],
    ['rotated and scaled', { a: 0, b: 2, c: -2, d: 0, e: 600, f: 20 }],
  ])('draws the segments and keyframe ghosts through a %s parent', (_label, parent) => {
    const atRoot = project(null)
    const contained = project(parent)

    expect(atRoot.anchors.length).toBeGreaterThan(0)
    expect(atRoot.ghosts.length).toBe(2)
    for (const key of ['anchors', 'ghosts'] as const) {
      contained[key].forEach((point, index) => {
        const source = atRoot[key][index]!
        expect(point.x).toBeCloseTo(parent.a * source.x + parent.c * source.y + parent.e, 6)
        expect(point.y).toBeCloseTo(parent.b * source.x + parent.d * source.y + parent.f, 6)
      })
    }
  })
})

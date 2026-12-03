import { describe, expect, it } from 'vitest'
import { createRotateMatrix, preparePath, resolvePathFrame } from '../../../src/ace'
import {
  buildMotionGraph,
  buildNaturalLayoutTimeline,
  composeMotionPose,
  createMotionRootPose,
  resolvePresentationFrame,
  resolveNaturalLayout,
  type LayoutItemSnapshot,
  type LayoutSnapshot,
  type MotionBoundary,
  type MotionIntent,
  type RelativeMotionPose,
} from '../../../src/runtime/motion'

const IDENTITY_MATRIX: RelativeMotionPose['matrix'] = Object.freeze({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 })

/** Defines one item in the synthetic logical layout used by graph tests. */
type ItemDefinition = Readonly<{
  id: string
  parentId?: string
  targetId: string
  x: number
  y?: number
  matrix?: RelativeMotionPose['matrix']
  width?: number
  height?: number
}>

describe('motion graph', () => {
  it('carries an item resize policy to the active presentation frame', () => {
    const before = snapshot(0, [itemWithSize('item', 'root', 0, 20, 20)])
    const after = snapshot(100, [itemWithSize('item', 'root', 100, 30, 40)])
    const graph = buildMotionGraph([
      boundary('resize', 0, before, after, [{
        ...intent('item', 0, 100),
        resize: { height: 'preserve' },
      }]),
    ])

    const presentation = resolvePresentationFrame(graph, after, 50).items.get('item')
    expect(presentation?.resize).toEqual({ height: 'preserve' })
    expect(presentation?.pose.localHeight).toBeCloseTo(30)
  })

  it('keeps a path-aligned pose at the target KF and after the segment endpoint', () => {
    const before = snapshot(0, [{ ...item('item', 'root', 0), y: 0, width: 20, height: 10 }])
    const after = snapshot(1_000, [{ ...item('item', 'root', 100), y: 100, width: 20, height: 10 }])
    const path = preparePath({ control: [0.5, 1] }, { traversal: 'parameter' })
    const graph = buildMotionGraph([
      boundary('aligned', 0, before, after, [{
        ...intent('item', 0, 1_000),
        path,
        orientToPath: true,
        rotateOffset: { from: 10, to: 20 },
      }]),
    ])
    const atEnd = resolvePresentationFrame(graph, after, 1_000).items.get('item')
    const afterEnd = resolvePresentationFrame(graph, after, 1_001).items.get('item')

    expect(resolvePresentationFrame(graph, after, 500).items.get('item')?.representation).toBe('local')
    expect(atEnd?.representation).toBe('local')
    expect(afterEnd?.representation).toBe('local')
    expect(afterEnd?.activeSegmentId).toBeUndefined()
    expect(afterEnd?.pose.matrix).toEqual(atEnd?.pose.matrix)
    expect(afterEnd?.pose.origin).toEqual(atEnd?.pose.origin)
  })

  it('aligns a reparented child to the world path tangent beneath transformed parents', () => {
    const before = snapshot(0, [
      rotatedItem('source', 'root', 10, 30),
      rotatedItem('destination', 'root', 150, -15),
      itemWithSize('child', 'source:content', 10, 20, 10, 'source'),
    ])
    const after = snapshot(0, [
      rotatedItem('source', 'root', 10, 30),
      rotatedItem('destination', 'root', 150, -15),
      itemWithSize('child', 'destination:content', 10, 20, 10, 'destination'),
    ])
    const path = preparePath({ control: [0.5, 1] }, { traversal: 'parameter' })
    const graph = buildMotionGraph([
      boundary('reparented-path', 0, before, after, [{
        ...intent('child', 0, 1_000),
        presentationMode: 'reparent',
        path,
        orientToPath: true,
        rotateOffset: { from: 0, to: 25 },
      }]),
    ])
    const source = before.items.get('child')!.rootPose
    const target = after.items.get('child')!.rootPose
    const sourceCenter = [
      source.origin.x + source.matrix.a * source.localWidth / 2 + source.matrix.c * source.localHeight / 2,
      source.origin.y + source.matrix.b * source.localWidth / 2 + source.matrix.d * source.localHeight / 2,
    ] as const
    const targetCenter = [
      target.origin.x + target.matrix.a * target.localWidth / 2 + target.matrix.c * target.localHeight / 2,
      target.origin.y + target.matrix.b * target.localWidth / 2 + target.matrix.d * target.localHeight / 2,
    ] as const
    const pathFrame = resolvePathFrame(path, sourceCenter, targetCenter, 0.5)
    const tangent = pathFrame.tangent
    if (tangent === null) throw new Error('The prepared path has no tangent at its midpoint.')
    const frame = resolvePresentationFrame(graph, after, 500).items.get('child')
    if (frame === undefined) throw new Error('The child motion frame is missing.')
    const actualCenter = [
      frame.pose.origin.x + frame.pose.matrix.a * frame.pose.localWidth / 2 + frame.pose.matrix.c * frame.pose.localHeight / 2,
      frame.pose.origin.y + frame.pose.matrix.b * frame.pose.localWidth / 2 + frame.pose.matrix.d * frame.pose.localHeight / 2,
    ]

    expect(frame.representation).toBe('reparent')
    expect(Math.atan2(frame.pose.matrix.b, frame.pose.matrix.a) * 180 / Math.PI)
      .toBeCloseTo(Math.atan2(tangent[1], tangent[0]) * 180 / Math.PI + 12.5, 5)
    expect(actualCenter[0]).toBeCloseTo(pathFrame.point[0], 5)
    expect(actualCenter[1]).toBeCloseTo(pathFrame.point[1], 5)
  })

  it('keeps pre-reset motion available before the boundary and drops it after reset', () => {
    const before = snapshot(0, [item('item', 'root', 0)])
    const after = snapshot(100, [item('item', 'root', 100)])
    const graph = buildMotionGraph(
      [boundary('move', 0, before, after, [intent('item', 0, 100)])],
      { resetTimesByItem: new Map([['item', [{ timeMs: 50, eventSeq: 1 }]]]) },
    )
    const beforeFrame = resolvePresentationFrame(graph, after, 25)

    expect(originX(beforeFrame, 'item')).toBeCloseTo(25)
    expect(originX(resolvePresentationFrame(graph, snapshot(75, [item('item', 'root', 0)]), 75), 'item'))
      .toBeCloseTo(0)
  })

  it('resolves one reparented item between independently moving source and destination parents', () => {
    const initial = snapshot(0, [
      item('Q', 'root', 0),
      item('K', 'root', 300),
      item('C', 'Q:content', 10, 'Q'),
    ])
    const afterParentMove = snapshot(0, [
      item('Q', 'root', 100),
      item('K', 'root', 300),
      item('C', 'Q:content', 10, 'Q'),
    ])
    const beforeTransfer = snapshot(500, [
      item('Q', 'root', 100),
      item('K', 'root', 300),
      item('C', 'Q:content', 10, 'Q'),
    ])
    const afterTransfer = snapshot(500, [
      item('Q', 'root', 100),
      item('K', 'root', 200),
      item('C', 'K:content', 20, 'K'),
    ])
    const graph = buildMotionGraph([
      boundary('parent-source', 0, initial, afterParentMove, [intent('Q', 0, 1000)]),
      boundary('transfer', 500, beforeTransfer, afterTransfer, [
        intent('K', 500, 1000),
        intent('C', 500, 1000),
      ]),
    ])

    expect(originX(resolvePresentationFrame(graph, afterTransfer, 500), 'C')).toBeCloseTo(60)
    expect(resolvePresentationFrame(graph, afterTransfer, 750).items.get('C')?.representation).toBe('reparent')
    expect(originX(resolvePresentationFrame(graph, afterTransfer, 1000), 'Q')).toBeCloseTo(100)
    expect(originX(resolvePresentationFrame(graph, afterTransfer, 1000), 'K')).toBeCloseTo(250)
    expect(originX(resolvePresentationFrame(graph, afterTransfer, 1000), 'C')).toBeCloseTo(190)
    expect(originX(resolvePresentationFrame(graph, afterTransfer, 1500), 'C')).toBeCloseTo(220)
  })

  it('composes a reparented child against the destination ancestor current pose', () => {
    const beforeParent = snapshot(100, [
      item('C', 'root', 0),
      item('D', 'root', 300),
      item('K', 'D:content', 10, 'D'),
    ])
    const afterParent = snapshot(9100, [
      item('C', 'root', 100),
      item('D', 'root', 300),
      item('K', 'D:content', 10, 'D'),
    ])
    const beforeReparent = snapshot(100, [
      item('C', 'root', 0),
      item('D', 'root', 300),
      item('K', 'D:content', 10, 'D'),
    ])
    const afterReparent = snapshot(100, [
      item('C', 'root', 0),
      item('D', 'root', 300),
      item('K', 'C:content', 10, 'C'),
    ])
    const graph = buildMotionGraph([
      boundary('destination-parent-pose', 100, beforeParent, afterParent, [{
        ...intent('C', 100, 9000),
        targetReflow: false,
      }]),
      boundary('child-reparent', 100, beforeReparent, afterReparent, [{
        ...intent('K', 100, 8000),
        targetReflow: true,
      }]),
    ])

    const frame = resolvePresentationFrame(graph, afterReparent, 8100)

    expect(graph.tracksByItem.has('C')).toBe(true)
    expect(graph.tracksByItem.has('K')).toBe(true)
    expect(originX(frame, 'C')).toBeCloseTo(88.888, 2)
    // K ends against C's interpolated pose, not against C's FIRST pose.
    expect(originX(frame, 'K')).toBeCloseTo(98.888, 2)
  })

  it('uses the destination context at LAST when the target mounts after FIRST', () => {
    const before = snapshot(1_200, [
      item('source', 'root', 0),
      item('moving', 'source:content', 10, 'source'),
    ])
    const after = snapshot(2_200, [
      item('target', 'root', 300),
      item('moving', 'target:content', 20, 'target'),
    ])
    const graph = buildMotionGraph([
      boundary('target-mounted-at-last', 1_200, before, after, [{
        ...intent('moving', 1_200, 1_000),
        targetReflow: true,
      }]),
    ])

    expect(originX(resolvePresentationFrame(graph, after, 1_200), 'moving')).toBeCloseTo(10)
    expect(originX(resolvePresentationFrame(graph, after, 2_200), 'moving')).toBeCloseTo(320)
  })

  it('starts a move when the target is absent at FIRST but mounted at LAST', () => {
    const before = snapshot(1_200, [
      item('source', 'root', 0),
      item('moving', 'source:content', 10, 'source'),
    ])
    const afterStart = snapshot(1_200, [
      item('source', 'root', 0),
    ])
    const after = snapshot(2_075, [
      item('source', 'root', 0),
      item('target-frame', 'root', 300),
      item('target', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'target:content', 20, 'target'),
    ])
    const graph = buildMotionGraph([{
      ...boundary('target-mounted-only-at-last', 1_200, before, after, [{
        ...intent('moving', 1_200, 875),
        targetReflow: true,
      }]),
      afterStart,
    }])
    const timeline = buildNaturalLayoutTimeline([{
      ...boundary('target-mounted-only-at-last', 1_200, before, after, [{
        ...intent('moving', 1_200, 875),
        targetReflow: true,
      }]),
      afterStart,
    }])

    expect(graph.tracksByItem.has('moving')).toBe(true)
    const naturalAtStart = resolveNaturalLayout(timeline, 1_200)
    const naturalAtLast = resolveNaturalLayout(timeline, 2_075)
    expect(originX(resolvePresentationFrame(graph, naturalAtStart, 1_200), 'moving')).toBeCloseTo(10)
    expect(originX(resolvePresentationFrame(graph, naturalAtLast, 2_075), 'moving')).toBeCloseTo(320)
  })

  it('does not retarget a move when its late target is merely mounted', () => {
    const beforeMove = snapshot(0, [
      item('source', 'root', 0),
      item('moving', 'source:content', 10, 'source'),
    ])
    const afterStartMove = snapshot(0, [
      item('source', 'root', 0),
    ])
    const afterMove = snapshot(1_000, [
      item('source', 'root', 0),
      item('target-frame', 'root', 300),
      item('target', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'target:content', 20, 'target'),
    ])
    const beforeMount = snapshot(500, [
      item('source', 'root', 0),
      item('revealer', 'root', 50),
    ])
    const afterMount = snapshot(1_000, [
      item('source', 'root', 0),
      item('revealer', 'root', 50),
      item('target-frame', 'root', 300),
      item('target', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'target:content', 20, 'target'),
    ])
    const firstBoundary = {
      ...boundary('late-target-move', 0, beforeMove, afterMove, [{
        ...intent('moving', 0, 1_000),
        targetReflow: true,
      }]),
      afterStart: afterStartMove,
    }
    const graph = buildMotionGraph([
      firstBoundary,
      boundary('target-mount', 500, beforeMount, afterMount, [intent('revealer', 500, 500)]),
    ])

    expect(graph.tracksByItem.get('moving')?.segments[0]?.retargets).toBeUndefined()
  })

  it('animates a target container when structural reflow changes its measured height', () => {
    const before = snapshot(0, [
      itemWithSize('target-list', 'target-outlet', 0, 180, 40),
      item('moving', 'source-outlet', 0),
    ])
    const after = snapshot(1_000, [
      itemWithSize('target-list', 'target-outlet', 0, 180, 80),
      item('moving', 'target-list', 0, 'target-list'),
    ])
    const graph = buildMotionGraph([
      boundary('target-container-reflow', 0, before, after, [{
        ...intent('moving', 0, 1_000),
        targetReflow: true,
      }]),
    ])

    expect(graph.tracksByItem.get('target-list')?.segments[0]).toMatchObject({
      itemId: 'target-list',
      direct: false,
      presentationMode: 'local',
      targetReflow: true,
    })
    const natural = resolveNaturalLayout(buildNaturalLayoutTimeline([boundary(
      'target-container-reflow',
      0,
      before,
      after,
      [{
        ...intent('moving', 0, 1_000),
        targetReflow: true,
      }],
    )]), 500)
    const frame = resolvePresentationFrame(graph, natural, 500)
    expect(frame.items.get('target-list')?.representation).toBe('local')
    expect(frame.items.get('target-list')?.pose.localHeight).toBeCloseTo(60)
  })

  it('uses a measured property endpoint before the enclosing move endpoint', () => {
    const before = snapshot(1_000, [item('C', 'root', 0)])
    const rotationEnd = snapshot(1_360, [rotatedItem('C', 'root', 0, 14)])
    const after = snapshot(9_150, [rotatedItem('C', 'root', 100, 14)])
    const graph = buildMotionGraph([{
      ...boundary('container-with-short-rotation', 1_000, before, after, [{
        ...intent('C', 1_000, 8_150),
        targetReflow: true,
      }]),
      keyframes: [rotationEnd],
    }])

    const frame = resolvePresentationFrame(graph, after, 2_050)
    const pose = frame.items.get('C')?.pose
    if (pose === undefined) throw new Error('Measured keyframe item is missing.')

    expect(pose.matrix.a).toBeCloseTo(Math.cos(14 * Math.PI / 180), 6)
    expect(pose.matrix.b).toBeCloseTo(Math.sin(14 * Math.PI / 180), 6)
  })

  it('keeps a structural mover aimed at LAST while natural layout is still at afterStart', () => {
    const before = snapshot(0, [item('moving', 'source', 0)])
    const afterStart = snapshot(0, [item('moving', 'target', 50)])
    const after = snapshot(1_000, [item('moving', 'target', 100)])
    const graph = buildMotionGraph([{
      ...boundary('last-destination', 0, before, after, [{
        ...intent('moving', 0, 1_000),
        targetReflow: true,
      }]),
      afterStart,
    }])

    // The natural layout remains at the committed afterStart slot while the
    // overlay is active; the sovereign structural mover must still use LAST.
    expect(originX(resolvePresentationFrame(graph, afterStart, 500), 'moving')).toBeCloseTo(50)
    expect(originX(resolvePresentationFrame(graph, afterStart, 1_000), 'moving')).toBeCloseTo(100)
  })

  it('keeps natural placement and exposes both endpoint constraints for an active reparent', () => {
    const before = snapshot(0, [
      item('source', 'root', 0),
      item('moving', 'source:content', 10, 'source'),
    ])
    const after = snapshot(0, [
      item('target', 'root', 100),
      item('target-first', 'target:content', 0, 'target'),
      item('moving', 'target:content', 10, 'target'),
    ])
    const graph = buildMotionGraph([
      boundary('reparent-placement', 0, before, after, [{
        ...intent('moving', 0, 1000),
        targetReflow: true,
      }]),
    ])

    expect(resolvePresentationFrame(graph, before, 500).items.get('moving')).toMatchObject({
      parentItemId: 'source',
      targetId: 'source:content',
      targetOrder: 0,
      representation: 'reparent',
      overlayStacking: {
        sourceParentItemId: 'source',
        targetParentItemId: 'target',
        sourceAncestorItemIds: ['source'],
        targetAncestorItemIds: ['target'],
        targetId: 'target:content',
        targetOrder: 1,
      },
    })
  })

  it('keeps original overlay endpoints when a sibling reflow retargets an active reparent', () => {
    const beforeFirst = snapshot(0, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'source:content', 0, 'source'),
      item('sibling', 'target:content', 0, 'target'),
    ])
    const afterFirst = snapshot(0, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'target:content', 10, 'target'),
      item('sibling', 'target:content', 20, 'target'),
    ])
    const beforeSecond = snapshot(500, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'target:content', 10, 'target'),
      item('sibling', 'target:content', 20, 'target'),
    ])
    const afterSecond = snapshot(500, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'target:content', 30, 'target'),
      item('sibling', 'source:content', 20, 'source'),
    ])
    const graph = buildMotionGraph([
      boundary('moving-first', 0, beforeFirst, afterFirst, [intent('moving', 0, 1_000)]),
      boundary('sibling-reflow', 500, beforeSecond, afterSecond, [intent('sibling', 500, 1_000)]),
    ])

    expect(resolvePresentationFrame(graph, afterSecond, 750).items.get('moving')?.overlayStacking)
      .toMatchObject({
        sourceParentItemId: 'source',
        targetParentItemId: 'target',
        sourceAncestorItemIds: ['source'],
        targetAncestorItemIds: ['target'],
      })
  })

  it('resolves a child against the parent pose at the child endpoint when the parent starts later', () => {
    const childBefore = snapshot(1_200, [
      item('source-list', 'source:content', 0),
      item('moving', 'source:list', 10, 'source-list'),
    ])
    const childAfter = snapshot(2_200, [
      item('target-frame', 'root', 700),
      item('target-list', 'target:content', 0, 'target-frame'),
      item('moving', 'target:list', 10, 'target-list'),
    ])
    const parentBefore = snapshot(2_000, [
      item('target-frame', 'root', 300),
      item('target-list', 'target:content', 0, 'target-frame'),
    ])
    const parentAfter = snapshot(10_000, [
      item('target-frame', 'root', 700),
      item('target-list', 'target:content', 0, 'target-frame'),
    ])
    const graph = buildMotionGraph([
      boundary('child-starts-first', 1_200, childBefore, childAfter, [{
        ...intent('moving', 1_200, 1_000),
        targetReflow: true,
      }]),
      boundary('parent-starts-later', 2_000, parentBefore, parentAfter, [intent('target-frame', 2_000, 8_000)]),
    ])

    const atChildStart = resolvePresentationFrame(graph, childBefore, 1_200)
    const frame = resolvePresentationFrame(graph, childBefore, 1_500)
    const atChildLast = resolvePresentationFrame(graph, childBefore, 2_200)

    // At 1500 ms, K has not started its own move. Qa must head toward K's
    // source pose, not toward K's eventual 700 pose.
    expect(originX(atChildStart, 'moving')).toBeCloseTo(10)
    expect(originX(frame, 'moving')).toBeCloseTo(100)
    // At Qa's LAST, K is 200 ms into its own 8000 ms transition: 300 + 10
    // for the target list, then the item's local offset 10.
    expect(originX(atChildLast, 'moving')).toBeCloseTo(320)
  })

  it('rests an item before its already-known first segment under its current ancestors', () => {
    // A seek backwards keeps the segments of an earlier pass: F will leave A at 2000, and its
    // FIRST context records A where A will be then (200). At 1200, A is still at 100.
    const itemBefore = snapshot(1_200, [
      item('A', 'root', 100),
      item('F', 'A:content', 10, 'A'),
      item('Q', 'F:content', 30, 'F'),
    ])
    const itemAfter = snapshot(1_200, [
      item('A', 'root', 100),
      item('F', 'A:content', 10, 'A'),
      item('Q', 'F:content', 0, 'F'),
    ])
    const frameBefore = snapshot(2_000, [
      item('A', 'root', 200),
      item('F', 'A:content', 10, 'A'),
      item('B', 'root', 600),
    ])
    const frameAfter = snapshot(2_000, [
      item('A', 'root', 200),
      item('B', 'root', 600),
      item('F', 'B:content', 10, 'B'),
    ])
    const graph = buildMotionGraph([
      boundary('item-reflow', 1_200, itemBefore, itemAfter, [intent('Q', 1_200, 875)]),
      boundary('frame-leaves', 2_000, frameBefore, frameAfter, [intent('F', 2_000, 7_000)]),
    ])

    const frame = resolvePresentationFrame(graph, itemAfter, 1_200)

    // F rests where the current layout puts it, under A at 100, not under A at 200.
    expect(originX(frame, 'F')).toBeCloseTo(110)
    // Q starts from its FIRST pose, resolved under the same ancestors as F: a local FLIP of Q
    // against F carries no offset from F's future instant.
    expect(originX(frame, 'Q')).toBeCloseTo(140)
  })

  it('prepares future ancestor tracks before retargeting an active child', () => {
    const childBefore = snapshot(1_200, [
      item('source', 'root', 0),
      item('target-frame', 'root', 100),
      item('target-list', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'source:content', 0, 'source'),
      item('sibling', 'target-list:content', 20, 'target-list'),
    ])
    const childAfter = snapshot(2_075, [
      item('source', 'root', 0),
      item('target-frame', 'root', 500),
      item('target-list', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'target-list:content', 0, 'target-list'),
      item('sibling', 'target-list:content', 20, 'target-list'),
    ])
    const reflowBefore = snapshot(1_700, [
      item('source', 'root', 0),
      item('target-frame', 'root', 100),
      item('target-list', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'target-list:content', 0, 'target-list'),
      item('sibling', 'target-list:content', 20, 'target-list'),
    ])
    const reflowAfter = snapshot(1_700, [
      item('source', 'root', 0),
      item('target-frame', 'root', 100),
      item('target-list', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'target-list:content', 10, 'target-list'),
      item('sibling', 'source:content', 20, 'source'),
    ])
    const parentBefore = snapshot(2_000, [
      item('source', 'root', 0),
      item('target-frame', 'root', 100),
      item('target-list', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'target-list:content', 10, 'target-list'),
      item('sibling', 'source:content', 20, 'source'),
    ])
    const parentAfter = snapshot(3_000, [
      item('source', 'root', 0),
      item('target-frame', 'root', 500),
      item('target-list', 'target-frame:content', 0, 'target-frame'),
      item('moving', 'target-list:content', 10, 'target-list'),
      item('sibling', 'source:content', 20, 'source'),
    ])
    const graph = buildMotionGraph([
      {
        ...boundary('child-starts-first', 1_200, childBefore, childAfter, [{
          ...intent('moving', 1_200, 875),
          targetReflow: true,
        }]),
        afterStart: snapshot(1_200, [
          item('source', 'root', 0),
          item('target-frame', 'root', 100),
          item('target-list', 'target-frame:content', 0, 'target-frame'),
          item('sibling', 'target-list:content', 20, 'target-list'),
        ]),
      },
      boundary('sibling-leaves', 1_700, reflowBefore, reflowAfter, [{
        ...intent('sibling', 1_700, 875),
        targetReflow: true,
      }]),
      boundary('ancestor-starts-later', 2_000, parentBefore, parentAfter, [{
        ...intent('target-frame', 2_000, 1_000),
        targetReflow: false,
      }]),
    ])

    const beforeBoundary = resolvePresentationFrame(graph, reflowBefore, 1_699.999).items.get('moving')?.pose
    const atBoundary = resolvePresentationFrame(graph, reflowAfter, 1_700).items.get('moving')?.pose
    if (beforeBoundary === undefined || atBoundary === undefined) throw new Error('Future ancestor retarget test item is missing.')

    expect(graph.tracksByItem.has('target-frame')).toBe(true)
    expect(atBoundary.rect.left).toBeCloseTo(beforeBoundary.rect.left, 3)
    expect(atBoundary.rect.top).toBeCloseTo(beforeBoundary.rect.top, 3)
  })

  it('holds an action pose during its delay and resolves it from the same graph', () => {
    const before = snapshot(0, [item('A', 'root', 0)])
    const after = snapshot(0, [item('A', 'root', 100)])
    const graph = buildMotionGraph([
      boundary('delayed-action', 0, before, after, [{
        ...intent('A', 0, 1000),
        delay: 200,
      }]),
    ])

    expect(originX(resolvePresentationFrame(graph, after, 100), 'A')).toBeCloseTo(0)
    expect(originX(resolvePresentationFrame(graph, after, 700), 'A')).toBeCloseTo(50)
    expect(originX(resolvePresentationFrame(graph, after, 1200), 'A')).toBeCloseTo(100)
    expect(graph.tracksByItem.get('A')?.segments[0]?.endAt).toBe(1200)
  })

  it('keeps unchanged descendants out of the presentation frame', () => {
    const before = snapshot(0, nestedDefinitions(0))
    const after = snapshot(0, nestedDefinitions(100))
    const graph = buildMotionGraph([
      boundary('deep-parent', 0, before, after, [intent('P1', 0, 1000)]),
    ])
    const frame = resolvePresentationFrame(graph, after, 500)

    expect([...graph.tracksByItem.keys()]).toEqual(['P1'])
    expect(originX(frame, 'P1')).toBeCloseTo(50)
    expect(frame.items.has('P5')).toBe(false)
  })

  it('keeps an independently animated context ancestor out of the FLIP tracks', () => {
    const before = snapshot(100, [
      item('C', 'root', 0),
      item('D', 'root', 300),
      item('M', 'C:content', 10, 'C'),
    ])
    const after = snapshot(100, [
      item('C', 'root', 100),
      item('D', 'root', 300),
      item('M', 'D:content', 10, 'D'),
    ])
    const graph = buildMotionGraph([
      boundary('move-child', 100, before, after, [intent('M', 100, 1000)]),
    ])

    expect([...graph.tracksByItem.keys()]).toEqual(['M'])
    const frame = resolvePresentationFrame(graph, after, 500)
    expect(frame.items.has('C')).toBe(false)
    expect(frame.items.get('M')?.representation).toBe('reparent')
  })

  it('prepares only the affected branch for frame resolution', () => {
    const before = snapshot(0, [
      item('A', 'root', 0),
      item('A-child', 'A:content', 10, 'A'),
      item('unrelated', 'other', 500),
    ])
    const after = snapshot(0, [
      item('A', 'root', 100),
      item('A-child', 'A:content', 10, 'A'),
      item('unrelated', 'other', 500),
    ])
    const graph = buildMotionGraph([
      boundary('branch', 0, before, after, [intent('A', 0, 1000)]),
    ])

    expect(graph.presentationItemIds).toEqual(['A'])
    expect(resolvePresentationFrame(graph, after, 500).items.has('unrelated')).toBe(false)
  })

  it('retargets from the already resolved pose when a second boundary overlaps the first', () => {
    const beforeFirst = snapshot(0, [item('A', 'root', 0), item('B', 'root', 0)])
    const afterFirst = snapshot(0, [item('A', 'root', 100), item('B', 'root', 0)])
    const beforeSecond = snapshot(500, [item('A', 'root', 100), item('B', 'root', 0)])
    const afterSecond = snapshot(500, [item('A', 'root', 200), item('B', 'root', 100)])
    const graph = buildMotionGraph([
      boundary('first', 0, beforeFirst, afterFirst, [intent('A', 0, 1000)]),
      boundary('second', 500, beforeSecond, afterSecond, [intent('B', 500, 1000)]),
    ])

    expect(originX(resolvePresentationFrame(graph, afterFirst, 499), 'A')).toBeCloseTo(49.9)
    expect(originX(resolvePresentationFrame(graph, afterSecond, 500), 'A')).toBeCloseTo(50)
    expect(originX(resolvePresentationFrame(graph, afterSecond, 750), 'A')).toBeCloseTo(125)
    expect(originX(resolvePresentationFrame(graph, afterSecond, 1500), 'A')).toBeCloseTo(200)
    expect(graph.tracksByItem.get('A')?.segments).toHaveLength(1)
  })

  it('retargets a curved direct path without a positional jump at a sibling boundary', () => {
    const beforeFirst = snapshot(0, [item('A', 'root', 0), item('B', 'root', 0)])
    const afterFirst = snapshot(0, [item('A', 'root', 100), item('B', 'root', 0)])
    const beforeSecond = snapshot(500, [item('A', 'root', 100), item('B', 'root', 0)])
    const afterSecond = snapshot(500, [item('A', 'root', 200), item('B', 'root', 100)])
    const graph = buildMotionGraph([
      boundary('curved-first', 0, beforeFirst, afterFirst, [{
        ...intent('A', 0, 1000),
        path: preparePath({ control: [0.5, 1] }),
      }]),
      boundary('curved-second', 500, beforeSecond, afterSecond, [intent('B', 500, 1000)]),
    ])

    const beforeBoundary = resolvePresentationFrame(graph, afterFirst, 499.999)
    const atBoundary = resolvePresentationFrame(graph, afterSecond, 500)
    const beforeRect = beforeBoundary.items.get('A')?.pose.rect
    const boundaryRect = atBoundary.items.get('A')?.pose.rect
    if (beforeRect === undefined || boundaryRect === undefined) throw new Error('Curved retarget test item is missing.')

    expect(boundaryRect.left).toBeCloseTo(beforeRect.left, 3)
    expect(boundaryRect.top).toBeCloseTo(beforeRect.top, 3)
    expect(graph.tracksByItem.get('A')?.segments).toHaveLength(1)
    expect(graph.tracksByItem.get('A')?.segments[0]?.path).toBeDefined()
  })

  it('resolves an active mover against its committed slot before a later reflow', () => {
    const beforeFirst = snapshot(0, [item('A', 'root', 0), item('B', 'root', 0)])
    const afterFirstStart = snapshot(0, [item('A', 'root', 100), item('B', 'root', 0)])
    const afterFirstEndpoint = snapshot(1_000, [item('A', 'root', 200), item('B', 'root', 100)])
    const beforeSecond = snapshot(500, [item('A', 'root', 100), item('B', 'root', 0)])
    const afterSecond = snapshot(1_500, [item('A', 'root', 200), item('B', 'root', 100)])
    const path = preparePath({ control: [0.5, 1] }, { traversal: 'parameter' })
    const graph = buildMotionGraph([
      {
        ...boundary('first-slot', 0, beforeFirst, afterFirstEndpoint, [{
          ...intent('A', 0, 1_000),
          path,
          targetReflow: true,
        }]),
        afterStart: afterFirstStart,
      },
      boundary('second-slot', 500, beforeSecond, afterSecond, [{
        ...intent('B', 500, 1_000),
        targetReflow: true,
      }]),
    ])
    const timeline = buildNaturalLayoutTimeline([
      {
        ...boundary('first-slot', 0, beforeFirst, afterFirstEndpoint, [{
          ...intent('A', 0, 1_000),
          path,
          targetReflow: true,
        }]),
        afterStart: afterFirstStart,
      },
      boundary('second-slot', 500, beforeSecond, afterSecond, [{
        ...intent('B', 500, 1_000),
        targetReflow: true,
      }]),
    ])

    const naturalBeforeReflow = resolveNaturalLayout(timeline, 499)
    const beforeReflow = resolvePresentationFrame(graph, naturalBeforeReflow, 499).items.get('A')?.pose
    const atReflow = resolvePresentationFrame(graph, resolveNaturalLayout(timeline, 500), 500).items.get('A')?.pose
    if (beforeReflow === undefined || atReflow === undefined) throw new Error('Slot retarget test item is missing.')

    expect(naturalBeforeReflow.items.get('A')?.localPose.origin[0]).toBe(100)
    expect(Math.abs(atReflow.rect.left - beforeReflow.rect.left)).toBeLessThan(0.5)
    expect(Math.abs(atReflow.rect.top - beforeReflow.rect.top)).toBeLessThan(0.5)
  })

  it('resolves a retarget destination through an ancestor already in motion', () => {
    const beforeFirst = snapshot(0, [
      item('parent', 'root', 0),
      item('list', 'parent:content', 0, 'parent'),
      item('source', 'root', 300),
      item('moving', 'source:content', 0, 'source'),
      item('leaving', 'list:content', 0, 'list'),
    ])
    const afterFirst = snapshot(1_000, [
      item('parent', 'root', 100),
      item('list', 'parent:content', 0, 'parent'),
      item('source', 'root', 300),
      item('moving', 'list:content', 10, 'list'),
      item('leaving', 'list:content', 0, 'list'),
    ])
    const beforeSecond = snapshot(500, [
      item('parent', 'root', 0),
      item('list', 'parent:content', 0, 'parent'),
      item('source', 'root', 300),
      item('moving', 'list:content', 10, 'list'),
      item('leaving', 'list:content', 0, 'list'),
    ])
    const afterSecond = snapshot(500, [
      item('parent', 'root', 0),
      item('list', 'parent:content', 0, 'parent'),
      item('source', 'root', 300),
      item('moving', 'list:content', 20, 'list'),
      item('leaving', 'source:content', 0, 'source'),
    ])
    const graph = buildMotionGraph([
      boundary('moving-start', 0, beforeFirst, afterFirst, [
        { ...intent('parent', 0, 1_000), targetReflow: false },
        { ...intent('moving', 0, 1_000), targetReflow: true },
      ]),
      boundary('ancestor-reflow', 500, beforeSecond, afterSecond, [
        { ...intent('leaving', 500, 1_000), targetReflow: true },
      ]),
    ])

    const beforeBoundary = resolvePresentationFrame(graph, beforeSecond, 499.999).items.get('moving')?.pose
    const atBoundary = resolvePresentationFrame(graph, afterSecond, 500).items.get('moving')?.pose
    if (beforeBoundary === undefined || atBoundary === undefined) throw new Error('Ancestor retarget test item is missing.')

    expect(atBoundary.rect.left).toBeCloseTo(beforeBoundary.rect.left, 3)
    expect(atBoundary.rect.top).toBeCloseTo(beforeBoundary.rect.top, 3)
  })

  it('retargets an active move when its resolved target moves', () => {
    const beforeMove = snapshot(0, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'source:content', 10, 'source'),
    ])
    const afterMove = snapshot(1_000, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'target:content', 10, 'target'),
    ])
    const beforeTargetMove = snapshot(500, [
      item('target', 'root', 100),
      item('source', 'root', 0),
    ])
    const afterTargetMove = snapshot(1_000, [
      item('target', 'root', 200),
      item('source', 'root', 0),
    ])
    const firstBoundary = boundary('move-to-target', 0, beforeMove, afterMove, [{
      ...intent('moving', 0, 1_000),
      targetReflow: true,
    }])
    const targetBoundary = boundary('target-move', 500, beforeTargetMove, afterTargetMove, [{
      ...intent('target', 500, 500),
      targetReflow: false,
    }])
    const graph = buildMotionGraph([firstBoundary, targetBoundary])
    const timeline = buildNaturalLayoutTimeline([firstBoundary, targetBoundary])

    const beforeRetarget = resolvePresentationFrame(
      graph,
      resolveNaturalLayout(timeline, 499.999),
      499.999,
    ).items.get('moving')?.pose
    const atRetarget = resolvePresentationFrame(
      graph,
      resolveNaturalLayout(timeline, 500),
      500,
    ).items.get('moving')?.pose
    const atTargetEndpoint = resolvePresentationFrame(
      graph,
      resolveNaturalLayout(timeline, 1_000),
      1_000,
    ).items.get('moving')?.pose

    if (beforeRetarget === undefined || atRetarget === undefined || atTargetEndpoint === undefined) {
      throw new Error('Target dependency retarget test item is missing.')
    }

    expect(atRetarget.rect.left).toBeCloseTo(beforeRetarget.rect.left, 3)
    expect(atRetarget.rect.top).toBeCloseTo(beforeRetarget.rect.top, 3)
    expect(atRetarget.rect.left).toBeCloseTo(60, 3)
    expect(atTargetEndpoint.rect.left).toBeCloseTo(210, 3)
    expect(graph.tracksByItem.get('moving')?.segments[0]?.retargets).toHaveLength(1)
  })

  it('does not retarget a child when an ancestor only advances during an unrelated reflow', () => {
    const parentBefore = snapshot(0, [
      item('source', 'root', 0),
      rotatedItem('target', 'root', 100, 12),
    ])
    const parentAfter = snapshot(9_350, [
      item('source', 'root', 0),
      rotatedItem('target', 'root', 100, -8),
    ])
    const transferBefore = snapshot(2_000, [
      item('source', 'root', 0),
      rotatedItem('target', 'root', 100, 8),
      item('moving', 'source:content', 10, 'source'),
    ])
    const transferAfterStart = snapshot(2_000, [
      item('source', 'root', 0),
      rotatedItem('target', 'root', 100, 8),
      item('moving', 'target:content', 10, 'target'),
    ])
    const transferAfter = snapshot(9_275, [
      item('source', 'root', 0),
      rotatedItem('target', 'root', 100, -8),
      item('moving', 'target:content', 10, 'target'),
    ])
    const siblingBefore = snapshot(2_200, [
      item('source', 'root', 0),
      rotatedItem('target', 'root', 100, 7.5),
      item('moving', 'target:content', 10, 'target'),
      item('sibling', 'target:content', 20, 'target'),
    ])
    const siblingAfterStart = snapshot(2_200, [
      item('source', 'root', 0),
      rotatedItem('target', 'root', 100, 7.5),
      item('moving', 'target:content', 10, 'target'),
      item('sibling', 'source:content', 20, 'source'),
    ])
    const siblingAfter = snapshot(3_075, [
      item('source', 'root', 0),
      rotatedItem('target', 'root', 5.5, 6),
      item('moving', 'target:content', 10, 'target'),
      item('sibling', 'source:content', 20, 'source'),
    ])

    const graph = buildMotionGraph([
      boundary('target-motion', 0, parentBefore, parentAfter, [{
        ...intent('target', 0, 9_350),
        targetReflow: false,
      }]),
      {
        ...boundary('transfer', 2_000, transferBefore, transferAfter, [{
          ...intent('moving', 2_000, 7_275),
          targetReflow: true,
        }]),
        afterStart: transferAfterStart,
      },
      {
        ...boundary('sibling-reflow', 2_200, siblingBefore, siblingAfter, [{
          ...intent('sibling', 2_200, 875),
          targetReflow: true,
        }]),
        afterStart: siblingAfterStart,
      },
    ])

    expect(graph.tracksByItem.get('moving')?.segments[0]?.retargets).toBeUndefined()
  })

  it('restarts a direct move from the visible pose and keeps the original end time', () => {
    const beforeMove = snapshot(0, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'source:content', 10, 'source'),
    ])
    const afterMove = snapshot(1_000, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'target:content', 10, 'target'),
    ])
    const beforeRecalculation = snapshot(500, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'target:content', 10, 'target'),
    ])
    const afterRecalculation = snapshot(1_000, [
      item('source', 'root', 0),
      item('target', 'root', 200),
      item('moving', 'target:content', 10, 'target'),
    ])
    const graph = buildMotionGraph([
      boundary('move-to-target', 0, beforeMove, afterMove, [{
        ...intent('moving', 0, 1_000),
        targetReflow: true,
      }]),
      boundary('target-recalculation', 500, beforeRecalculation, afterRecalculation, [
        {
          ...intent('target', 500, 500),
          targetReflow: false,
        },
        {
          ...intent('moving', 500, 1_000),
          targetReflow: true,
        },
      ]),
    ])

    const beforeRecalculationFrame = resolvePresentationFrame(graph, beforeRecalculation, 499.999)
    const atRecalculationFrame = resolvePresentationFrame(graph, afterRecalculation, 500)
    const finalFrame = resolvePresentationFrame(graph, afterRecalculation, 1_000)
    const beforePose = beforeRecalculationFrame.items.get('moving')?.pose
    const recalculatedPose = atRecalculationFrame.items.get('moving')?.pose
    if (beforePose === undefined || recalculatedPose === undefined) {
      throw new Error('Direct move replacement test item is missing.')
    }

    expect(recalculatedPose.rect.left).toBeCloseTo(beforePose.rect.left, 3)
    expect(recalculatedPose.rect.left).toBeCloseTo(60, 3)
    expect(finalFrame.items.get('moving')?.pose.rect.left).toBeCloseTo(210, 3)
    expect(graph.tracksByItem.get('moving')?.segments).toHaveLength(2)
    expect(graph.tracksByItem.get('moving')?.segments[1]).toMatchObject({
      startAt: 500,
      endAt: 1_000,
      duration: 500,
      delay: 0,
    })
  })

  it('does not retarget a move when an unrelated sibling shares its target id', () => {
    const beforeMove = snapshot(0, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'source:content', 10, 'source'),
    ])
    const afterMove = snapshot(1_000, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving', 'target:content', 10, 'target'),
    ])
    const beforeSiblingMove = snapshot(500, [
      item('target', 'root', 100),
      item('source', 'root', 0),
      item('sibling', 'target:content', 20, 'target'),
    ])
    const afterSiblingMove = snapshot(1_000, [
      item('target', 'root', 100),
      item('source', 'root', 0),
      item('sibling', 'target:content', 40, 'target'),
    ])
    const graph = buildMotionGraph([
      boundary('move-to-target', 0, beforeMove, afterMove, [{
        ...intent('moving', 0, 1_000),
        targetReflow: true,
      }]),
      boundary('sibling-move', 500, beforeSiblingMove, afterSiblingMove, [{
        ...intent('sibling', 500, 500),
        targetReflow: false,
      }]),
    ])

    expect(graph.tracksByItem.get('moving')?.segments[0]?.retargets).toBeUndefined()
  })

  it('retargets every active move attached to the same concrete target', () => {
    const beforeMove = snapshot(0, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving-a', 'source:content', 10, 'source'),
      item('moving-b', 'source:content', 20, 'source'),
    ])
    const afterMove = snapshot(1_000, [
      item('source', 'root', 0),
      item('target', 'root', 100),
      item('moving-a', 'target:content', 10, 'target'),
      item('moving-b', 'target:content', 20, 'target'),
    ])
    const beforeTargetMove = snapshot(500, [
      item('target', 'root', 100),
      item('source', 'root', 0),
    ])
    const afterTargetMove = snapshot(1_000, [
      item('target', 'root', 200),
      item('source', 'root', 0),
    ])
    const graph = buildMotionGraph([
      boundary('moves-to-target', 0, beforeMove, afterMove, [
        { ...intent('moving-a', 0, 1_000), targetReflow: true },
        { ...intent('moving-b', 0, 1_000), targetReflow: true },
      ]),
      boundary('target-move', 500, beforeTargetMove, afterTargetMove, [{
        ...intent('target', 500, 500),
        targetReflow: false,
      }]),
    ])

    expect(graph.tracksByItem.get('moving-a')?.segments[0]?.retargets).toHaveLength(1)
    expect(graph.tracksByItem.get('moving-b')?.segments[0]?.retargets).toHaveLength(1)
  })

  it('does not retarget an overlapping segment superseded by a newer move', () => {
    const beforeFirstMove = snapshot(0, [
      item('source', 'root', 0),
      item('target-a', 'root', 100),
      item('target-b', 'root', 300),
      item('moving', 'source:content', 10, 'source'),
    ])
    const afterFirstMove = snapshot(1_000, [
      item('source', 'root', 0),
      item('target-a', 'root', 100),
      item('target-b', 'root', 300),
      item('moving', 'target-a:content', 10, 'target-a'),
    ])
    const beforeSecondMove = snapshot(500, [
      item('source', 'root', 0),
      item('target-a', 'root', 100),
      item('target-b', 'root', 300),
      item('moving', 'target-a:content', 10, 'target-a'),
    ])
    const afterSecondMove = snapshot(1_000, [
      item('source', 'root', 0),
      item('target-a', 'root', 100),
      item('target-b', 'root', 300),
      item('moving', 'target-b:content', 20, 'target-b'),
    ])
    const beforeTargetMove = snapshot(700, [
      item('target-a', 'root', 100),
      item('target-b', 'root', 300),
    ])
    const afterTargetMove = snapshot(1_000, [
      item('target-a', 'root', 200),
      item('target-b', 'root', 300),
    ])
    const graph = buildMotionGraph([
      boundary('first-move', 0, beforeFirstMove, afterFirstMove, [{
        ...intent('moving', 0, 1_000),
        targetReflow: true,
      }]),
      boundary('second-move', 500, beforeSecondMove, afterSecondMove, [{
        ...intent('moving', 500, 500),
        targetReflow: true,
      }]),
      boundary('target-a-move', 700, beforeTargetMove, afterTargetMove, [{
        ...intent('target-a', 700, 300),
        targetReflow: false,
      }]),
    ])

    const segments = graph.tracksByItem.get('moving')?.segments
    expect(segments).toHaveLength(2)
    expect(segments?.[0]?.retargets).toBeUndefined()
    expect(segments?.[1]?.retargets).toBeUndefined()
  })

  it('does not import a later sibling reflow into an earlier boundary', () => {
    const before = snapshot(1_700, [
      item('list', 'root', 0),
      item('target', 'root', 700),
      item('moving', 'list:content', 0, 'list'),
      item('sibling', 'list:content', 35, 'list'),
    ])
    const afterStart = snapshot(1_700, [
      item('list', 'root', 0),
      item('target', 'root', 700),
      item('moving', 'target:content', 0, 'target'),
      item('sibling', 'list:content', 0, 'list'),
    ])
    const endpoint = snapshot(2_700, [
      item('list', 'root', 0),
      item('target', 'root', 700),
      item('moving', 'target:content', 0, 'target'),
      item('sibling', 'list:content', 35, 'list'),
    ])
    const graph = buildMotionGraph([{ ...boundary('earlier-boundary', 1_700, before, endpoint, [{
      ...intent('moving', 1_700, 1_000),
      targetReflow: true,
    }]),
      afterStart,
    }])

    expect(graph.tracksByItem.get('sibling')?.segments[0]?.to.localPose.origin[0]).toBe(0)
    expect(originX(resolvePresentationFrame(graph, afterStart, 1_700), 'sibling')).toBeCloseTo(35)
    expect(originX(resolvePresentationFrame(graph, afterStart, 2_700), 'sibling')).toBeCloseTo(0)
  })

  it('returns the same absolute frame independently of evaluation history', () => {
    const before = snapshot(0, [item('A', 'root', 0)])
    const after = snapshot(0, [item('A', 'root', 100)])
    const graph = buildMotionGraph([
      boundary('absolute', 0, before, after, [intent('A', 0, 1000)]),
    ])

    const directSeek = resolvePresentationFrame(graph, after, 820)
    resolvePresentationFrame(graph, after, 100)
    resolvePresentationFrame(graph, after, 700)
    const playLikeEvaluation = resolvePresentationFrame(graph, after, 820)

    expect(playLikeEvaluation).toEqual(directSeek)
  })

  it('changes graph revision when geometry changes at otherwise identical boundaries', () => {
    const before = snapshot(0, [item('A', 'root', 0)])
    const firstAfter = snapshot(0, [item('A', 'root', 100)])
    const secondAfter = snapshot(0, [item('A', 'root', 200)])
    const firstGraph = buildMotionGraph([
      boundary('geometry', 0, before, firstAfter, [intent('A', 0, 1000)]),
    ])
    const secondGraph = buildMotionGraph([
      boundary('geometry', 0, before, secondAfter, [intent('A', 0, 1000)]),
    ])

    expect(secondGraph.revision).not.toBe(firstGraph.revision)
  })

  it('keeps same-target reflow local and honors an explicit overlay presentation', () => {
    const before = snapshot(0, [item('A', 'list', 0), item('B', 'list', 20)])
    const after = snapshot(0, [item('A', 'list', 20), item('B', 'list', 0)])
    const localGraph = buildMotionGraph([
      boundary('local-list', 0, before, after, [intent('A', 0, 1000)]),
    ])
    const overlayGraph = buildMotionGraph([
      boundary('forced-overlay', 0, before, after, [{
        ...intent('A', 0, 1000),
        presentationMode: 'reparent',
      }]),
    ])

    expect(resolvePresentationFrame(localGraph, after, 500).items.get('A')?.representation).toBe('local')
    expect(resolvePresentationFrame(localGraph, after, 500).items.get('B')?.representation).toBe('local')
    expect(resolvePresentationFrame(overlayGraph, after, 500).items.get('A')?.representation).toBe('reparent')
  })
})

/** Creates one synthetic layout snapshot and derives all root poses recursively. */
function snapshot(timeMs: number, definitions: readonly ItemDefinition[]): LayoutSnapshot {
  const byId = new Map(definitions.map((definition) => [definition.id, definition]))
  const targetOrders = new Map<string, number>()
  for (const definition of definitions) {
    const nextOrder = targetOrders.get(definition.targetId) ?? 0
    targetOrders.set(definition.targetId, nextOrder + 1)
    targetOrders.set(`${definition.targetId}:${definition.id}`, nextOrder)
  }
  const items = new Map<string, LayoutItemSnapshot>()
  const visiting = new Set<string>()
  for (const definition of definitions) resolve(definition.id)
  return Object.freeze({ timeMs, revision: JSON.stringify(definitions), items })

  function resolve(id: string): LayoutItemSnapshot {
    const existing = items.get(id)
    if (existing !== undefined) return existing
    if (visiting.has(id)) throw new Error(`Synthetic layout cycle: ${id}`)
    const definition = byId.get(id)
    if (definition === undefined) throw new Error(`Synthetic layout item is missing: ${id}`)
    visiting.add(id)
    const localPose = relativePose(
      definition.x,
      definition.y ?? 0,
      definition.matrix,
      definition.width,
      definition.height,
    )
    const parentPose = definition.parentId === undefined
      ? createMotionRootPose()
      : resolve(definition.parentId).rootPose
    const resolved = Object.freeze({
      itemId: id,
      ...(definition.parentId === undefined ? {} : { parentItemId: definition.parentId }),
      targetId: definition.targetId,
      targetOrder: targetOrders.get(`${definition.targetId}:${definition.id}`) ?? Number.MAX_SAFE_INTEGER,
      localPose,
      rootPose: composeMotionPose(parentPose, localPose),
    })
    items.set(id, resolved)
    visiting.delete(id)
    return resolved
  }
}

/** Creates one synthetic translation-only local pose. */
function relativePose(
  x: number,
  y: number,
  matrix = IDENTITY_MATRIX,
  width = 10,
  height = 10,
): RelativeMotionPose {
  return Object.freeze({ origin: [x, y] as const, layoutOrigin: [x, y] as const, matrix, width, height })
}

/** Creates one direct intent using a linear easing for exact assertions. */
function intent(itemId: string, startAt: number, duration: number, delay = 0): MotionIntent {
  return Object.freeze({ id: `${itemId}:${startAt}`, itemId, startAt, duration, delay, ease: 'linear', presentationMode: 'local' })
}

/** Creates one immutable synthetic event boundary. */
function boundary(
  id: string,
  timeMs: number,
  before: LayoutSnapshot,
  after: LayoutSnapshot,
  intents: readonly MotionIntent[],
): MotionBoundary {
  return Object.freeze({ id, timeMs, before, after, intents: Object.freeze([...intents]) })
}

/** Creates one concise synthetic item definition. */
function item(id: string, targetId: string, x: number, parentId?: string): ItemDefinition {
  return Object.freeze({ id, targetId, x, ...(parentId === undefined ? {} : { parentId }) })
}

/** Creates one synthetic item with an explicit measured local size. */
function itemWithSize(
  id: string,
  targetId: string,
  x: number,
  width: number,
  height: number,
  parentId?: string,
): ItemDefinition {
  return Object.freeze({
    ...item(id, targetId, x, parentId),
    width,
    height,
  })
}

/** Creates one synthetic item with a measured affine rotation. */
function rotatedItem(id: string, targetId: string, x: number, degrees: number, parentId?: string): ItemDefinition {
  return Object.freeze({
    ...item(id, targetId, x, parentId),
    matrix: createRotateMatrix(degrees * Math.PI / 180),
  })
}

/** Creates a five-level hierarchy whose root is the only moving attachment. */
function nestedDefinitions(rootX: number): readonly ItemDefinition[] {
  return [
    item('P1', 'root', rootX),
    item('P2', 'P1:content', 10, 'P1'),
    item('P3', 'P2:content', 10, 'P2'),
    item('P4', 'P3:content', 10, 'P3'),
    item('P5', 'P4:content', 10, 'P4'),
  ]
}

/** Reads one resolved root origin for an assertion. */
function originX(frame: ReturnType<typeof resolvePresentationFrame>, itemId: string): number {
  const itemPresentation = frame.items.get(itemId)
  if (itemPresentation === undefined) throw new Error(`Presentation item is missing: ${itemId}`)
  return itemPresentation.pose.origin.x
}

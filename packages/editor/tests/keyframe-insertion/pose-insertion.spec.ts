/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createActor } from 'xstate'
import { CodPlay, type CodPlayFrameScheduler } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorCoordinationBridge } from '../../src/app/bridges/editor-coordination-bridge'
import { createScenePlayerBridge } from '../../src/app/bridges/scene-player-bridge'
import { createSequenceEditorBridge } from '../../src/app/bridges/sequence-editor-bridge'
import { readLogicalLength, readLogicalNumber, snapshotItemStyle } from '../../src/app/bridges/presentation-reading'
import { EditorPlayerCommandFacade } from '../../src/app/commands/editor-player-command-facade'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'
import { resolveMotionOverlaySegments } from '../../src/app/bridges/decor-edit/motion-projection'
import { SegmentChain, segmentProgress } from '../../src/segment-model/segment-chain'
import { motionPathPointAtProgress } from '../../src/motion-editor/geometry'
import { editRegistryKey } from '../../src/app/bridges/decor-edit/decor-edit-session-machine'
import { modificationsFromDecorPatch } from '../../src/decor-editor/modified-properties'
import type { DecorPatch } from '../../src/decor-editor/types'

/** Records a temporary Decor edit in the session registry: the candidate of its time (M6b). */
function temporaryEdit(coordination: EditorCoordinationBridge, itemId: string, timeMs: number, patch: DecorPatch): void {
  coordination.editSession.send({ type: 'REGISTRY_SET', key: editRegistryKey(itemId, timeMs), state: { base: {}, modifications: modificationsFromDecorPatch({}, patch), temporary: true } })
}

const MANUAL: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }
const ARC = 'M 0 0 A 0.5 0.5 0 0 1 1 0'

/**
 * One item moving, resizing, turning and scaling between two pose keyframes, 0 s and 5 s. On a curve
 * the box and its pivot keep their size and place in the box: CodPlay's path tween keeps the pivot on
 * the path only then (compensation of a varying pivot offset: open CodPlay decision, 5 Dec.).
 */
function movingScene(options: { type?: Item['type']; path?: string; tangent?: boolean; colors?: boolean; pivots?: boolean } = {}): EditorScene {
  const item: Item = {
    id: 'mover', type: options.type ?? 'text', parentId: null, order: 'a', visible: true,
    contentId: options.type === 'bloc' ? null : 'mover-content', initialDecorId: 'first',
    ...(options.tangent ? { rotationMode: 'tangent' as const } : {}),
    keyframes: [{ id: 'kf-first', timeMs: 0, decorId: 'first', channel: 'pose' }, { id: 'kf-last', timeMs: 5000, decorId: 'last', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 5000, easing: 'linear' } }],
  }
  return {
    id: 'pose-insertion',
    meta: { title: 'Pose insertion', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
    items: [item],
    contents: options.type === 'bloc' ? {} : { 'mover-content': { id: 'mover-content', type: 'text', text: 'Mover' } },
    decors: {
      root: { id: 'root' },
      first: {
        id: 'first',
        offset: { translate: { x: 10, y: 10 }, width: 20, height: 12, ...(options.tangent ? {} : { rotate: 0 }), scale: { x: 1, y: 1 }, ...(options.pivots ? { rotationOrigin: { fx: 0.8, fy: 0.2 } } : {}) },
        ...(options.colors ? { style: { 'background-color': '#ff0000' } } : {}),
      },
      last: {
        id: 'last',
        offset: {
          translate: { x: 60, y: 30 },
          ...(options.path === undefined ? { width: 30, height: 18 } : { width: 20, height: 12 }),
          ...(options.tangent ? {} : { rotate: 40 }),
          scale: { x: 1.5, y: 1.5 },
          ...(options.pivots ? { rotationOrigin: { fx: 0.8, fy: 0.2 } } : {}),
        },
        ...(options.path === undefined ? {} : { path: options.path }),
        ...(options.colors ? { style: { 'background-color': '#0000ff' } } : {}),
      },
    },
    zones: {},
    markerTracks: {},
  }
}

/** What a scene presents for the item at each author time: its logical frame and rotation. */
async function posesOf(scene: EditorScene, times: number[]) {
  const result = buildSceneDocV2(scene)
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  const owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL, pauseOnDocumentHidden: false })
  const compiled = owner.build({ scene: result.sceneDoc })
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
  const root = document.createElement('div')
  document.body.append(root)
  const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
  const poses: number[][] = []
  for (const time of times) {
    await instance.telco.seek(time + result.preRollMs)
    const style = snapshotItemStyle(instance.snapshot.get(), 'mover')
    poses.push(['x', 'y', 'width', 'height'].map((key) => readLogicalLength(style[key]) ?? Number.NaN).concat(readLogicalNumber(style.rotate) ?? 0))
  }
  owner.destroy()
  root.remove()
  return poses
}

const ROOT_WIDTH_PX = 800

/**
 * Where the item is at `timeMs` on its trajectory, in scene pixels, by the model the overlay draws
 * and the Builder compiles: the point anchored on the path.
 */
function trajectoryPointAt(scene: EditorScene, timeMs: number): number[] {
  const item = scene.items[0]!
  const poses = item.keyframes.filter((keyframe) => keyframe.channel === 'pose').sort((a, b) => a.timeMs - b.timeMs)
  const view = {
    authorTimeMs: timeMs, frameTarget: null, displayFrame: null, authorFrame: null,
    parent: null, commitCandidate: null, frameOwnsEndpoint: false, gestureActive: false,
  }
  const segments = resolveMotionOverlaySegments(scene, item, null, ROOT_WIDTH_PX, null, timeMs, view).segments
  const exact = poses.find((keyframe) => keyframe.timeMs === timeMs)
  if (exact !== undefined) {
    const segment = segments.find((candidate) => candidate.targetKeyframeId === exact.id) ?? segments.find((candidate) => candidate.sourceKeyframeId === exact.id)!
    const geometry = segment.targetKeyframeId === exact.id ? segment.targetGeometry : segment.sourceGeometry
    return [geometry.pathAnchor.x, geometry.pathAnchor.y]
  }
  const around = SegmentChain.poses(scene, item).around(timeMs)!
  const segment = segments.find((candidate) => candidate.sourceKeyframeId === around.source.id && candidate.targetKeyframeId === around.target.id)!
  const progress = segmentProgress(around.clock, timeMs)
  const point = motionPathPointAtProgress(segment.sourceGeometry.pathAnchor, segment.control, segment.targetGeometry.pathAnchor, progress)
  return [point.x, point.y]
}

/**
 * A tangent item turning a right angle at 2 s: (10, 10) → (50, 10) → (50, 40), linear, over 5 s;
 * with `resize`, it grows on the last segment.
 */
function cornerScene(resize = false): EditorScene {
  const scene = movingScene({ tangent: true })
  scene.decors.middle = { id: 'middle', offset: { translate: { x: 50, y: 10 } } }
  scene.decors.last = { id: 'last', offset: { translate: { x: 50, y: 40 }, ...(resize ? { width: 30, height: 18 } : {}) } }
  scene.items[0]!.keyframes = [
    { id: 'kf-first', timeMs: 0, decorId: 'first', channel: 'pose' },
    { id: 'kf-middle', timeMs: 2000, decorId: 'middle', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 2000, easing: 'linear' } },
    { id: 'kf-last', timeMs: 5000, decorId: 'last', channel: 'pose', transitionIn: { kind: 'interpolated', durationMs: 3000, easing: 'linear' } },
  ]
  return scene
}

/** The rotation a scene presents at each author time, built as the scene bridge builds it. */
async function rotationsOf(scene: EditorScene, times: number[]): Promise<number[]> {
  const result = buildSceneDocV2(scene, new Map(), { rootWidthPx: ROOT_WIDTH_PX, pixelRatio: 1 })
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  const owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL, pauseOnDocumentHidden: false })
  const compiled = owner.build({ scene: result.sceneDoc })
  if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
  const root = document.createElement('div')
  document.body.append(root)
  const instance = owner.instances.create({ instanceId: `${scene.id}-rotations`, ...compiled, root })
  const rotations: number[] = []
  for (const time of times) {
    await instance.telco.seek(time + result.preRollMs)
    rotations.push(readLogicalNumber(snapshotItemStyle(instance.snapshot.get(), 'mover').rotate) ?? Number.NaN)
  }
  owner.destroy()
  root.remove()
  return rotations
}

/** The rotation offsets the Builder writes for an item, by action. */
function rotateOffsetsOf(scene: EditorScene) {
  const result = buildSceneDocV2(scene, new Map(), { rootWidthPx: ROOT_WIDTH_PX, pixelRatio: 1 })
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  const actions = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'mover')!.actions as Record<string, { style?: { x?: { rotateOffset?: unknown } } }>
  return Object.fromEntries(Object.entries(actions).flatMap(([name, action]) => action.style?.x?.rotateOffset === undefined ? [] : [[name, action.style.x.rotateOffset]]))
}

describe('keyframe added on the timeline between two pose keyframes', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let coordination: EditorCoordinationBridge
  let sceneBridge: ReturnType<typeof createScenePlayerBridge>
  let sequenceBridge: ReturnType<typeof createSequenceEditorBridge>
  let host: HTMLElement
  let container: HTMLElement
  const turns = async (count = 40) => { for (let turn = 0; turn < count; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0)) }

  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
  })

  afterEach(() => {
    sequenceBridge?.destroy()
    sceneBridge?.destroy()
    coordination?.destroy()
    actions?.destroy()
    actor?.stop()
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  /** Loads the scene in the real editor and double-clicks the item's track at about `x` pixels. */
  async function addKeyframeOnTimeline(scene: EditorScene, x: number): Promise<{ loaded: EditorScene; after: EditorScene }> {
    actor = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(actor)
    actions.loadScene(scene)
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    host = document.createElement('div')
    Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
    container = document.createElement('div')
    document.body.append(host, container)
    sceneBridge = createScenePlayerBridge(host, actor, coordination)
    sequenceBridge = createSequenceEditorBridge(container, actor, coordination, new EditorActionsFacade(actor))
    await turns()
    const loaded = actor.getSnapshot().context.scene!
    const row = container.querySelector<HTMLElement>('.seq-row[data-track-id="mover"]')!
    Object.defineProperty(row, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, right: 1000, bottom: 28, width: 1000, height: 28 }) })
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: 14, detail: 2 }))
    await turns()
    return { loaded, after: actor.getSnapshot().context.scene! }
  }

  const createdKeyframe = (scene: EditorScene) => scene.items[0]!.keyframes.find((keyframe) => keyframe.id !== 'kf-first' && keyframe.id !== 'kf-last')

  /** Samples the poses a scene presents, many times over its length. */
  const dense = Array.from({ length: 101 }, (_value, index) => index * 50)

  /** Distance from a point to the closest segment of a polyline. */
  function distanceToPolyline(point: number[], line: number[][]): number {
    return Math.min(...line.slice(1).map((end, index) => {
      const [ax, ay] = line[index]!
      const [bx, by] = end
      const length2 = (bx! - ax!) ** 2 + (by! - ay!) ** 2
      const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((point[0]! - ax!) * (bx! - ax!) + (point[1]! - ay!) * (by! - ay!)) / length2))
      return Math.hypot(point[0]! - (ax! + t * (bx! - ax!)), point[1]! - (ay! + t * (by! - ay!)))
    }))
  }

  /**
   * The item shows at the keyframe's time the pose it had there (all of it), and still travels the
   * same trajectory. Easing is per segment: cutting one changes the speed between keyframes, so
   * the instants other than the keyframe's are not compared.
   */
  async function expectSameTrajectory(before: EditorScene, after: EditorScene, tolerance: number) {
    const created = createdKeyframe(after)!
    const [[was], [is]] = [await posesOf(before, [created.timeMs]), await posesOf(after, [created.timeMs])]
    is!.forEach((value, field) => expect(value, `field ${field} at the keyframe`).toBeCloseTo(was![field]!, -Math.log10(tolerance)))
    const route = (await posesOf(before, dense)).map((pose) => [pose[0]!, pose[1]!])
    for (const [index, pose] of (await posesOf(after, dense)).entries()) {
      expect(distanceToPolyline([pose[0]!, pose[1]!], route), `t=${dense[index]} leaves the trajectory`).toBeLessThan(0.1)
    }
  }

  /** The item keeps travelling the same curve, and is at the same point at the keyframe's time. */
  function expectSameCurve(before: EditorScene, after: EditorScene) {
    const created = createdKeyframe(after)!
    const route = Array.from({ length: 401 }, (_value, index) => trajectoryPointAt(before, 1 + index * 12.4))
    expect(trajectoryPointAt(after, created.timeMs)[0]).toBeCloseTo(trajectoryPointAt(before, created.timeMs)[0]!, 0)
    expect(trajectoryPointAt(after, created.timeMs)[1]).toBeCloseTo(trajectoryPointAt(before, created.timeMs)[1]!, 0)
    for (const time of dense.filter((candidate) => candidate > 0 && candidate < 5000)) {
      // The cut curve is an approximation, and where the sampled instants fall on it depends on the easing
      // of each half (the new keyframe takes the default one). A redrawn curve would miss by several cqw.
      expect(distanceToPolyline(trajectoryPointAt(after, time), route), `t=${time} leaves the curve`).toBeLessThan(1.5)
    }
  }

  it('keeps the position presented at that time and defines only it: size, rotation and scale keep running, so nothing jumps', async () => {
    const { loaded: before, after } = await addKeyframeOnTimeline(movingScene(), 200)
    const created = createdKeyframe(after)!
    expect(created.timeMs).toBeGreaterThan(0)
    expect(created.timeMs).toBeLessThan(5000)
    expect(created.decorId).not.toBe('first')
    const decor = after.decors[created.decorId]!
    expect(Object.keys(decor.offset!)).toEqual(['translate'])
    expect(decor.offset!.translate!.x).toBeGreaterThan(10)
    expect(decor.offset!.translate!.x).toBeLessThan(60)
    await expectSameTrajectory(before, after, 0.01)
  })

  it('does not freeze the interpolated style: the colours keep cascading', async () => {
    const { after } = await addKeyframeOnTimeline(movingScene({ colors: true }), 200)
    expect(after.decors[createdKeyframe(after)!.decorId]!.style).toBeUndefined()
  })

  it('defines the position and the edit waiting on the keyframe, and nothing else', async () => {
    actor = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(actor)
    actions.loadScene(movingScene())
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    host = document.createElement('div')
    Object.defineProperty(host, 'getBoundingClientRect', { configurable: true, value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
    container = document.createElement('div')
    document.body.append(host, container)
    sceneBridge = createScenePlayerBridge(host, actor, coordination)
    sequenceBridge = createSequenceEditorBridge(container, actor, coordination, new EditorActionsFacade(actor))
    await turns()
    // The author changed the width at 2.4 s, and the colour; nothing else.
    temporaryEdit(coordination, 'mover', 2400, { style: { color: 'red' }, offset: { width: 40 } })
    const row = container.querySelector<HTMLElement>('.seq-row[data-track-id="mover"]')!
    Object.defineProperty(row, 'getBoundingClientRect', { configurable: true, value: () => ({ left: 0, top: 0, right: 1000, bottom: 28, width: 1000, height: 28 }) })
    row.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 200, clientY: 14, detail: 2 }))
    await turns()
    const after = actor.getSnapshot().context.scene!
    const decor = after.decors[createdKeyframe(after)!.decorId]!
    expect(decor.style).toEqual({ color: 'red' })
    expect(decor.offset).toEqual({ width: 40, translate: { x: expect.any(Number), y: expect.any(Number) } })
  })

  it('keeps the item where it was when it is a block, which has no content', async () => {
    const { loaded: before, after } = await addKeyframeOnTimeline(movingScene({ type: 'bloc' }), 200)
    await expectSameTrajectory(before, after, 0.01)
  })

  it('keeps a curved trajectory: the arc is cut in two instead of redrawn between other endpoints', async () => {
    const { loaded: before, after } = await addKeyframeOnTimeline(movingScene({ path: ARC }), 200)
    const created = createdKeyframe(after)!
    expect(after.decors[created.decorId]!.path).toBeDefined()
    expect(after.decors['last']!.path).toBeDefined()
    expect(after.decors['last']!.path).not.toBe(ARC)
    expectSameCurve(before, after)
  })

  it('keeps an item that follows its tangent where it was, without writing a rotation', async () => {
    const { loaded: before, after } = await addKeyframeOnTimeline(movingScene({ path: ARC, tangent: true }), 200)
    expect(after.decors[createdKeyframe(after)!.decorId]!.offset).not.toHaveProperty('rotate')
    expectSameCurve(before, after)
  })

  it.each([
    { path: ARC, pivots: false },
    // An arc that is not a half circle, on an item that turns around an off-centre pivot.
    { path: 'M 0 0 A 0.8715 0.8715 0 0 1 1 0', pivots: true },
  ])('gives the arc back when the keyframe is removed: a cut then a merge restores the curve ($path, off-centre pivot: $pivots)', async ({ path, pivots }) => {
    const { loaded: before, after } = await addKeyframeOnTimeline(movingScene({ path, pivots }), 200)
    const created = createdKeyframe(after)!
    expect(after.decors['last']!.path).not.toBe(path)
    // The created keyframe is selected: Delete removes it through the timeline.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await turns()
    const merged = actor.getSnapshot().context.scene!
    expect(merged.items[0]!.keyframes.map(({ id }) => id)).not.toContain(created.id)
    const target = merged.items[0]!.keyframes.find(({ id }) => id === 'kf-last')!
    // The arc comes back, its radius within the precision of the waypoint the cut placed on it.
    const radius = (arc: string | undefined) => Number(arc?.match(/A ([\d.]+)/)?.[1])
    expect(radius(merged.decors[target.decorId]!.path) / radius(before.decors['last']!.path)).toBeCloseTo(1, 2)
    expect(merged.decors[target.decorId]!.path!.replace(/A [\d.]+ [\d.]+/, '')).toBe(before.decors['last']!.path!.replace(/A [\d.]+ [\d.]+/, ''))
    // The target kept its own transition through the cut, and keeps it through the merge.
    expect(target.transitionIn).toEqual(before.items[0]!.keyframes.find(({ id }) => id === 'kf-last')!.transitionIn)
  })

  it.each([false, true])('keeps the angle of a tangent item where it cuts a segment still turning out of a corner, and a merge gives the turn back (resized: %s)', async (resize) => {
    const { loaded: before, after } = await addKeyframeOnTimeline(cornerScene(resize), 300)
    const created = after.items[0]!.keyframes.find(({ id }) => !before.items[0]!.keyframes.some((kept) => kept.id === id))!
    expect(created.timeMs).toBeGreaterThan(2000)
    expect(created.timeMs).toBeLessThan(5000)
    // The corner's join was turning the item from 0° (heading right) toward 90° (heading down).
    const join = after.decors[created.decorId]!.offset!.tangentJoin!
    expect(Math.abs(join)).toBeGreaterThan(1)
    const at = created.timeMs
    const [was] = await rotationsOf(before, [at])
    const [justBefore, is, justAfter] = await rotationsOf(after, [at - 1, at, at + 1])
    expect(is).toBeCloseTo(was!, 1)
    expect(justBefore).toBeCloseTo(is!, 0)
    expect(justAfter).toBeCloseTo(is!, 0)

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
    await turns()
    const merged = actor.getSnapshot().context.scene!
    expect(merged.items[0]!.keyframes.map(({ id }) => id)).not.toContain(created.id)
    expect(rotateOffsetsOf(merged)).toEqual(rotateOffsetsOf(before))
  })

  it('is one Undo step, which gives back the scene as it was', async () => {
    const { loaded: before, after } = await addKeyframeOnTimeline(movingScene({ path: ARC }), 200)
    expect(createdKeyframe(after)).toBeDefined()
    actions.undo()
    await turns(8)
    expect(actor.getSnapshot().context.scene).toEqual(before)
    actions.redo()
    await turns(8)
    expect(actor.getSnapshot().context.scene).toEqual(after)
  })
})

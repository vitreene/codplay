/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler, type CodPlayInstance, type SceneDoc } from '../../src'
import { prepareSvgPath } from '../../src/ace'
import { interpolateMotionPose } from '../../src/runtime/motion/motion-pose'
import type { HtmlPose } from '../../src/runtime/motion/html-types'
import { compileMovePath } from '../../src/scene/compiled'

const ARC = 'M 0 0 A 0.5 0.5 0 0 1 1 0'
const START = 100
const DURATION = 2_000

type Box = Readonly<{ x: number; y: number; w: number; h: number; angle: number; pivot: readonly [number, number] }>

/** Creates a scheduler whose frame advancement stays under test control. */
function createManualScheduler(): CodPlayFrameScheduler {
  return { request: () => 1, cancel: () => undefined }
}

/** One item with an initial style, moved at 100 ms by `move`. */
function createScene(initialStyle: Record<string, unknown>, move: Record<string, unknown>): SceneDoc {
  return {
    id: 'geometric-move',
    name: 'geometric-move',
    stories: {
      main: {
        id: 'main',
        name: 'main',
        persos: [
          { id: 'root', name: 'root', type: 'list', initial: { move: '@root', tag: 'div' }, actions: {} },
          { id: 'item', name: 'item', type: 'tag', initial: { move: 'root', tag: 'div', style: initialStyle }, actions: { travel: { move } } },
        ],
        eventimes: [{ name: 'travel', startAt: START }],
      },
    },
  } as unknown as SceneDoc
}

/** Corner, size and rotation of the item in the presented logical frame. */
function itemStyle(instance: CodPlayInstance) {
  const style = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style as Record<string, unknown>
  const length = (value: unknown) => (value as { value: number }).value
  return { x: length(style.x), y: length(style.y), w: length(style.width), h: length(style.height), rotate: style.rotate }
}

/** Visual center of a box: CSS maps a local point p to (x, y) + o + R(p − o), o being the pivot. */
function centerOf(box: Box): readonly [number, number] {
  const radians = box.angle * Math.PI / 180
  const o = [box.pivot[0] * box.w, box.pivot[1] * box.h]
  const dx = box.w / 2 - o[0]!
  const dy = box.h / 2 - o[1]!
  return [box.x + o[0]! + Math.cos(radians) * dx - Math.sin(radians) * dy, box.y + o[1]! + Math.sin(radians) * dx + Math.cos(radians) * dy]
}

/** The pose `move` would capture for this box: its local origin and linear matrix. */
function poseOf(box: Box): HtmlPose {
  const radians = box.angle * Math.PI / 180
  const [cos, sin] = [Math.cos(radians), Math.sin(radians)]
  const o = [box.pivot[0] * box.w, box.pivot[1] * box.h]
  const origin = { x: box.x + o[0]! - (cos * o[0]! - sin * o[1]!), y: box.y + o[1]! - (sin * o[0]! + cos * o[1]!) }
  const matrix = { a: cos, b: sin, c: -sin, d: cos, e: 0, f: 0 }
  return {
    rect: { left: origin.x, top: origin.y, width: box.w, height: box.h },
    origin,
    matrix,
    parentMatrix: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 },
    rotationMatrix: matrix,
    scaleX: 1,
    scaleY: 1,
    localWidth: box.w,
    localHeight: box.h,
    frameWidth: box.w,
    frameHeight: box.h,
  }
}

/** Visual center, size and heading of a pose produced by `move`. */
function readPose(pose: HtmlPose) {
  const { a, b, c, d } = pose.matrix
  return {
    center: [pose.origin.x + a * pose.localWidth / 2 + c * pose.localHeight / 2, pose.origin.y + b * pose.localWidth / 2 + d * pose.localHeight / 2],
    w: pose.localWidth,
    h: pose.localHeight,
    angle: Math.atan2(b, a) * 180 / Math.PI,
  }
}

describe('geometric move: the move trajectory toward a declared geometry, without capture', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  /** Builds one scene and creates its instance on a fresh root. */
  function create(initialStyle: Record<string, unknown>, move: Record<string, unknown>): CodPlayInstance {
    const root = document.createElement('main')
    document.body.append(root)
    codplay = new CodPlay({ frameScheduler: createManualScheduler(), pauseOnDocumentHidden: false })
    const build = codplay.build({ scene: createScene(initialStyle, move) })
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    return codplay.instances.create({ instanceId: 'geometric-move', compiledScene: build.compiledScene, functions: build.functions, root })
  }

  it.each([
    { label: 'centered pivot', pivot: [0.5, 0.5] as const, angle: 0, orient: false },
    { label: 'off-center pivot, rotated item, oriented on the path', pivot: [0.24, 0.3] as const, angle: 20, orient: true },
  ])('matches the move pose computation at every instant ($label)', async ({ pivot, angle, orient }) => {
    const from: Box = { x: 10, y: 10, w: 20, h: 10, angle, pivot }
    const to: Box = { x: 50, y: 30, w: 40, h: 20, angle, pivot }
    const rotateOffset = { from: 0, to: 30 }
    const instance = create(
      { x: from.x, y: from.y, width: from.w, height: from.h, rotate: angle, 'transform-origin': `${pivot[0] * 100}% ${pivot[1] * 100}%` },
      {
        to: { x: to.x, y: to.y, w: to.w, h: to.h },
        transition: { duration: DURATION, ease: 'linear', path: ARC, ...(orient ? { orientToPath: true, rotateOffset } : {}) },
      },
    )
    const path = prepareSvgPath(ARC, { precision: 2 })

    for (const progress of [0.25, 0.5, 0.75]) {
      await instance.telco.seek(START + DURATION * progress)
      const actual = itemStyle(instance)
      const actualAngle = typeof actual.rotate === 'number' ? actual.rotate : angle
      const expected = readPose(interpolateMotionPose(poseOf(from), poseOf(to), progress, path, orient ? { rotateOffset } : undefined))
      const actualCenter = centerOf({ x: actual.x, y: actual.y, w: actual.w, h: actual.h, angle: actualAngle, pivot })
      expect(actualCenter[0]).toBeCloseTo(expected.center[0]!, 6)
      expect(actualCenter[1]).toBeCloseTo(expected.center[1]!, 6)
      expect(actual.w).toBeCloseTo(expected.w, 9)
      expect(actual.h).toBeCloseTo(expected.h, 9)
      expect(actualAngle).toBeCloseTo(expected.angle, 6)
    }
    await instance.telco.seek(START + DURATION)
    if (!orient) expect(itemStyle(instance)).toMatchObject({ x: to.x, y: to.y, w: to.w, h: to.h })
  })

  it('starts from the declared from, or else from the resolved geometry', async () => {
    const declared = create({ x: 0, y: 0, width: 10, height: 10 }, { from: { x: 5, y: 5, w: 20, h: 20 }, to: { x: 45 }, transition: { duration: DURATION, ease: 'linear' } })
    await declared.telco.seek(START)
    expect(itemStyle(declared)).toMatchObject({ x: 5, y: 5, w: 20, h: 20 })
    await declared.telco.seek(START + DURATION)
    expect(itemStyle(declared)).toMatchObject({ x: 45, y: 5, w: 20, h: 20 })
  })

  it('is neither a placement nor a motion occurrence: same frame in Seek and Play, no capture, instant 0 kept', async () => {
    const instance = create(
      { x: 10, y: 10, width: 20, height: 10 },
      { to: { x: 50, y: 30, w: 40, h: 20 }, transition: { duration: DURATION, ease: 'linear', path: ARC, orientToPath: true } },
    )
    const initial = itemStyle(instance)

    codplay!.engine.advance(0)
    await instance.telco.play()
    codplay!.engine.advance(START + 700)
    const played = itemStyle(instance)
    await instance.telco.pause()
    await instance.telco.seek(START + 700)
    expect(itemStyle(instance)).toEqual(played)
    expect(instance.presentation.get()).toBeNull()

    await instance.telco.seek(0)
    expect(itemStyle(instance)).toEqual(initial)
  })

  it('refuses a geometry combined with a target, or an invalid geometry, at compilation', () => {
    expect(() => compileMovePath({ move: { target: 'root', to: { x: 1 } } }, 'action'))
      .toThrow('action.move cannot declare both target and to.')
    expect(() => compileMovePath({ move: { to: { width: 1 } } }, 'action'))
      .toThrow('action.move.to.width is not a field of a geometry { x?, y?, w?, h? }.')
    expect(() => compileMovePath({ move: { to: { x: '1' } } }, 'action'))
      .toThrow('action.move.to.x must be a finite number.')
  })
})

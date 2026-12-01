/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler, type CodPlayInstance, type SceneDoc } from '../../src'
import { prepareSvgPath, resolvePath, resolvePathFrame } from '../../src/ace'

const ARC = 'M 0 0 A 0.5 0.5 0 0 1 1 0'
const START = 100
const DURATION = 2_000

/** Creates a scheduler whose frame advancement stays under test control. */
function createManualScheduler(): CodPlayFrameScheduler {
  return { request: () => 1, cancel: () => undefined }
}

/** One item at (10, 10) whose action, at 100 ms, animates `style` along paths. */
function createScene(style: Record<string, unknown>): SceneDoc {
  return {
    id: 'style-path-tween',
    name: 'style-path-tween',
    stories: {
      main: {
        id: 'main',
        name: 'main',
        persos: [
          { id: 'root', name: 'root', type: 'list', initial: { move: '@root', tag: 'div' }, actions: {} },
          {
            id: 'item',
            name: 'item',
            type: 'tag',
            initial: { move: 'root', tag: 'div', style: { x: 10, y: 10, width: 20, height: 20 } },
            actions: { travel: { style } },
          },
        ],
        eventimes: [{ name: 'travel', startAt: START }],
      },
    },
  } as unknown as SceneDoc
}

/** Logical x, y and rotate of the item in the presented frame. */
function itemPose(instance: CodPlayInstance) {
  const style = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style as
    Record<string, unknown> | undefined
  const axis = (value: unknown) => typeof value === 'number' ? value : (value as { value: number } | undefined)?.value
  return { x: axis(style?.x), y: axis(style?.y), rotate: style?.rotate }
}

describe('x/y animation along a path, outside move', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  /** Builds one scene and creates its instance on a fresh root. */
  function create(style: Record<string, unknown>): CodPlayInstance {
    const root = document.createElement('main')
    document.body.append(root)
    codplay = new CodPlay({ frameScheduler: createManualScheduler(), pauseOnDocumentHidden: false })
    const build = codplay.build({ scene: createScene(style) })
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    return codplay.instances.create({ instanceId: 'style-path', compiledScene: build.compiledScene, functions: build.functions, root })
  }

  it('moves x and y together along the path, from the start point to the end point', async () => {
    const instance = create({
      x: { from: 10, to: 50, duration: DURATION, ease: 'linear', path: ARC },
      y: { from: 10, to: 20, duration: DURATION, ease: 'linear', path: ARC },
    })
    const path = prepareSvgPath(ARC, { precision: 2 })

    await instance.telco.seek(START)
    expect(itemPose(instance)).toMatchObject({ x: 10, y: 10 })
    await instance.telco.seek(START + DURATION / 2)
    const [midX, midY] = resolvePath(path, [10, 10], [50, 20], 0.5)
    expect(itemPose(instance).x).toBeCloseTo(midX, 9)
    expect(itemPose(instance).y).toBeCloseTo(midY, 9)
    // The arc leaves the straight segment from (10, 10) to (50, 20).
    expect(Math.hypot(midX - 30, midY - 15)).toBeGreaterThan(1)
    await instance.telco.seek(START + DURATION)
    expect(itemPose(instance)).toMatchObject({ x: 50, y: 20 })
  })

  it('orients the item on the path tangent plus the interpolated rotation offset', async () => {
    const instance = create({
      x: { from: 10, to: 50, duration: DURATION, ease: 'linear', path: ARC, orientToPath: true, rotateOffset: { from: 0, to: 90 } },
      y: { from: 10, to: 20, duration: DURATION, ease: 'linear', path: ARC },
    })
    const path = prepareSvgPath(ARC, { precision: 2 })

    await instance.telco.seek(START + DURATION / 2)
    const { tangent } = resolvePathFrame(path, [10, 10], [50, 20], 0.5)
    expect(itemPose(instance).rotate).toBeCloseTo(Math.atan2(tangent![1], tangent![0]) * 180 / Math.PI + 45, 9)
  })

  it('lets one axis follow its path while the other axis holds its value', async () => {
    const instance = create({ x: { from: 10, to: 50, duration: DURATION, ease: 'linear', path: ARC } })
    const path = prepareSvgPath(ARC, { precision: 2 })

    await instance.telco.seek(START + DURATION / 2)
    expect(itemPose(instance).x).toBeCloseTo(resolvePath(path, [10, 10], [50, 10], 0.5)[0], 9)
    expect(itemPose(instance).y).toBe(10)
  })

  it('gives the same pose in Seek and Play, without motion capture, and keeps the instant 0', async () => {
    const instance = create({
      x: { from: 10, to: 50, duration: DURATION, ease: 'linear', path: ARC, orientToPath: true },
      y: { from: 10, to: 20, duration: DURATION, ease: 'linear', path: ARC },
    })
    const initial = itemPose(instance)
    expect(initial).toMatchObject({ x: 10, y: 10 })

    codplay!.engine.advance(0)
    await instance.telco.play()
    codplay!.engine.advance(START + 700)
    const played = itemPose(instance)
    await instance.telco.pause()
    await instance.telco.seek(START + 700)
    expect(itemPose(instance)).toEqual(played)
    expect(instance.presentation.get()).toBeNull()

    await instance.telco.seek(0)
    expect(itemPose(instance)).toEqual(initial)
  })
})

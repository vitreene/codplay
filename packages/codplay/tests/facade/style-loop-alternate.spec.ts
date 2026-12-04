/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler, type CodPlayInstance, type SceneDoc } from '../../src'

const START = 100
const PASS = 100

/** Creates a scheduler whose frame advancement stays under test control. */
function createManualScheduler(): CodPlayFrameScheduler {
  return { request: () => 1, cancel: () => undefined }
}

/**
 * One item whose action, at 100 ms, pulses its scale (four passes of 100 ms, back and forth) and
 * fades its opacity in twice (two passes of 100 ms, restarting).
 */
function createScene(): SceneDoc {
  return {
    id: 'style-loop-alternate',
    name: 'style-loop-alternate',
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
            actions: {
              pulse: {
                style: {
                  scaleX: { from: 1, to: 2, duration: PASS, ease: 'linear', loop: 3, alternate: true },
                  opacity: { from: 0, to: 1, duration: PASS, ease: 'linear', loop: 1 },
                },
              },
            },
          },
        ],
        eventimes: [{ name: 'pulse', startAt: START }],
      },
    },
  } as unknown as SceneDoc
}

/** Logical scale and opacity of the item in the presented frame. */
function itemValues(instance: CodPlayInstance) {
  const style = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style as
    Record<string, unknown> | undefined
  return { scaleX: Number(style?.scaleX), opacity: Number(style?.opacity) }
}

describe('loop and alternate of a style tween through the HTML runner, at Seek and during Play', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  /** Builds the scene and creates its instance on a fresh root. */
  function create(): { instance: CodPlayInstance; root: HTMLElement } {
    const root = document.createElement('main')
    document.body.append(root)
    codplay = new CodPlay({ frameScheduler: createManualScheduler(), pauseOnDocumentHidden: false })
    const build = codplay.build({ scene: createScene() })
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    return { instance: codplay.instances.create({ instanceId: 'loop', compiledScene: build.compiledScene, functions: build.functions, root }), root }
  }

  // Scale: 1 → 2, 2 → 1, 1 → 2, 2 → 1 (alternate, loop 3); opacity: 0 → 1 twice (loop 1).
  const expected = [
    { t: 150, scaleX: 1.5, opacity: 0.5 },
    { t: 250, scaleX: 1.5, opacity: 0.5 },
    { t: 275, scaleX: 1.25, opacity: 0.75 },
    { t: 350, scaleX: 1.5, opacity: 1 },
    { t: 425, scaleX: 1.75, opacity: 1 },
    { t: 600, scaleX: 1, opacity: 1 },
  ]

  it('resolves each pass at Seek, forwards then backwards, and writes the rendered scale', async () => {
    const { instance, root } = create()
    for (const { t, scaleX, opacity } of [...expected, ...[...expected].reverse()]) {
      await instance.telco.seek(t)
      expect(itemValues(instance).scaleX, `scale at ${t}`).toBeCloseTo(scaleX, 9)
      expect(itemValues(instance).opacity, `opacity at ${t}`).toBeCloseTo(opacity, 9)
    }
    await instance.telco.seek(275)
    const node = root.querySelector<HTMLElement>('[data-perso-id="item"], [data-codplay-perso="item"]')
      ?? [...root.querySelectorAll<HTMLElement>('div')].find((candidate) => candidate.style.transform.includes('scale'))
    expect(node?.style.transform).toMatch(/scaleX\(1\.25\)/)
  })

  it('gives at Play the value Seek gives, pass boundaries included', async () => {
    const boundaries = [200, 300, 400, 500]
    const { instance } = create()
    const seeked = new Map<number, ReturnType<typeof itemValues>>()
    for (const t of [...boundaries, ...expected.map(({ t }) => t)]) {
      await instance.telco.seek(t)
      seeked.set(t, itemValues(instance))
    }
    await instance.telco.seek(0)
    codplay!.engine.advance(0)
    await instance.telco.play()
    codplay!.engine.advance(0)
    // The engine clock is advanced to absolute times.
    for (const t of [...new Set([...boundaries, ...expected.map(({ t }) => t)])].sort((left, right) => left - right)) {
      codplay!.engine.advance(t)
      expect(instance.telco.getProgress().timelineMs).toBe(t)
      expect(itemValues(instance), `Play at ${t}`).toEqual(seeked.get(t))
    }
    // Seek back after Play: no state carried over.
    await instance.telco.seek(250)
    expect(itemValues(instance)).toEqual(seeked.get(250))
  })
})

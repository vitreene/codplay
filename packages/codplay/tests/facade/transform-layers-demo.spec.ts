/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler } from '../../src'
import {
  createScene,
  TRANSFORM_LAYERS_FIRST_LEG_MS,
  TRANSFORM_LAYERS_INITIAL_EVENTS,
  TRANSFORM_LAYERS_JUMP_BUTTON_ID,
  TRANSFORM_LAYERS_JUMP_EVENT,
} from '../../../demos/src/v2/demos/transform-layers/main'

/** Creates a scheduler whose frame advancement stays under test control. */
function createManualScheduler(): CodPlayFrameScheduler {
  return {
    request: () => 1,
    cancel: () => undefined,
  }
}

/** Lets the queued DOM event source and listen straps finish their dispatch. */
async function flushDomEvent(): Promise<void> {
  await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0))
}

/** Reads the six coefficients of an inline `matrix(...)` transform. */
function readMatrix(element: HTMLElement | null | undefined): readonly number[] | undefined {
  return element?.style.transform.match(/^matrix\((.*)\)$/)?.[1]?.split(',').map(Number)
}

describe('transform layers V2 demo', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  it('writes the pulse at rest on A, B and C, and composes a clicked jump over it', async () => {
    const root = document.createElement('main')
    document.body.append(root)
    codplay = new CodPlay({
      frameScheduler: createManualScheduler(),
      pauseOnDocumentHidden: false,
    })
    const build = codplay.build({ scene: createScene() })
    expect(build.ok).toBe(true)
    if (!build.ok) return
    const instance = codplay.instances.create({
      instanceId: 'transform-layers-demo-test',
      compiledScene: build.compiledScene,
      functions: build.functions,
      root,
    })
    const trace: string[] = []
    const stopTrace = instance.diagnostic.onTrace((event) => trace.push(event.name))

    codplay.engine.advance(0)
    const initialEvent = TRANSFORM_LAYERS_INITIAL_EVENTS[0]
    expect(initialEvent).toBeDefined()
    if (initialEvent === undefined) return
    await instance.events.emit(initialEvent.eventime, initialEvent.target)
    await instance.telco.play()

    // Before the first leg, the three items rest; the first pulse peaks at 400 ms: scale 1.12.
    expect(TRANSFORM_LAYERS_FIRST_LEG_MS).toBeGreaterThan(700)
    codplay.engine.advance(400)
    const itemA = root.querySelector<HTMLElement>('[aria-label="item A"]')
    const itemB = root.querySelector<HTMLElement>('[aria-label="item B"]')
    const itemC = root.querySelector<HTMLElement>('[aria-label="item C"]')
    expect(itemA?.style.transform).toBe('matrix(1.12, 0, 0, 1.12, 0, 0)')
    expect(itemB?.style.transform).toBe('matrix(1.12, 0, 0, 1.12, 0, 0)')
    expect(itemC?.style.transform).toBe('matrix(1.12, 0, 0, 1.12, 0, 0)')

    // « saut » at 400 ms: at 700 ms the jump is at its top, over the pulse.
    root.querySelector<HTMLButtonElement>(`#${TRANSFORM_LAYERS_JUMP_BUTTON_ID}`)?.click()
    await flushDomEvent()
    codplay.engine.advance(700)
    expect(trace).toContain(TRANSFORM_LAYERS_JUMP_EVENT)
    const jumped = readMatrix(itemB)
    expect(jumped?.[0]).toBeGreaterThan(1)
    expect(jumped?.[5]).toBeLessThan(0)
    // The reference item C, which never moves, takes the same jump.
    expect(readMatrix(itemC)).toEqual(jumped)
    stopTrace()
  })
})

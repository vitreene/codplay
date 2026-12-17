/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBenchScenario, createSceneBench, pageKey, type SceneBench } from './support/scene-bench'

/** Path of the view of the first page, the one shown at start. */
const FIRST_VIEW_PATH = `layout-view/main/${pageKey(0)}`

/** Selector of the element one page renders. */
function pageSelector(index: number): string {
  return `#bench-${pageKey(index)}-root`
}

describe('Sighty composition publication', () => {
  let bench: SceneBench | undefined

  afterEach(() => {
    bench?.dispose()
    bench = undefined
    document.body.replaceChildren()
    document.head.replaceChildren()
    vi.restoreAllMocks()
  })

  /** Creates and initializes a runtime over a slot holding three pages. */
  async function startBench(): Promise<SceneBench> {
    const started = createSceneBench(createBenchScenario(3))
    bench = started
    await started.runtime.initialize()
    return started
  }

  it('keeps the previous composition while the next one mounts, then publishes it at once', async () => {
    const started = await startBench()
    const seenWhileMounting: (string | undefined)[] = []
    const mount = started.owner.instances.mount.bind(started.owner.instances)
    vi.spyOn(started.owner.instances, 'mount').mockImplementation((...args) => {
      seenWhileMounting.push(started.runtime.getMountedSceneKey('main'))
      return mount(...args)
    })
    const observed: (string | undefined)[] = []
    started.runtime.onSlotChange('main', (sceneKey) => { observed.push(sceneKey) })

    await started.runtime.mutate({ kind: 'remove-view', target: { path: FIRST_VIEW_PATH } })

    expect(seenWhileMounting.length).toBeGreaterThan(0)
    expect(seenWhileMounting.every((sceneKey) => sceneKey === pageKey(0))).toBe(true)
    expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(1))
    expect(observed).toEqual([pageKey(1)])
  })

  it('gives the previous composition back, mounted and unannounced, when the next one fails to mount', async () => {
    const started = await startBench()
    const mount = started.owner.instances.mount.bind(started.owner.instances)
    vi.spyOn(started.owner.instances, 'mount').mockImplementation((...args) => {
      if (args[0].childInstanceId.startsWith(`bench-${pageKey(1)}::`)) throw new Error('montage refusé')
      return mount(...args)
    })
    const observed: (string | undefined)[] = []
    started.runtime.onSlotChange('main', (sceneKey) => { observed.push(sceneKey) })

    await expect(
      started.runtime.mutate({ kind: 'remove-view', target: { path: FIRST_VIEW_PATH } }),
    ).rejects.toThrow('montage refusé')

    expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))
    expect(started.runtime.scenarioState.current.map((selection) => selection.sceneKey)).toContain(pageKey(0))
    expect(started.root.querySelector(pageSelector(0))).not.toBeNull()
    expect(started.root.querySelector(pageSelector(1))).toBeNull()
    expect(observed).toEqual([])
  })
})

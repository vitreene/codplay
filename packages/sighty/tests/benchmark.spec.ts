/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createBenchPageSource,
  createBenchScenario,
  createSceneBench,
  expectedCounters,
  pageKey,
  type SceneBench,
} from './support/scene-bench'

/** Number of pages of the reference scenario: an Elcé document of 1500 pages. */
const PAGE_COUNT = 1500

/** Makes `createViewIndex` observable: the bench counts its calls through `vi.spyOn`. */
vi.mock('../src/navigation/graph-index', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/navigation/graph-index')>()
  return { ...original }
})

/**
 * The counters of these tests are the acceptance criteria of the scene
 * operations: a request costs what it changes, not the size of the scenario.
 */
describe('Sighty reference scenario of 1500 scenes and 1500 views', () => {
  let bench: SceneBench | undefined

  afterEach(() => {
    bench?.dispose()
    bench = undefined
    document.body.replaceChildren()
    document.head.replaceChildren()
    vi.restoreAllMocks()
  })

  /** Creates and initializes the reference runtime, then discards the initialization counters. */
  async function startBench(): Promise<SceneBench> {
    const started = createSceneBench(createBenchScenario(PAGE_COUNT))
    bench = started
    await started.runtime.initialize()
    return started
  }

  it('compiles, preloads and styles every direct scene once at initialization', async () => {
    const started = createSceneBench(createBenchScenario(PAGE_COUNT))
    bench = started
    await started.runtime.initialize()

    expect(started.measure()).toEqual(expectedCounters({
      buildsCompiled: PAGE_COUNT + 1,
      occurrencesCreated: 2,
      addressesPreloaded: PAGE_COUNT,
      stylesInstalled: PAGE_COUNT,
      viewIndexRebuilds: 1,
    }))
  })

  it('costs one view-index rebuild for a view mutation that keeps the composition', async () => {
    const started = await startBench()
    started.measure()

    await started.runtime.mutate({
      kind: 'update-view',
      target: { path: 'layout-view/main/page-0007' },
      patch: { data: { touched: true } },
    })
    expect(started.measure()).toEqual(expectedCounters({ viewIndexRebuilds: 1 }))

    await started.runtime.mutate({
      kind: 'update-view',
      target: { path: 'layout-view/main/page-0007' },
      patch: { data: { touched: false } },
    }, 'rewind')
    expect(started.measure()).toEqual(expectedCounters({ viewIndexRebuilds: 1 }))
  })

  it('releases only the scene that a hidden or removed view stops using', async () => {
    const started = await startBench()
    started.measure()

    await started.runtime.mutate({ kind: 'hide-view', target: { path: 'layout-view/main/page-0000' } })
    expect(started.measure()).toEqual(expectedCounters({
      occurrencesCreated: 1,
      occurrencesDestroyed: 1,
      addressesReleased: 1,
      stylesCleared: 1,
      viewIndexRebuilds: 1,
    }))

    await started.runtime.mutate({ kind: 'remove-view', target: { path: 'layout-view/main/page-0008' } })
    expect(started.measure()).toEqual(expectedCounters({
      addressesReleased: 1,
      stylesCleared: 1,
      viewIndexRebuilds: 1,
    }))
  })

  it('recompiles every direct scene on a reload, by definition of that policy', async () => {
    const started = await startBench()
    started.measure()

    await started.runtime.mutate({
      kind: 'update-view',
      target: { path: 'layout-view/main/page-0007' },
      patch: { data: { touched: true } },
    }, 'reload')
    expect(started.measure()).toEqual(expectedCounters({
      buildsCompiled: PAGE_COUNT + 1,
      occurrencesCreated: 2,
      occurrencesDestroyed: 2,
      addressesPreloaded: PAGE_COUNT,
      addressesReleased: PAGE_COUNT,
      viewIndexRebuilds: 1,
    }))
  })

  it('costs one build to add a scene and its resources alone to remove it, whatever the scenario size', async () => {
    const started = await startBench()
    started.measure()
    const added = pageKey(PAGE_COUNT + 1)

    await started.runtime.mutate({ kind: 'add-scene', sceneKey: added, source: createBenchPageSource(PAGE_COUNT + 1) })
    expect(started.measure()).toEqual(expectedCounters({ buildsCompiled: 1 }))

    await started.runtime.mutate([
      { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'main', id: added, view: { view: { scene: added } } },
      { kind: 'remove-view', target: { path: `layout-view/main/${added}` } },
      { kind: 'remove-scene', sceneKey: added },
    ])
    expect(started.measure()).toEqual(expectedCounters({ viewIndexRebuilds: 1 }))
  })

  it('costs one build, one occurrence created and one destroyed to replace the active scene, whatever the scenario size', async () => {
    const started = await startBench()
    started.measure()

    await started.runtime.mutate({
      kind: 'replace-scene',
      sceneKey: pageKey(0),
      source: createBenchPageSource(0, 1, 'nouvelle version'),
    })

    expect(started.measure()).toEqual(expectedCounters({
      buildsCompiled: 1,
      occurrencesCreated: 1,
      occurrencesDestroyed: 1,
      addressesPreloaded: 1,
      addressesReleased: 1,
      stylesInstalled: 1,
    }))
  })

  it('costs one build and one address released to replace a scene that is not shown', async () => {
    const started = await startBench()
    started.measure()

    await started.runtime.mutate({
      kind: 'replace-scene',
      sceneKey: pageKey(PAGE_COUNT - 1),
      source: createBenchPageSource(PAGE_COUNT - 1, 1, 'nouvelle version'),
    })

    expect(started.measure()).toEqual(expectedCounters({
      buildsCompiled: 1,
      addressesReleased: 1,
      stylesCleared: 1,
    }))
  })
})

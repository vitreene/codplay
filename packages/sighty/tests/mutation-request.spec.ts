/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SightyScenarioDefinition } from '../src'
import {
  createBenchPageSource,
  createBenchScenario,
  createSceneBench,
  expectedCounters,
  type SceneBench,
} from './support/scene-bench'

/** Makes `createViewIndex` observable by the bench counters. */
vi.mock('../src/navigation/graph-index', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/navigation/graph-index')>()
  return { ...original }
})

/** Number of pages of the small scenario used by these tests. */
const PAGE_COUNT = 5

describe('Sighty mutation request', () => {
  let bench: SceneBench | undefined

  afterEach(() => {
    bench?.dispose()
    bench = undefined
    document.body.replaceChildren()
    document.head.replaceChildren()
    vi.restoreAllMocks()
  })

  /** Creates and initializes a runtime over the small reference scenario. */
  async function startBench(): Promise<SceneBench> {
    const started = createSceneBench(createBenchScenario(PAGE_COUNT))
    bench = started
    await started.runtime.initialize()
    started.measure()
    return started
  }

  it('applies an ordered list of operations as one version of the scenario', async () => {
    const started = await startBench()
    const version = started.scenario.version ?? 1

    await expect(started.runtime.mutate([
      { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'main', id: 'extra', view: { view: { scene: 'page-0002' } } },
      { kind: 'update-view', target: { path: 'layout-view/main/extra' }, patch: { data: { added: true } } },
    ])).resolves.toBe(true)

    expect(started.scenario.version).toBe(version + 1)
    expect(started.measure()).toEqual(expectedCounters({ viewIndexRebuilds: 1 }))
  })

  it('publishes nothing when one operation of the list fails', async () => {
    const started = await startBench()
    const version = started.scenario.version
    const viewsBefore = started.scenario.views

    await expect(started.runtime.mutate([
      { kind: 'update-view', target: { path: 'layout-view/main/page-0001' }, patch: { data: { touched: true } } },
      { kind: 'remove-view', target: { path: 'layout-view/main/missing' } },
    ])).rejects.toThrow('introuvable')

    expect(started.scenario.version).toBe(version)
    expect(started.scenario.views).toBe(viewsBefore)
    expect(started.measure()).toEqual(expectedCounters())
  })

  it('refuses a named action absent from scenario.actions before touching the runtime', async () => {
    const started = await startBench()

    await expect(started.runtime.mutate({
      kind: 'update-view',
      target: { path: 'layout-view/main/page-0001' },
      patch: { actions: { 'bench:go': { action: 'action:bench:missing' } } },
    })).rejects.toThrow("L'action Sighty « action:bench:missing » n'est pas définie dans scenario.actions.")

    expect(started.measure()).toEqual(expectedCounters())
    expect(started.scenario.validate()).toEqual([])
  })

  it('refuses a named guard absent from scenario.guards before touching the runtime', async () => {
    const started = await startBench()

    await expect(started.runtime.mutate({
      kind: 'update-view',
      target: { path: 'layout-view/main/page-0001' },
      patch: { accessBy: 'guard:bench:missing' },
    })).rejects.toThrow("Le guard Sighty « guard:bench:missing » n'est pas défini dans scenario.guards.")

    expect(started.measure()).toEqual(expectedCounters())
  })

  it('refuses an empty request', async () => {
    const started = await startBench()

    await expect(started.runtime.mutate([])).rejects.toThrow('ne contient aucune opération')
  })

  it('undoes exactly what a failed attempt introduced', async () => {
    const definition: SightyScenarioDefinition<string, 'main'> = {
      ...createBenchScenario(2),
      sceneSources: { 'page-late': () => createBenchPageSource(9) },
    }
    bench = createSceneBench(definition)
    await bench.runtime.initialize()
    bench.measure()
    const first = bench.runtime.getInstance('page-0000')
    const version = bench.scenario.version

    await expect(bench.runtime.mutate({
      kind: 'update-view',
      target: { path: 'layout-view' },
      patch: {
        view: {
          scene: 'layout',
          slots: {
            main: [{ id: 'page-0000', view: { scene: 'page-0000' } }],
            broken: [{ id: 'late', view: { scene: 'page-late' } }],
          },
        },
      },
    } as never)).rejects.toThrow('broken')

    const counters = bench.measure()
    expect(counters.addressesPreloaded).toBe(1)
    expect(counters.addressesReleased).toBe(1)
    expect(counters.stylesInstalled).toBe(1)
    expect(counters.stylesCleared).toBe(1)
    expect(bench.scenario.version).toBe(version)
    expect(bench.runtime.getInstance('page-0000')).toBe(first)
    expect(bench.runtime.getInstance('page-late')).toBeUndefined()
    expect(document.head.querySelector('style[data-codplay-preload-css-slot="sighty-scene:page-late"]')).toBeNull()
  })

  it('stops an operation that was still running when the runtime was destroyed', async () => {
    let resolveSource: (() => void) | undefined
    const definition: SightyScenarioDefinition<string, 'main'> = {
      ...createBenchScenario(2),
      sceneSources: {
        'page-late': () => new Promise((resolve) => {
          resolveSource = () => resolve(createBenchPageSource(9))
        }),
      },
      views: [{
        id: 'layout-view',
        view: {
          scene: 'layout',
          slots: {
            main: [
              { id: 'page-0000', view: { scene: 'page-0000' } },
              { id: 'late', view: { scene: 'page-late' } },
            ],
          },
        },
      }],
    }
    bench = createSceneBench(definition)
    await bench.runtime.initialize()
    bench.measure()

    const pending = bench.runtime.mutate({ kind: 'hide-view', target: { path: 'layout-view/main/page-0000' } })
    await vi.waitFor(() => expect(resolveSource).toBeDefined())
    bench.runtime.destroy()
    resolveSource?.()

    await expect(pending).rejects.toThrow('déjà détruit')
    expect(bench.measure().occurrencesCreated).toBe(0)
  })
})

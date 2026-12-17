/** @vitest-environment jsdom */

import { CodPlay } from 'codplay'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SightyScenarioDefinition, SightySceneSource } from '../src'
import type { SightyPackagedScene, SightyRuntimeBuild } from '../src/runtime/types'
import {
  createBenchPage,
  createBenchPageSource,
  createBenchScenario,
  createSceneBench,
  expectedCounters,
  pageKey,
  pageResource,
  type SceneBench,
} from './support/scene-bench'

/** Makes `createViewIndex` observable by the bench counters. */
vi.mock('../src/navigation/graph-index', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/navigation/graph-index')>()
  return { ...original }
})

/** Number of pages of the small scenario used by these tests. */
const PAGE_COUNT = 5

/** Scene key of the scenes these tests add, numbered beyond the scenario's pages. */
const ADDED_KEY = pageKey(900)

describe('Sighty scene operations: add and remove', () => {
  let bench: SceneBench | undefined

  afterEach(() => {
    bench?.dispose()
    bench = undefined
    document.body.replaceChildren()
    document.head.replaceChildren()
    vi.restoreAllMocks()
  })

  /** Creates and initializes a runtime, then discards the initialization counters. */
  async function startBench(
    definition: SightyScenarioDefinition<string, 'main'> = createBenchScenario(PAGE_COUNT),
    packagedScenes?: ReadonlyMap<string, SightyPackagedScene>,
  ): Promise<SceneBench> {
    const started = createSceneBench(definition, packagedScenes === undefined ? {} : { packagedScenes })
    bench = started
    await started.runtime.initialize()
    started.measure()
    return started
  }

  /** Adds the scene and its view, and hides the first page so that the added view becomes the active one. */
  const enterAddedScene = [
    { kind: 'add-scene', sceneKey: ADDED_KEY, source: createBenchPageSource(900) },
    { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'main', id: ADDED_KEY, view: { view: { scene: ADDED_KEY } } },
    { kind: 'hide-view', target: { path: `layout-view/main/${pageKey(0)}` } },
  ] as const

  describe('add-scene', () => {
    it('compiles one build and creates no occurrence', async () => {
      const started = await startBench()
      const version = started.scenario.version ?? 1

      await expect(started.runtime.mutate({
        kind: 'add-scene',
        sceneKey: ADDED_KEY,
        source: createBenchPageSource(900),
      })).resolves.toBe(true)

      expect(started.measure()).toEqual(expectedCounters({ buildsCompiled: 1 }))
      expect(started.scenario.sceneKeys).toContain(ADDED_KEY)
      expect(started.scenario.version).toBe(version + 1)
      expect(started.runtime.getInstance(ADDED_KEY)).toBeUndefined()
    })

    it('prepares the scene, and only then, when a view first selects it', async () => {
      const started = await startBench(createBenchScenario(1))

      await started.runtime.mutate(enterAddedScene)

      expect(started.measure()).toEqual(expectedCounters({
        buildsCompiled: 1,
        occurrencesCreated: 1,
        occurrencesDestroyed: 1,
        addressesPreloaded: 1,
        addressesReleased: 1,
        stylesInstalled: 1,
        stylesCleared: 1,
        viewIndexRebuilds: 1,
      }))
      expect(started.runtime.getMountedSceneKey('main')).toBe(ADDED_KEY)
      expect(started.runtime.getInstance(ADDED_KEY)?.instanceId).toContain(ADDED_KEY)
    })

    it('does not compile a deferred source before a view selects it', async () => {
      const started = await startBench(createBenchScenario(1))
      const source = vi.fn(() => createBenchPageSource(900))

      await started.runtime.mutate({ kind: 'add-scene', sceneKey: ADDED_KEY, source })
      expect(source).not.toHaveBeenCalled()
      expect(started.measure()).toEqual(expectedCounters())

      await started.runtime.mutate([
        { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'main', id: ADDED_KEY, view: { view: { scene: ADDED_KEY } } },
        { kind: 'hide-view', target: { path: `layout-view/main/${pageKey(0)}` } },
      ])
      expect(source).toHaveBeenCalledTimes(1)
      expect(started.runtime.getMountedSceneKey('main')).toBe(ADDED_KEY)
    })

    it('refuses a scene whose document is invalid, without disturbing the composition', async () => {
      const started = await startBench()
      const mounted = started.runtime.getInstance(pageKey(0))
      const version = started.scenario.version

      await expect(started.runtime.mutate({
        kind: 'add-scene',
        sceneKey: ADDED_KEY,
        source: {
          ...createBenchPage(900),
          stories: { main: { id: 'main', persos: [{ id: 'unknown', type: 'no-such-component' }] } },
        } as unknown as SightySceneSource,
      })).rejects.toThrow()

      expect(started.scenario.version).toBe(version)
      expect(started.scenario.sceneKeys).not.toContain(ADDED_KEY)
      expect(started.runtime.getInstance(pageKey(0))).toBe(mounted)
      expect(started.measure()).toEqual(expectedCounters({ buildsCompiled: 1 }))
    })

    it('refuses a key that already designates a scene', async () => {
      const started = await startBench()
      const version = started.scenario.version

      await expect(started.runtime.mutate({
        kind: 'add-scene',
        sceneKey: pageKey(1),
        source: createBenchPageSource(1, 1),
      })).rejects.toThrow(/existe déjà/)

      expect(started.scenario.version).toBe(version)
      expect(started.measure()).toEqual(expectedCounters())
    })
  })

  describe('remove-scene', () => {
    it('releases the resources of that scene alone, with no occurrence and no index rebuild', async () => {
      const definition = createBenchScenario(PAGE_COUNT)
      const spare = pageKey(901)
      const started = await startBench({
        ...definition,
        scenes: { ...definition.scenes, [spare]: createBenchPageSource(901) },
      })

      await expect(started.runtime.mutate({ kind: 'remove-scene', sceneKey: spare })).resolves.toBe(true)

      expect(started.measure()).toEqual(expectedCounters({ addressesReleased: 1, stylesCleared: 1 }))
      expect(started.scenario.sceneKeys).not.toContain(spare)
    })

    it('frees what removing the view and the scene leaves, once', async () => {
      const started = await startBench()

      await started.runtime.mutate([
        { kind: 'remove-view', target: { path: `layout-view/main/${pageKey(4)}` } },
        { kind: 'remove-scene', sceneKey: pageKey(4) },
      ])

      expect(started.measure()).toEqual(expectedCounters({
        addressesReleased: 1,
        stylesCleared: 1,
        viewIndexRebuilds: 1,
      }))
      expect(started.scenario.sceneKeys).not.toContain(pageKey(4))
    })

    it('frees nothing for a scene that was added and never selected', async () => {
      const started = await startBench()
      await started.runtime.mutate({ kind: 'add-scene', sceneKey: ADDED_KEY, source: createBenchPageSource(900) })
      started.measure()

      await started.runtime.mutate({ kind: 'remove-scene', sceneKey: ADDED_KEY })

      expect(started.measure()).toEqual(expectedCounters())
      expect(started.scenario.sceneKeys).not.toContain(ADDED_KEY)
    })

    it('releases an address only when its last scene leaves', async () => {
      const definition = createBenchScenario(PAGE_COUNT)
      const sharing = createBenchPage(901)
      const started = await startBench({
        ...definition,
        scenes: {
          ...definition.scenes,
          [pageKey(901)]: { sceneDoc: sharing, styleSheet: '' },
          [pageKey(902)]: { sceneDoc: { ...sharing, id: 'bench-twin' }, styleSheet: '' },
        },
      })

      await started.runtime.mutate({ kind: 'remove-scene', sceneKey: pageKey(901) })
      expect(started.measure()).toEqual(expectedCounters())

      await started.runtime.mutate({ kind: 'remove-scene', sceneKey: pageKey(902) })
      expect(started.measure()).toEqual(expectedCounters({ addressesReleased: 1 }))
    })

    it('refuses a scene that a view still designates', async () => {
      const started = await startBench()
      const version = started.scenario.version

      await expect(started.runtime.mutate({ kind: 'remove-scene', sceneKey: pageKey(2) })).rejects.toThrow()

      expect(started.scenario.version).toBe(version)
      expect(started.scenario.sceneKeys).toContain(pageKey(2))
      expect(started.measure()).toEqual(expectedCounters())
    })

    it('refuses a scene that does not exist', async () => {
      const started = await startBench()

      await expect(started.runtime.mutate({ kind: 'remove-scene', sceneKey: 'missing' })).rejects.toThrow(/n’existe pas/)
    })

    it('keeps a scene no view designates when another request is applied', async () => {
      const definition = createBenchScenario(PAGE_COUNT)
      const spare = pageKey(901)
      const started = await startBench({
        ...definition,
        scenes: { ...definition.scenes, [spare]: createBenchPageSource(901) },
      })

      await started.runtime.mutate({
        kind: 'update-view',
        target: { path: `layout-view/main/${pageKey(1)}` },
        patch: { data: { touched: true } },
      })

      expect(started.measure()).toEqual(expectedCounters({ viewIndexRebuilds: 1 }))
      expect(started.scenario.sceneKeys).toContain(spare)
    })
  })

  describe('package scenes', () => {
    /** Creates a scene standing for one loaded from a package, with its own style slot and addresses. */
    function createPackagedScene(): SightyPackagedScene {
      const build = new CodPlay().build({ scene: createBenchPage(902) }) as SightyRuntimeBuild
      return {
        build,
        onReset: undefined,
        styleSlot: 'sighty-package:1:page-0902',
        resourceAddresses: [pageResource(902), 'https://bench.example/package-only.png'],
      }
    }

    it('releases the style slot and the resources the package provided when its scene is removed', async () => {
      const packaged = createPackagedScene()
      const started = await startBench(createBenchScenario(PAGE_COUNT), new Map([[pageKey(902), packaged]]))
      const clearCss = vi.spyOn(started.owner.preload.css, 'clear')
      const release = vi.spyOn(started.owner.preload, 'release')

      await started.runtime.mutate({ kind: 'remove-scene', sceneKey: pageKey(902) })

      expect(clearCss).toHaveBeenCalledWith('sighty-package:1:page-0902')
      expect(release.mock.calls.flatMap(([urls]) => urls)).toEqual(expect.arrayContaining([
        pageResource(902),
        'https://bench.example/package-only.png',
      ]))
      expect(started.scenario.sceneKeys).not.toContain(pageKey(902))
    })
  })

  describe('atomicity of a request list', () => {
    it('publishes neither the scene nor the view when the view operation fails', async () => {
      const started = await startBench()
      const version = started.scenario.version

      await expect(started.runtime.mutate([
        { kind: 'add-scene', sceneKey: ADDED_KEY, source: createBenchPageSource(900) },
        { kind: 'add-view', parent: { path: 'layout-view/missing' }, id: ADDED_KEY, view: { view: { scene: ADDED_KEY } } },
      ])).rejects.toThrow()

      expect(started.scenario.version).toBe(version)
      expect(started.scenario.sceneKeys).not.toContain(ADDED_KEY)
      expect(started.measure()).toEqual(expectedCounters())
      await expect(started.runtime.mutate({
        kind: 'add-scene',
        sceneKey: ADDED_KEY,
        source: createBenchPageSource(900),
      })).resolves.toBe(true)
    })

    it('leaves no scene, instance or resource behind when the added scene fails on entry', async () => {
      const started = await startBench(createBenchScenario(1))
      const mounted = started.runtime.getInstance(pageKey(0))
      const version = started.scenario.version
      const failing: SightySceneSource = () => { throw new Error('source indisponible') }

      await expect(started.runtime.mutate([
        { kind: 'add-scene', sceneKey: ADDED_KEY, source: failing },
        { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'main', id: ADDED_KEY, view: { view: { scene: ADDED_KEY } } },
        { kind: 'hide-view', target: { path: `layout-view/main/${pageKey(0)}` } },
      ])).rejects.toThrow(/source indisponible/)

      expect(started.scenario.version).toBe(version)
      expect(started.scenario.sceneKeys).not.toContain(ADDED_KEY)
      expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))
      expect(started.runtime.getInstance(pageKey(0))?.instanceId).toBe(mounted?.instanceId)
      expect(started.runtime.getInstance(ADDED_KEY)).toBeUndefined()
      expect(started.root.querySelector(`#bench-${ADDED_KEY}-root`)).toBeNull()
      expect(started.root.querySelector(`#bench-${pageKey(0)}-root`)).not.toBeNull()
    })
  })
})

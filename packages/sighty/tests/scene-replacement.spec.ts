/** @vitest-environment jsdom */

import { CodPlay } from 'codplay'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SightySceneSource, SightySceneSourceValue } from '../src'
import type { SightyPackagedScene, SightyRuntimeBuild } from '../src/runtime/types'
import {
  createBenchLayout,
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

/** Returns the text a page scene shows, as the document shows it. */
function shownText(index: number): string | null | undefined {
  return document.querySelector(`#bench-${pageKey(index)}-root`)?.textContent
}

/** Creates a page whose timeline lasts `durationMs`, so that it has a position to preserve. */
function timedPage(index: number, revision: number, label: string, durationMs: number): SightySceneSourceValue {
  const source = createBenchPageSource(index, revision, label)
  if (!('sceneDoc' in source)) throw new Error('La page de banc est un descripteur.')
  return {
    ...source,
    sceneDoc: { ...source.sceneDoc, eventimes: [{ name: 'sequence:end', startAt: durationMs }] },
  }
}

/** Creates a layout of a second version: same slot, plus a header the first one lacks. */
function createSecondLayout(slotName = 'main'): SightySceneSourceValue {
  const layout = createBenchLayout()
  const story = layout.stories.main
  if (story === undefined) throw new Error('Le layout de banc n’a pas d’histoire.')
  return {
    sceneDoc: {
      ...layout,
      id: 'bench-layout-v2',
      stories: {
        main: {
          ...story,
          persos: [
            {
              id: 'bench-layout-frame',
              type: 'layout',
              initial: {
                move: '@root',
                markup: '<main id="bench-layout-root"><header id="bench-layout-header">v2</header><section id="bench-slot-main" data-part="bench:main"></section></main>',
              },
            },
            { id: 'bench-main-slot', name: slotName, type: 'slot', initial: { move: { target: 'bench:main' } } },
          ],
        },
      },
    },
    styleSheet: '',
  }
}

describe('Sighty scene operations: replace', () => {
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
    definition = createBenchScenario(PAGE_COUNT),
    packagedScenes?: ReadonlyMap<string, SightyPackagedScene>,
  ): Promise<SceneBench> {
    const started = createSceneBench(definition, packagedScenes === undefined ? {} : { packagedScenes })
    bench = started
    await started.runtime.initialize()
    started.measure()
    return started
  }

  /** Starts a runtime whose first page lasts `durationMs`, so that it has a position to preserve. */
  async function startTimedBench(durationMs = 4_000): Promise<SceneBench> {
    const definition = createBenchScenario(PAGE_COUNT)
    return startBench({
      ...definition,
      scenes: { ...definition.scenes, [pageKey(0)]: timedPage(0, 0, 'ancienne version', durationMs) },
    })
  }

  describe('a scene with no occurrence', () => {
    it('takes the new source, compiles it, and releases the old version without preparing the new one', async () => {
      const started = await startBench()
      const version = started.scenario.version ?? 1

      await expect(started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(3),
        source: createBenchPageSource(3, 1, 'nouvelle version'),
      })).resolves.toBe(true)

      expect(started.measure()).toEqual(expectedCounters({
        buildsCompiled: 1,
        addressesReleased: 1,
        stylesCleared: 1,
      }))
      expect(started.scenario.version).toBe(version + 1)
    })

    it('shows the new version when a view selects the scene afterwards', async () => {
      const started = await startBench()
      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(1),
        source: createBenchPageSource(1, 1, 'nouvelle version'),
      })
      started.measure()

      await started.runtime.mutate({ kind: 'hide-view', target: { path: `layout-view/main/${pageKey(0)}` } })

      expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(1))
      expect(shownText(1)).toBe('nouvelle version')
      expect(started.measure()).toEqual(expectedCounters({
        occurrencesCreated: 1,
        occurrencesDestroyed: 1,
        addressesPreloaded: 1,
        addressesReleased: 1,
        stylesInstalled: 1,
        stylesCleared: 1,
        viewIndexRebuilds: 1,
      }))
    })

    it('retires a retained occurrence that is not mounted, so that its next entry shows the new version', async () => {
      const definition = createBenchScenario(PAGE_COUNT)
      const layoutView = Array.isArray(definition.views) ? definition.views[0] : undefined
      if (layoutView === undefined) throw new Error('Le scénario de banc n’a pas de vue de départ.')
      const started = await startBench({
        ...definition,
        views: [{
          ...layoutView,
          actions: {
            'bench:next': { go: { direction: 'next' } },
            'bench:previous': { go: { direction: 'previous' } },
          },
        }],
      })
      await started.runtime.dispatch({ name: 'bench:next', sourceSceneKey: pageKey(0) })
      expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(1))
      started.measure()

      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: createBenchPageSource(0, 1, 'nouvelle version'),
      })
      expect(started.measure()).toEqual(expectedCounters({
        buildsCompiled: 1,
        occurrencesDestroyed: 1,
        addressesReleased: 1,
        stylesCleared: 1,
      }))

      await started.runtime.dispatch({ name: 'bench:previous', sourceSceneKey: pageKey(1) })

      expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))
      expect(shownText(0)).toBe('nouvelle version')
    })

    it('does not call a deferred source before a view selects the scene', async () => {
      const started = await startBench()
      const source = vi.fn(() => createBenchPageSource(3, 1, 'différée'))

      await started.runtime.mutate({ kind: 'replace-scene', sceneKey: pageKey(3), source })

      expect(source).not.toHaveBeenCalled()
      expect(started.measure()).toEqual(expectedCounters({ addressesReleased: 1, stylesCleared: 1 }))
    })

    it('refuses a scene that does not exist', async () => {
      const started = await startBench()
      const version = started.scenario.version

      await expect(started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: 'missing',
        source: createBenchPageSource(1, 1),
      })).rejects.toThrow(/n’existe pas/)

      expect(started.scenario.version).toBe(version)
      expect(started.measure()).toEqual(expectedCounters())
    })

    it('refuses an invalid document at the request, leaving the running scene as it is', async () => {
      const started = await startBench()
      const mounted = started.runtime.getInstance(pageKey(0))

      await expect(started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: {
          ...createBenchPage(0, 1),
          stories: { main: { id: 'main', persos: [{ id: 'unknown', type: 'no-such-component' }] } },
        } as unknown as SightySceneSource,
      })).rejects.toThrow()

      expect(started.runtime.getInstance(pageKey(0))).toBe(mounted)
      expect(shownText(0)).toBe(pageKey(0))
      expect(started.measure()).toEqual(expectedCounters({ buildsCompiled: 1 }))
    })
  })

  describe('an active scene', () => {
    it('compiles one build, creates one occurrence and destroys one, whatever the size of the scenario', async () => {
      const started = await startBench()
      const previous = started.runtime.getInstance(pageKey(0))
      const layout = started.runtime.getInstanceAt('layout-view')

      await expect(started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: createBenchPageSource(0, 1, 'nouvelle version'),
      })).resolves.toBe(true)

      expect(started.measure()).toEqual(expectedCounters({
        buildsCompiled: 1,
        occurrencesCreated: 1,
        occurrencesDestroyed: 1,
        addressesPreloaded: 1,
        addressesReleased: 1,
        stylesInstalled: 1,
      }))
      const current = started.runtime.getInstance(pageKey(0))
      expect(current).toBeDefined()
      expect(current).not.toBe(previous)
      expect(current?.instanceId).toContain('~v2')
      expect(started.runtime.getInstanceAt('layout-view')).toBe(layout)
      expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))
      expect(shownText(0)).toBe('nouvelle version')
      expect(document.querySelectorAll(`#bench-${pageKey(0)}-root`)).toHaveLength(1)
    })

    it('keeps the local time of the old version with preserve, and its paused state', async () => {
      const started = await startTimedBench()
      const previous = started.runtime.getInstance(pageKey(0))
      await previous?.telco.pause()
      await previous?.telco.seek(1_500)

      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: timedPage(0, 1, 'nouvelle version', 6_000),
      }, 'preserve')

      const current = started.runtime.getInstance(pageKey(0))
      expect(current?.telco.getState().durationMs).toBe(6_000)
      expect(current?.telco.getState().timelineMs).toBeGreaterThanOrEqual(1_500)
      expect(current?.telco.getState().timelineMs).toBeLessThan(1_600)
      expect(current?.telco.getState().status).not.toBe('playing')
    })

    it('keeps the speed and resumes a running playback with preserve', async () => {
      const started = await startTimedBench()
      const previous = started.runtime.getInstance(pageKey(0))
      previous?.telco.setRate(2)
      await previous?.telco.play()

      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: timedPage(0, 1, 'nouvelle version', 6_000),
      })

      const current = started.runtime.getInstance(pageKey(0))
      expect(current?.telco.rate).toBe(2)
      expect(current?.telco.getState().status).toBe('playing')
    })

    it('bounds the preserved time to the duration of a shorter new version', async () => {
      const started = await startTimedBench(4_000)
      const previous = started.runtime.getInstance(pageKey(0))
      await previous?.telco.pause()
      await previous?.telco.seek(3_000)

      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: timedPage(0, 1, 'plus courte', 1_000),
      })

      const current = started.runtime.getInstance(pageKey(0))
      expect(current?.telco.getState().timelineMs).toBeLessThanOrEqual(1_000)
    })

    it('starts the new version from zero with rewind', async () => {
      const started = await startTimedBench()
      const previous = started.runtime.getInstance(pageKey(0))
      await previous?.telco.pause()
      await previous?.telco.seek(1_500)

      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: timedPage(0, 1, 'nouvelle version', 6_000),
      }, 'rewind')

      const current = started.runtime.getInstance(pageKey(0))
      expect(current?.telco.getState().timelineMs).toBe(0)
      expect(current?.telco.getState().status).not.toBe('playing')
    })

    it('shows the new version after a reload, which recreates every occurrence by definition', async () => {
      const started = await startBench()

      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: createBenchPageSource(0, 1, 'nouvelle version'),
      }, 'reload')

      expect(shownText(0)).toBe('nouvelle version')
      expect(document.querySelectorAll(`#bench-${pageKey(0)}-root`)).toHaveLength(1)
    })

    it('shows the new version after a reset', async () => {
      const started = await startBench()

      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: createBenchPageSource(0, 1, 'nouvelle version'),
      }, 'reset')

      expect(shownText(0)).toBe('nouvelle version')
      expect(document.querySelectorAll(`#bench-${pageKey(0)}-root`)).toHaveLength(1)
    })

    it('resolves a deferred source before replacing the occurrence', async () => {
      const started = await startBench()
      const source = vi.fn(async () => createBenchPageSource(0, 1, 'différée'))

      await started.runtime.mutate({ kind: 'replace-scene', sceneKey: pageKey(0), source })

      expect(source).toHaveBeenCalledTimes(1)
      expect(shownText(0)).toBe('différée')
    })
  })

  describe('the scene of the start view', () => {
    it('replaces the layout and moves its children into the new one without recreating them', async () => {
      const started = await startBench()
      const page = started.runtime.getInstance(pageKey(0))
      const layout = started.runtime.getInstanceAt('layout-view')

      await started.runtime.mutate({ kind: 'replace-scene', sceneKey: 'layout', source: createSecondLayout() })

      expect(started.measure()).toEqual(expectedCounters({
        buildsCompiled: 1,
        occurrencesCreated: 1,
        occurrencesDestroyed: 1,
      }))
      expect(started.runtime.getInstance(pageKey(0))).toBe(page)
      expect(started.runtime.getInstanceAt('layout-view')).not.toBe(layout)
      expect(document.querySelector('#bench-layout-header')?.textContent).toBe('v2')
      expect(document.querySelectorAll('#bench-layout-root')).toHaveLength(1)
      expect(document.querySelector('#bench-slot-main')?.querySelector(`#bench-${pageKey(0)}-root`)).not.toBeNull()
    })

    it('leaves unmounted the view whose slot the new layout no longer has', async () => {
      const started = await startBench()
      const page = started.runtime.getInstance(pageKey(0))

      await started.runtime.mutate({ kind: 'replace-scene', sceneKey: 'layout', source: createSecondLayout('other') })

      expect(started.runtime.getInstance(pageKey(0))).toBe(page)
      expect(document.querySelector(`#bench-${pageKey(0)}-root`)).toBeNull()
    })
  })

  describe('failure and atomicity', () => {
    it('gives the old occurrence back, mounted and running, when a later operation of the request fails', async () => {
      const started = await startTimedBench()
      const previous = started.runtime.getInstance(pageKey(0))
      previous?.telco.setRate(2)
      await previous?.telco.play()
      const version = started.scenario.version
      const failing: SightySceneSource = () => { throw new Error('source indisponible') }

      await expect(started.runtime.mutate([
        { kind: 'replace-scene', sceneKey: pageKey(0), source: timedPage(0, 1, 'nouvelle version', 6_000) },
        { kind: 'add-scene', sceneKey: pageKey(900), source: failing },
        { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'main', id: pageKey(900), view: { view: { scene: pageKey(900) } } },
        { kind: 'hide-view', target: { path: `layout-view/main/${pageKey(0)}` } },
        ...Array.from({ length: PAGE_COUNT - 1 }, (_unused, index) => (
          { kind: 'hide-view', target: { path: `layout-view/main/${pageKey(index + 1)}` } } as const
        )),
      ])).rejects.toThrow(/source indisponible/)

      expect(started.scenario.version).toBe(version)
      expect(started.runtime.getInstance(pageKey(0))).toBe(previous)
      expect(shownText(0)).toBe('ancienne version')
      expect(document.querySelectorAll(`#bench-${pageKey(0)}-root`)).toHaveLength(1)
      expect(previous?.telco.getState().status).toBe('playing')
      expect(previous?.telco.rate).toBe(2)
    })

    it('gives the old layout back, with its children, when a later operation of the request fails', async () => {
      const started = await startBench()
      const layout = started.runtime.getInstanceAt('layout-view')
      const page = started.runtime.getInstance(pageKey(0))
      const failing: SightySceneSource = () => { throw new Error('source indisponible') }

      await expect(started.runtime.mutate([
        { kind: 'replace-scene', sceneKey: 'layout', source: createSecondLayout() },
        { kind: 'add-scene', sceneKey: pageKey(900), source: failing },
        { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'main', id: pageKey(900), view: { view: { scene: pageKey(900) } } },
        ...Array.from({ length: PAGE_COUNT }, (_unused, index) => (
          { kind: 'hide-view', target: { path: `layout-view/main/${pageKey(index)}` } } as const
        )),
      ])).rejects.toThrow(/source indisponible/)

      expect(started.runtime.getInstanceAt('layout-view')).toBe(layout)
      expect(started.runtime.getInstance(pageKey(0))).toBe(page)
      expect(document.querySelector('#bench-layout-header')).toBeNull()
      expect(document.querySelectorAll('#bench-layout-root')).toHaveLength(1)
      expect(document.querySelector('#bench-slot-main')?.querySelector(`#bench-${pageKey(0)}-root`)).not.toBeNull()
    })

    it('leaves the old version running when the preload of the new one fails', async () => {
      const started = await startBench()
      const previous = started.runtime.getInstance(pageKey(0))
      const version = started.scenario.version
      vi.spyOn(started.owner.preload, 'load').mockResolvedValueOnce({
        ok: false,
        error: { message: 'réseau indisponible' },
      } as never)

      await expect(started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(0),
        source: createBenchPageSource(0, 1, 'nouvelle version'),
      })).rejects.toThrow(/préchargement/)

      expect(started.scenario.version).toBe(version)
      expect(started.runtime.getInstance(pageKey(0))).toBe(previous)
      expect(shownText(0)).toBe(pageKey(0))
      expect(started.measure()).toEqual(expectedCounters({ buildsCompiled: 1 }))
    })

    it('does not replace anything when a later operation of the request is refused', async () => {
      const started = await startBench()
      const previous = started.runtime.getInstance(pageKey(0))
      const version = started.scenario.version

      await expect(started.runtime.mutate([
        { kind: 'replace-scene', sceneKey: pageKey(0), source: createBenchPageSource(0, 1, 'nouvelle version') },
        { kind: 'remove-view', target: { path: 'layout-view/main/missing' } },
      ])).rejects.toThrow()

      expect(started.scenario.version).toBe(version)
      expect(started.runtime.getInstance(pageKey(0))).toBe(previous)
      expect(shownText(0)).toBe(pageKey(0))
      expect(started.measure()).toEqual(expectedCounters())
    })
  })

  describe('package scenes', () => {
    it('releases the style slot and the resources of the package when its scene is replaced', async () => {
      const build = new CodPlay().build({ scene: createBenchPage(902) }) as SightyRuntimeBuild
      const packaged: SightyPackagedScene = {
        build,
        onReset: undefined,
        styleSlot: 'sighty-package:1:page-0902',
        resourceAddresses: [pageResource(902), 'https://bench.example/package-only.png'],
      }
      const started = await startBench(createBenchScenario(PAGE_COUNT), new Map([[pageKey(902), packaged]]))
      const clearCss = vi.spyOn(started.owner.preload.css, 'clear')
      const release = vi.spyOn(started.owner.preload, 'release')

      await started.runtime.mutate({
        kind: 'replace-scene',
        sceneKey: pageKey(902),
        source: createBenchPageSource(902, 1),
      })

      expect(clearCss).toHaveBeenCalledWith('sighty-package:1:page-0902')
      expect(release.mock.calls.flatMap(([urls]) => urls)).toEqual(expect.arrayContaining([
        pageResource(902),
        'https://bench.example/package-only.png',
      ]))
      expect(started.scenario.sceneKeys).toContain(pageKey(902))
    })
  })
})

import { vi } from 'vitest'
import { CodPlay } from 'codplay'
import type { SceneDoc } from 'codplay/scene/types'
import { SightyScenarioImpl } from '../../src/scenario'
import { createSightyRuntime } from '../../src/runtime/controller'
import type { SightyPackagedScene, SightyRuntimeApi } from '../../src/runtime/types'
import type { SightySceneSourceValue, SightyScenarioDefinition, SightyViewList } from '../../src/types'
import * as graphIndex from '../../src/navigation/graph-index'

/*
 * A spec that uses this bench must declare, at its top level:
 *   vi.mock('../src/navigation/graph-index', async (importOriginal) => ({ ...await importOriginal<...>() }))
 * so that `createViewIndex` can be observed by `vi.spyOn`.
 */

/**
 * Counts what one runtime request costs, independently of the machine.
 * Every field is a number of operations performed on CodPlay or on the view
 * index, never a duration: the same request gives the same counters anywhere.
 */
export type SightyCounters = {
  /** Scenes compiled by `owner.build`. */
  buildsCompiled: number
  /** Scene occurrences created by `owner.instances.create`. */
  occurrencesCreated: number
  /** Scene occurrences destroyed by `owner.instances.destroy`. */
  occurrencesDestroyed: number
  /** Resource addresses handed to `owner.preload.load`. */
  addressesPreloaded: number
  /** Resource addresses handed to `owner.preload.release`. */
  addressesReleased: number
  /** Scene stylesheets installed in a `sighty-scene:<key>` slot. */
  stylesInstalled: number
  /** Scene stylesheets cleared from a `sighty-scene:<key>` slot. */
  stylesCleared: number
  /** Complete rebuilds of the view index (`createViewIndex`). */
  viewIndexRebuilds: number
}

/** Names the counter fields in a stable order, for readable diffs in tests. */
export const COUNTER_NAMES = [
  'buildsCompiled',
  'occurrencesCreated',
  'occurrencesDestroyed',
  'addressesPreloaded',
  'addressesReleased',
  'stylesInstalled',
  'stylesCleared',
  'viewIndexRebuilds',
] as const satisfies readonly (keyof SightyCounters)[]

/** Minimal shape of the resource manifests handed to `owner.preload.load`. */
type ResourceManifest = Readonly<{ entries: readonly Readonly<{ url: string }>[] }>

/** Builds a complete counter reading from the few counters a request is expected to move. */
export function expectedCounters(expected: Partial<SightyCounters> = {}): SightyCounters {
  return {
    buildsCompiled: 0,
    occurrencesCreated: 0,
    occurrencesDestroyed: 0,
    addressesPreloaded: 0,
    addressesReleased: 0,
    stylesInstalled: 0,
    stylesCleared: 0,
    viewIndexRebuilds: 0,
    ...expected,
  }
}

/** Scene keys of the benchmark scenario: the layout and N numbered pages. */
export type BenchSceneKey = string

/** Handle returned by `createSceneBench`. */
export type SceneBench = Readonly<{
  runtime: SightyRuntimeApi<BenchSceneKey, 'main'>
  scenario: SightyScenarioImpl<BenchSceneKey, 'main'>
  owner: CodPlay
  root: HTMLElement
  /** Returns the counters accumulated since the previous `measure` call. */
  measure: () => SightyCounters
  /** Releases the runtime and removes its root from the document. */
  dispose: () => void
}>

/** Returns the scene key of one numbered page. */
export function pageKey(index: number): string {
  return `page-${String(index).padStart(4, '0')}`
}

/** Returns the address of the one image resource of a numbered page. */
export function pageResource(index: number, revision = 0): string {
  return `https://bench.example/${pageKey(index)}-r${revision}.png`
}

/** Creates the layout scene: one physical slot named `main`. */
export function createBenchLayout(): SceneDoc<string> {
  return {
    id: 'bench-layout',
    stories: {
      main: {
        id: 'main',
        persos: [
          {
            id: 'bench-layout-frame',
            type: 'layout',
            initial: {
              move: '@root',
              markup: '<main id="bench-layout-root"><section id="bench-slot-main" data-part="bench:main"></section></main>',
            },
          },
          { id: 'bench-main-slot', name: 'main', type: 'slot', initial: { move: { target: 'bench:main' } } },
        ],
      },
    },
    listen: [],
    eventimes: [],
    tracks: {},
  }
}

/** Creates one page scene with one visible element and one image resource. */
export function createBenchPage(index: number, revision = 0, label = pageKey(index)): SceneDoc<string> {
  return {
    id: `bench-${pageKey(index)}-r${revision}`,
    stories: {
      main: {
        id: 'main',
        persos: [{
          id: `bench-${pageKey(index)}-content`,
          type: 'tag',
          initial: {
            tag: 'article',
            content: label,
            src: pageResource(index, revision),
            attr: { id: `bench-${pageKey(index)}-root` },
            move: '@root',
          },
        }],
      },
    },
    listen: [],
    eventimes: [],
    tracks: {},
  }
}

/** Wraps a page scene with its own stylesheet, as an Elcé page would carry. */
export function createBenchPageSource(index: number, revision = 0, label = pageKey(index)): SightySceneSourceValue {
  return {
    sceneDoc: createBenchPage(index, revision, label),
    styleSheet: `#bench-${pageKey(index)}-root { color: hsl(${index % 360} 50% 40%); }`,
  }
}

/**
 * Builds the reference scenario: a layout and `pageCount` pages, each page one
 * scene and one view in the layout's `main` slot. With 1500 pages it has the
 * size of an Elcé document of 1500 pages.
 */
export function createBenchScenario(pageCount: number): SightyScenarioDefinition<BenchSceneKey, 'main'> {
  const scenes: Record<string, SightySceneSourceValue> = { layout: createBenchLayout() }
  const views: SightyViewList<BenchSceneKey, 'main'> = Array.from({ length: pageCount }, (_unused, index) => {
    scenes[pageKey(index)] = createBenchPageSource(index)
    return { id: pageKey(index), view: { scene: pageKey(index) } }
  })
  return {
    format: 'sighty',
    version: 1,
    id: 'bench',
    views: [{ id: 'layout-view', view: { scene: 'layout', slots: { main: views } } }],
    scenes,
  }
}

/**
 * Creates a runtime over a scenario, by default the reference one, with an
 * instrumented CodPlay owner. Preloading is replaced by a successful no-op so
 * that no address is requested from the network, while the addresses are still
 * counted.
 */
export function createSceneBench(
  definition: SightyScenarioDefinition<BenchSceneKey, 'main'>,
  options: Readonly<{
    /** Scenes standing for ones loaded from a package, by scene key. */
    packagedScenes?: ReadonlyMap<BenchSceneKey, SightyPackagedScene>
  }> = {},
): SceneBench {
  const counters: SightyCounters = {
    buildsCompiled: 0,
    occurrencesCreated: 0,
    occurrencesDestroyed: 0,
    addressesPreloaded: 0,
    addressesReleased: 0,
    stylesInstalled: 0,
    stylesCleared: 0,
    viewIndexRebuilds: 0,
  }
  const owner = new CodPlay()
  const build = owner.build.bind(owner)
  vi.spyOn(owner, 'build').mockImplementation((...args) => {
    counters.buildsCompiled += 1
    return build(...args)
  })
  const create = owner.instances.create.bind(owner.instances)
  vi.spyOn(owner.instances, 'create').mockImplementation((...args) => {
    counters.occurrencesCreated += 1
    return create(...args)
  })
  const destroy = owner.instances.destroy.bind(owner.instances)
  vi.spyOn(owner.instances, 'destroy').mockImplementation((...args) => {
    counters.occurrencesDestroyed += 1
    return destroy(...args)
  })
  vi.spyOn(owner.preload, 'load').mockImplementation(async ({ manifest }) => {
    const manifests: readonly ResourceManifest[] = Array.isArray(manifest) ? manifest : [manifest]
    const urls = [...new Set(manifests.flatMap((entry) => entry.entries.map((resource) => resource.url)))]
    counters.addressesPreloaded += urls.length
    return {
      ok: true,
      data: {
        loaded: urls,
        skipped: [],
        metadata: Object.fromEntries(urls.map((url) => [url, { type: 'image' }])),
      },
    }
  })
  const release = owner.preload.release.bind(owner.preload)
  vi.spyOn(owner.preload, 'release').mockImplementation((urls) => {
    counters.addressesReleased += urls.length
    return release(urls)
  })
  const setCss = owner.preload.css.set.bind(owner.preload.css)
  vi.spyOn(owner.preload.css, 'set').mockImplementation((request) => {
    if (request.slot.startsWith('sighty-scene:')) counters.stylesInstalled += 1
    return setCss(request)
  })
  const clearCss = owner.preload.css.clear.bind(owner.preload.css)
  vi.spyOn(owner.preload.css, 'clear').mockImplementation((slot) => {
    if (slot?.startsWith('sighty-scene:')) counters.stylesCleared += 1
    return clearCss(slot)
  })
  const createViewIndex = graphIndex.createViewIndex
  vi.spyOn(graphIndex, 'createViewIndex').mockImplementation((...args) => {
    counters.viewIndexRebuilds += 1
    return createViewIndex(...args)
  })

  const packagedScenes = options.packagedScenes ?? new Map<BenchSceneKey, SightyPackagedScene>()
  const scenario = new SightyScenarioImpl<BenchSceneKey, 'main'>(definition, { sceneKeys: new Set(packagedScenes.keys()) })
  const instanceIds = Object.fromEntries(
    [...Object.keys(definition.scenes ?? {}), ...Object.keys(definition.sceneSources ?? {}), ...packagedScenes.keys()]
      .map((sceneKey) => [sceneKey, `bench-${sceneKey}`]),
  )
  const root = document.body.appendChild(document.createElement('div'))
  const runtime = createSightyRuntime<BenchSceneKey, 'main'>(scenario, {
    scenario,
    root,
    instanceIds,
    owner,
    packagedScenes,
  })
  return {
    runtime,
    scenario,
    owner,
    root,
    measure: () => {
      const reading = { ...counters }
      for (const name of COUNTER_NAMES) counters[name] = 0
      return reading
    },
    dispose: () => {
      runtime.destroy()
      root.remove()
    },
  }
}

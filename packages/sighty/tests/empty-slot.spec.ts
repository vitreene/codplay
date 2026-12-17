/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBenchScenario, createSceneBench, pageKey, type SceneBench } from './support/scene-bench'

/** Path of the first page's view, the only view of the slot in these tests. */
const ONLY_VIEW_PATH = `layout-view/main/${pageKey(0)}`

/** Selector of the element the first page renders. */
const ONLY_PAGE_SELECTOR = `#bench-${pageKey(0)}-root`

/** The operation that puts the first page's view back into the slot. */
const addOnlyView = {
  kind: 'add-view',
  parent: { path: 'layout-view' },
  slot: 'main',
  id: pageKey(0),
  view: { view: { scene: pageKey(0) } },
} as const

describe('Sighty empty slot', () => {
  let bench: SceneBench | undefined

  afterEach(() => {
    bench?.dispose()
    bench = undefined
    document.body.replaceChildren()
    document.head.replaceChildren()
    vi.restoreAllMocks()
  })

  /** Creates and initializes a runtime over a slot holding `pageCount` views. */
  async function startBench(pageCount: number): Promise<SceneBench> {
    const started = createSceneBench(createBenchScenario(pageCount))
    bench = started
    await started.runtime.initialize()
    return started
  }

  it('leaves the slot declared and empty when its only view is removed, and tells the observers', async () => {
    const started = await startBench(1)
    const observed: (string | undefined)[] = []
    started.runtime.onSlotChange('main', (sceneKey) => { observed.push(sceneKey) })
    expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))

    await started.runtime.mutate({ kind: 'remove-view', target: { path: ONLY_VIEW_PATH } })

    expect(started.runtime.getMountedSceneKey('main')).toBeUndefined()
    expect(started.runtime.scenarioState.current.some((selection) => selection.slotName === 'main')).toBe(false)
    expect(started.root.querySelector(ONLY_PAGE_SELECTOR)).toBeNull()
    expect(observed).toEqual([undefined])
  })

  it('selects the start view of the slot when a view is added to the empty slot', async () => {
    const started = await startBench(1)
    await started.runtime.mutate({ kind: 'remove-view', target: { path: ONLY_VIEW_PATH } })
    const observed: (string | undefined)[] = []
    started.runtime.onSlotChange('main', (sceneKey) => { observed.push(sceneKey) })

    await started.runtime.mutate(addOnlyView)

    expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))
    expect(started.root.querySelector(ONLY_PAGE_SELECTOR)).not.toBeNull()
    expect(observed).toEqual([pageKey(0)])
  })

  it('empties the slot when its only view is hidden, and fills it again when the view is shown', async () => {
    const started = await startBench(1)

    await started.runtime.mutate({ kind: 'hide-view', target: { path: ONLY_VIEW_PATH } })
    expect(started.runtime.getMountedSceneKey('main')).toBeUndefined()
    expect(started.root.querySelector(ONLY_PAGE_SELECTOR)).toBeNull()

    await started.runtime.mutate({ kind: 'show-view', target: { path: ONLY_VIEW_PATH } })
    expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))
    expect(started.root.querySelector(ONLY_PAGE_SELECTOR)).not.toBeNull()
  })

  it('mounts the scene again when its view and its scene are removed, then added back', async () => {
    const started = await startBench(1)
    await started.runtime.mutate([
      { kind: 'remove-view', target: { path: ONLY_VIEW_PATH } },
      { kind: 'remove-scene', sceneKey: pageKey(0) },
    ])
    expect(started.runtime.getMountedSceneKey('main')).toBeUndefined()

    await started.runtime.mutate([
      { kind: 'add-scene', sceneKey: pageKey(0), source: createBenchScenario(1).scenes![pageKey(0)]! },
      addOnlyView,
    ])

    expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))
    expect(started.runtime.getInstance(pageKey(0))).toBeDefined()
    expect(started.root.querySelector(ONLY_PAGE_SELECTOR)).not.toBeNull()
  })

  it('initializes a scenario whose slot declares no view, then fills it', async () => {
    const started = await startBench(0)
    expect(started.runtime.getMountedSceneKey('main')).toBeUndefined()

    await started.runtime.mutate([
      { kind: 'add-scene', sceneKey: pageKey(0), source: createBenchScenario(1).scenes![pageKey(0)]! },
      addOnlyView,
    ])

    expect(started.runtime.getMountedSceneKey('main')).toBe(pageKey(0))
  })
})

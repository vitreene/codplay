/** @vitest-environment jsdom */

import { BaseComponent, type ComponentActionOccurrence, type ComponentUpdateInput } from 'codplay'
import { createCoreRuntimeCatalog } from 'codplay/runtime/catalog'
import { HtmlPlayerRunner } from 'codplay/runtime/runner-html'
import { SceneBuilder } from 'codplay/scene/compiled'
import type { SceneDoc } from 'codplay/scene/types'
import { afterEach, describe, expect, it } from 'vitest'

/** Records the occurrences that CodPlay hands to one component at each update. */
const received: (readonly ComponentActionOccurrence[])[] = []

/** Minimal logical component: it keeps only what the runtime delivers. */
class ProbeComponent extends BaseComponent<Record<string, unknown>> {
  static readonly declaredServices = [] as const

  update(input: ComponentUpdateInput<Record<string, unknown>>): void {
    received.push(input.activeActions ?? [])
  }
}

/** Declares one probe perso with two named actions authored on the timeline. */
function probeScene(): SceneDoc<string> {
  return {
    id: 'active-actions-history',
    stories: {
      main: {
        id: 'main',
        persos: [{
          id: 'probe',
          type: 'probe',
          initial: { move: '@root' },
          actions: { 'probe:ping': { step: 1 }, 'probe:pong': { step: 2 } },
        }],
        eventimes: [
          { name: 'probe:ping', startAt: 1000 },
          { name: 'probe:pong', startAt: 2000 },
          { name: 'probe:ping', startAt: 3000 },
        ],
      },
    },
  }
}

describe('Action history delivered to a component', () => {
  let runner: HtmlPlayerRunner | undefined

  afterEach(() => {
    runner?.destroy()
    runner = undefined
    received.length = 0
    document.body.replaceChildren()
  })

  /** Lists `name@startAt` of the occurrences delivered by the latest update, in time order. */
  const latest = (): string[] => [...(received.at(-1) ?? [])]
    .sort((a, b) => a.startAt - b.startAt)
    .map((occurrence) => `${occurrence.name}@${occurrence.startAt}`)

  it('keeps every past occurrence and drops the future ones after a backward seek', () => {
    const root = document.createElement('main')
    document.body.append(root)
    const catalog = createCoreRuntimeCatalog()
    catalog.registerComponent({
      type: 'probe',
      component: ProbeComponent,
      modules: [],
      validateInitial: () => undefined,
      validateAction: () => undefined,
    })
    const build = new SceneBuilder(catalog.validationSnapshot(), { createdAt: '2026-12-22T00:00:00.000Z' }).build(probeScene())
    if (!build.ok) throw new Error(build.diagnostics.errors.map((entry) => entry.message).join('\n'))
    runner = new HtmlPlayerRunner({
      id: 'active-actions-history-test',
      compiledScene: build.compiledScene,
      root,
      catalog,
      functions: build.functions,
      ticker: { start: () => undefined, stop: () => undefined, isRunning: () => false },
    })
    expect(runner.init().ok).toBe(true)

    expect(runner.seek(2500).ok).toBe(true)
    expect(latest()).toEqual(['probe:ping@1000', 'probe:pong@2000'])

    expect(runner.seek(6000).ok).toBe(true)
    expect(latest()).toEqual(['probe:ping@1000', 'probe:pong@2000', 'probe:ping@3000'])

    expect(runner.seek(1500).ok).toBe(true)
    expect(latest()).toEqual(['probe:ping@1000'])
  })
})

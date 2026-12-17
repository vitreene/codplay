/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CodPlayFrameScheduler } from 'codplay'
import type { SceneDoc } from 'codplay/scene/types'
import { Sighty, type SightyScenarioDefinition } from '../src'

type SceneKey = 'layout' | 'home' | 'late'

type SlotName = 'main'

/** Creates a deterministic CodPlay frame scheduler, flushed by the test. */
function createManualFrameScheduler(): CodPlayFrameScheduler & { flush: () => void } {
  let nextRequestId = 1
  const pending = new Map<number, () => void>()
  return {
    request(callback) {
      const requestId = nextRequestId
      nextRequestId += 1
      pending.set(requestId, callback)
      return requestId
    },
    cancel(requestId) {
      pending.delete(requestId)
    },
    flush() {
      for (const [requestId, callback] of [...pending.entries()]) {
        pending.delete(requestId)
        callback()
      }
    },
  }
}

/** Creates the layout scene, which owns the `main` slot. */
function createLayoutScene(): SceneDoc<string> {
  return {
    id: 'during-layout-scene',
    stories: {
      main: {
        id: 'main',
        persos: [
          {
            id: 'during-layout-frame',
            type: 'layout',
            initial: {
              move: '@root',
              markup: '<main id="during-layout-root"><section id="during-main" data-part="during-main"></section></main>',
            },
          },
          { id: 'during-main-slot', name: 'main', type: 'slot', initial: { move: { target: 'during-main' } } },
        ],
      },
    },
    listen: [],
    eventimes: [],
    tracks: {},
  }
}

/** Creates a page scene with one visible element. */
function createPageScene(sceneKey: 'home' | 'late'): SceneDoc<string> {
  return {
    id: `during-${sceneKey}-scene`,
    stories: {
      main: {
        id: 'main',
        persos: [{
          id: `during-${sceneKey}-content`,
          type: 'tag',
          initial: { tag: 'article', content: sceneKey, attr: { id: `during-${sceneKey}-root` }, move: '@root' },
        }],
      },
    },
    listen: [],
    eventimes: [],
    tracks: {},
  }
}

describe('Sighty events during a transition', () => {
  let project: Sighty<SceneKey, SlotName> | undefined

  afterEach(() => {
    project?.runtime.destroy()
    project = undefined
    document.body.replaceChildren()
    document.head.replaceChildren()
    vi.restoreAllMocks()
  })

  it('publishes an event of the layout scene when no transition is running', async () => {
    const stage = document.createElement('div')
    const scheduler = createManualFrameScheduler()
    const now = vi.spyOn(Date, 'now').mockReturnValue(0)
    const published: string[] = []
    document.body.append(stage)
    project = new Sighty<SceneKey, SlotName>({
      scenario: {
        views: [{
          id: 'layout-view',
          view: { scene: 'layout', slots: { main: [{ id: 'home', view: { scene: 'home' } }] } },
        }],
        scenes: { layout: createLayoutScene(), home: createPageScene('home') },
      },
      runtime: {
        root: stage,
        instanceIds: { layout: 'control-layout-1', home: 'control-home-1', late: 'control-late-1' },
        codplay: { frameScheduler: scheduler, pauseOnDocumentHidden: false },
      },
    })
    project.runtime.events.onEvent((event) => published.push(event.name))

    await project.runtime.initialize()
    await project.runtime.play('layout')
    now.mockReturnValue(40)
    scheduler.flush()
    const layout = project.runtime.getInstance('layout')
    if (layout === undefined) throw new Error('La scène layout de test est absente.')
    await layout.events.emit({ name: 'during:ping', visibility: 'public' }, { scope: 'scene' })
    now.mockReturnValue(120)
    scheduler.flush()

    expect(published).toEqual(['during:ping'])
  })

  it('publishes an event of a scene that stays in the composition while a transition prepares', async () => {
    const stage = document.createElement('div')
    const scheduler = createManualFrameScheduler()
    const now = vi.spyOn(Date, 'now').mockReturnValue(0)
    const published: string[] = []
    document.body.append(stage)

    const scenario: SightyScenarioDefinition<SceneKey, SlotName> = {
      views: [{
        id: 'layout-view',
        actions: { 'during:open-late': { go: { path: 'layout-view/main/late' } } },
        view: {
          scene: 'layout',
          slots: { main: [{ id: 'home', view: { scene: 'home' } }, { id: 'late', view: { scene: 'late' } }] },
        },
      }],
      scenes: { layout: createLayoutScene(), home: createPageScene('home') },
      sceneSources: {
        // Resolved while the transition prepares its target: the layout scene,
        // still part of the composition, emits an event in that interval.
        late: async () => {
          const layout = project?.runtime.getInstance('layout')
          if (layout === undefined) throw new Error('La scène layout de test est absente.')
          await layout.events.emit({ name: 'during:ping', visibility: 'public' }, { scope: 'scene' })
          now.mockReturnValue(120)
          scheduler.flush()
          return createPageScene('late')
        },
      },
    }
    project = new Sighty<SceneKey, SlotName>({
      scenario,
      runtime: {
        root: stage,
        instanceIds: { layout: 'during-layout-1', home: 'during-home-1', late: 'during-late-1' },
        codplay: { frameScheduler: scheduler, pauseOnDocumentHidden: false },
      },
    })
    project.runtime.events.onEvent((event) => published.push(event.name))

    await project.runtime.initialize()
    await project.runtime.play('layout')
    now.mockReturnValue(40)
    scheduler.flush()

    await project.runtime.dispatch({ name: 'during:open-late', sourceSceneKey: 'layout' })

    expect(project.runtime.getMountedSceneKey('main')).toBe('late')
    expect(published).toEqual(['during:ping'])
  })
})

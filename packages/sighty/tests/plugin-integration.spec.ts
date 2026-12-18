/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'

import { Sighty, createPluginDefinition, createPluginScene } from '../src'
import type { SightyPluginMessage, SightyPluginPort, SightyScenarioDefinition } from '../src'
import type { SceneDoc } from 'codplay/scene/types'

type PluginSceneKey = 'layout' | 'game' | 'url' | 'next'
type PluginSlotName = 'main' | 'url'

type ProbePluginPort = SightyPluginPort & Readonly<{
  host: HTMLElement
  received: SightyPluginMessage[]
  emit: (message: SightyPluginMessage) => void
  listenerCount: () => number
}>

const ports: ProbePluginPort[] = []
const gameReactions: string[] = []
const GAME_PLUGIN_TYPE = 'sighty-plugin-game'
const URL_PLUGIN_TYPE = 'sighty-plugin-url'

const GAME_PLUGIN = createPluginDefinition({
  type: GAME_PLUGIN_TYPE,
  interface: {
    receives: [],
    emits: [{ name: 'score' }, { name: 'time' }, { name: 'success' }, { name: 'failure' }],
  },
  createPort: (host) => createProbePort(host),
})

const URL_PLUGIN = createPluginDefinition({
  type: URL_PLUGIN_TYPE,
  interface: { receives: [{ name: 'url:load' }], emits: [] },
  createPort: (host) => createProbePort(host),
})

/** Creates an observable provider port for the independent plugin fixture. */
function createProbePort(host: HTMLElement): ProbePluginPort {
  const received: SightyPluginMessage[] = []
  const listeners = new Set<(message: SightyPluginMessage) => void>()
  const port: ProbePluginPort = {
    host,
    received,
    receive: (message) => received.push(message),
    onEmit: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit: (message) => listeners.forEach((listener) => listener(message)),
    listenerCount: () => listeners.size,
    destroy: () => listeners.clear(),
  }
  ports.push(port)
  return port
}

/** Creates a plain page used after the game plugin leaves its slot. */
function createPlainScene(sceneId: string): SceneDoc<string> {
  return {
    id: sceneId,
    stories: {
      main: {
        id: 'main',
        persos: [{
          id: `${sceneId}-content`,
          type: 'tag',
          initial: { tag: 'article', content: 'Next page', move: '@root' },
        }],
      },
    },
  }
}

/** Creates separate game and URL plugins in the layout's existing slots. */
function createIndependentPluginProject(): Sighty<PluginSceneKey, PluginSlotName> {
  const gameActions = Object.fromEntries(['score', 'time', 'success', 'failure'].map((name) => [
    name,
    { action: async ({ event }: { event: { name: string } }) => { gameReactions.push(event.name) } },
  ]))
  const scenario: SightyScenarioDefinition<PluginSceneKey, PluginSlotName> = {
    format: 'sighty',
    version: 2,
    id: 'sighty-independent-plugins',
    views: [{
      id: 'layout-view',
      actions: {
        'plugin:load-url': {
          action: async ({ send }) => send('url', {
            name: 'url:load',
            data: { href: 'https://example.test/course' },
          }, { scope: 'scene' }),
        },
      },
      view: {
        scene: 'layout',
        slots: {
          main: [
            {
              id: 'game-view',
              actions: {
                ...gameActions,
                'game:leave': { go: { path: 'layout-view/main/plain-view' } },
              },
              view: { scene: 'game' },
            },
            { id: 'plain-view', view: { scene: 'next' } },
          ],
          url: [{ id: 'url-view', view: { scene: 'url' } }],
        },
      },
    }],
    scenes: {
      layout: {
        id: 'independent-plugin-layout',
        stories: {
          main: {
            id: 'main',
            persos: [
              {
                id: 'independent-plugin-frame',
                type: 'layout',
                initial: {
                  move: '@root',
                  markup: '<main id="independent-plugin-root"><aside id="game-region" data-part="plugin:game"></aside><section id="url-region" data-part="plugin:url"></section></main>',
                },
              },
              { id: 'game-slot', name: 'main', type: 'slot', initial: { move: { target: 'plugin:game' } } },
              { id: 'url-slot', name: 'url', type: 'slot', initial: { move: { target: 'plugin:url' } } },
            ],
          },
        },
      },
      game: createPluginScene({ sceneId: 'independent-game-scene', type: GAME_PLUGIN_TYPE, initial: {} }),
      url: createPluginScene({ sceneId: 'independent-url-scene', type: URL_PLUGIN_TYPE, initial: {} }),
      next: createPlainScene('independent-next'),
    },
  }
  return new Sighty({
    scenario,
    runtime: {
      root: document.body.appendChild(document.createElement('div')),
      instanceIds: { layout: 'independent-layout-1', game: 'independent-game-1', url: 'independent-url-1', next: 'independent-next-1' },
      plugins: { register: [GAME_PLUGIN, URL_PLUGIN] },
      codplay: { pauseOnDocumentHidden: false },
    },
  })
}

describe('Sighty plugin consumer integration', () => {
  let project: Sighty<PluginSceneKey, PluginSlotName> | undefined

  afterEach(() => {
    project?.runtime.destroy()
    project = undefined
    ports.splice(0)
    gameReactions.splice(0)
    document.body.replaceChildren()
  })

  it('keeps game-event and URL plugins independent when the game view exits', async () => {
    project = createIndependentPluginProject()
    await project.runtime.initialize()

    const gamePort = ports.find((port) => port.host.closest('#game-region') !== null)
    const urlPort = ports.find((port) => port.host.closest('#url-region') !== null)
    if (gamePort === undefined || urlPort === undefined) throw new Error('Both independent plugin ports must be mounted.')

    await project.runtime.dispatch({ name: 'plugin:load-url' })
    for (const name of ['score', 'time', 'success', 'failure']) gamePort.emit({ name })
    await vi.waitFor(() => expect(gameReactions).toEqual(['score', 'time', 'success', 'failure']))
    expect(urlPort.received).toContainEqual({ name: 'url:load', data: { href: 'https://example.test/course' } })

    await project.runtime.dispatch({ name: 'game:leave' })
    expect(project.runtime.getMountedSceneKey('main')).toBe('next')
    expect(project.runtime.getMountedSceneKey('url')).toBe('url')
    expect(gamePort.listenerCount()).toBe(0)
    expect(urlPort.listenerCount()).toBe(1)

    gamePort.emit({ name: 'score' })
    await project.runtime.dispatch({ name: 'plugin:load-url' })
    expect(gameReactions).toHaveLength(4)
    expect(urlPort.received).toHaveLength(2)
  })
})

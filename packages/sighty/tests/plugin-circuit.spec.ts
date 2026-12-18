/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'

import { Sighty, createPluginDefinition, createPluginScene } from '../src'
import type {
  SightyPluginMessage,
  SightyPluginPort,
  SightyScenarioDefinition,
} from '../src'
import type { SceneDoc } from 'codplay/scene/types'

type PluginSceneKey = 'layout' | 'menu' | 'next'
type PluginSlotName = 'main'

type ProbePluginPort = SightyPluginPort & Readonly<{
  host: HTMLElement
  persoId: string
  received: SightyPluginMessage[]
  emit: (message: SightyPluginMessage) => void
  listenerCount: () => number
  destroyed: () => boolean
}>

const probePorts: ProbePluginPort[] = []
const guardEvents: unknown[] = []
const PLUGIN_TYPE = 'sighty-plugin-probe'

const PLUGIN_DEFINITION = createPluginDefinition({
  type: PLUGIN_TYPE,
  interface: {
    receives: [{ name: 'plugin:receive' }],
    emits: [{ name: 'plugin:choose' }],
  },
  createPort: (host, _initial, persoId) => createProbePort(host, persoId),
})

/** Creates an observable provider port for the Sighty integration fixture. */
function createProbePort(host: HTMLElement, persoId: string): ProbePluginPort {
  const received: SightyPluginMessage[] = []
  const listeners = new Set<(message: SightyPluginMessage) => void>()
  let isDestroyed = false
  const port: ProbePluginPort = {
    host,
    persoId,
    received,
    receive: (message) => received.push(message),
    onEmit: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit: (message) => listeners.forEach((listener) => listener(message)),
    listenerCount: () => listeners.size,
    destroyed: () => isDestroyed,
    destroy: () => {
      isDestroyed = true
      listeners.clear()
    },
  }
  probePorts.push(port)
  return port
}

/** Creates the unchanged layout slot that hosts the menu plugin in its aside. */
function createPluginLayout(): SceneDoc<string> {
  return {
    id: 'plugin-layout',
    stories: {
      main: {
        id: 'main',
        persos: [
          {
            id: 'plugin-layout-frame',
            type: 'layout',
            initial: {
              move: '@root',
              markup: '<main id="plugin-layout-root"><aside id="plugin-menu-region" data-part="plugin:menu"></aside></main>',
            },
          },
          {
            id: 'plugin-menu-slot',
            name: 'main',
            type: 'slot',
            initial: { move: { target: 'plugin:menu' } },
          },
        ],
      },
    },
    listen: [],
    eventimes: [],
    tracks: {},
  }
}

/** Creates one ordinary scene used to check the existing Sighty-to-CodPlay path. */
function createPlainScene(sceneId: string, label: string): SceneDoc<string> {
  return {
    id: sceneId,
    stories: {
      main: {
        id: 'main',
        persos: [{
          id: `${sceneId}-content`,
          type: 'tag',
          initial: { tag: 'article', content: label, move: '@root' },
        }],
      },
    },
    listen: [],
    eventimes: [],
    tracks: {},
  }
}

/** Creates a runtime whose persistent menu slot selects the plugin scene. */
function createPluginProject(): Sighty<PluginSceneKey, PluginSlotName> {
  const scenario: SightyScenarioDefinition<PluginSceneKey, PluginSlotName> = {
    format: 'sighty',
    version: 2,
    id: 'sighty-plugin-circuit',
    views: [{
      id: 'layout-view',
      actions: {
        'plugin:send-to-plugin': {
          action: async ({ send }) => send('menu',
            { name: 'plugin:receive', data: { message: 'scenario-to-plugin' } },
            { scope: 'story', storyId: 'target-is-not-used' }),
        },
        'plugin:send-default-data': {
          action: async ({ send }) => send('menu',
            { name: 'sighty:data', data: { message: 'default-data-message' } },
            { scope: 'story', storyId: 'target-is-not-used' }),
        },
        'plugin:bad-name': {
          action: async ({ send }) => send('menu', { name: 'plugin:undeclared' }, { scope: 'story', storyId: 'main' }),
        },
        'plugin:bad-field': {
          action: async ({ send }) => send('menu', { name: 'plugin:receive', startAt: 12 }, { scope: 'story', storyId: 'main' }),
        },
        'plugin:reset-menu': { reset: ['menu'] },
        'plugin:missing-key': {
          action: async ({ send }) => send('missing' as PluginSceneKey, { name: 'plugin:receive' }, { scope: 'story', storyId: 'main' }),
        },
        'plugin:send-to-scene': {
          action: async ({ send }) => send('layout', {
            name: 'plugin:scene-event',
            visibility: 'public',
            data: { message: 'existing-scene-path' },
          }, { scope: 'story', storyId: 'main' }),
        },
      },
      view: {
        scene: 'layout',
        slots: {
          main: [
            {
              id: 'menu-view',
              actions: { 'plugin:choose': { go: { path: 'layout-view/main/next' } } },
              view: {
                scene: 'menu',
              },
            },
            {
              id: 'next',
              accessBy: ({ event }) => {
                guardEvents.push(event?.data)
                return isRecord(event?.data) && event.data.allowed === true
              },
              view: { scene: 'next' },
            },
          ],
        },
      },
    }],
    scenes: {
      layout: createPluginLayout(),
      menu: {
        sceneDoc: createPluginScene({ sceneId: 'summary-menu-scene', type: PLUGIN_TYPE, initial: { role: 'menu' } }),
        onReset: () => ({ name: 'plugin:receive', data: { message: 'scene-reset' } }),
      },
      next: createPlainScene('plugin-next', 'Next page'),
    },
  }
  const root = document.body.appendChild(document.createElement('div'))
  return new Sighty({
    scenario,
    runtime: {
      root,
      instanceIds: { layout: 'plugin-layout-1', menu: 'plugin-menu-1', next: 'plugin-next-1' },
      plugins: { register: [PLUGIN_DEFINITION] },
      codplay: { pauseOnDocumentHidden: false },
    },
  })
}

/** Creates two plugin scene keys that illegally reuse the same authored perso id. */
function createDuplicatePluginProject(): Sighty<PluginSceneKey, PluginSlotName> {
  const first = createPluginScene({ sceneId: 'duplicate-person-id', type: PLUGIN_TYPE, initial: {} })
  const second = {
    ...createPluginScene({ sceneId: 'duplicate-person-id', type: PLUGIN_TYPE, initial: {} }),
    id: 'duplicate-plugin-scene',
  }
  return new Sighty({
    scenario: {
      format: 'sighty',
      version: 2,
      id: 'sighty-duplicate-plugin-person',
      views: [{
        id: 'layout-view',
        view: {
          scene: 'layout',
          slots: { main: [
            { id: 'menu-view', view: { scene: 'menu' } },
            { id: 'next-view', view: { scene: 'next' } },
          ] },
        },
      }],
      scenes: { layout: createPluginLayout(), menu: first, next: second },
    },
    runtime: {
      root: document.body.appendChild(document.createElement('div')),
      instanceIds: { layout: 'duplicate-layout-1', menu: 'duplicate-menu-1', next: 'duplicate-next-1' },
      plugins: { register: [PLUGIN_DEFINITION] },
      codplay: { pauseOnDocumentHidden: false },
    },
  })
}

/** Tells a narrowed event payload whether it is an object record. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

describe('Sighty plugin runtime circuit', () => {
  let project: Sighty<PluginSceneKey, PluginSlotName> | undefined

  afterEach(() => {
    project?.runtime.destroy()
    project = undefined
    probePorts.splice(0)
    guardEvents.splice(0)
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })

  it('keeps the plugin host in the selected slot through reset, play, seek, resize, and teardown', async () => {
    project = createPluginProject()

    await project.runtime.initialize()

    const port = probePorts[0]
    if (port === undefined) throw new Error('The plugin port was not registered during initialize().')
    const root = port.host
    const instance = project.runtime.getInstance('menu')
    if (instance === undefined) throw new Error('The menu plugin scene is not mounted.')
    expect(root.isConnected).toBe(true)
    expect(root.closest('#plugin-menu-region')).not.toBeNull()
    expect(port.persoId).toBeTruthy()

    await project.runtime.dispatch({ name: 'plugin:send-to-plugin' })
    await project.runtime.dispatch({ name: 'plugin:reset-menu' })
    await project.runtime.reset()
    await project.runtime.play('menu')
    await instance.telco.seek(0)
    window.dispatchEvent(new Event('resize'))

    expect(port.received).toContainEqual({ name: 'plugin:receive', data: { message: 'scenario-to-plugin' } })
    expect(port.received).toContainEqual({ name: 'plugin:receive', data: { message: 'scene-reset' } })
    expect(port.host).toBe(root)
    expect(root.isConnected).toBe(true)
    expect(root.closest('#plugin-menu-region')).not.toBeNull()
    expect(port.destroyed()).toBe(false)

    project.runtime.destroy()
    project = undefined

    expect(port.destroyed()).toBe(true)
    expect(root.isConnected).toBe(false)
  })

  it('sends to the newest plugin port while replacing a scene that reuses its perso id', async () => {
    project = createPluginProject()
    await project.runtime.initialize()
    const previousPort = probePorts[0]
    if (previousPort === undefined) throw new Error('The initial plugin port was not registered.')

    await project.runtime.mutate({
      kind: 'replace-scene',
      sceneKey: 'menu',
      source: createPluginScene({ sceneId: 'summary-menu-scene', type: PLUGIN_TYPE, initial: { role: 'replacement' } }),
    })

    const replacementPort = probePorts.at(-1)
    if (replacementPort === undefined || replacementPort === previousPort) {
      throw new Error('The replacement scene did not register a new plugin port.')
    }
    await project.runtime.dispatch({ name: 'plugin:send-to-plugin' })

    expect(replacementPort.received).toContainEqual({ name: 'plugin:receive', data: { message: 'scenario-to-plugin' } })
    expect(previousPort.received).toEqual([])
    expect(previousPort.destroyed()).toBe(true)
  })

  it('addresses a plugin by its scene key and leaves ordinary scene sends unchanged', async () => {
    project = createPluginProject()
    await project.runtime.initialize()
    const port = probePorts[0]
    if (port === undefined) throw new Error('The plugin port was not registered.')
    const events: Array<{ name: string; sourceSceneKey?: string; data?: unknown }> = []
    project.runtime.events.onEvent((event) => events.push(event))
    const layout = project.runtime.getInstance('layout')
    if (layout === undefined) throw new Error('The layout scene is not mounted.')
    const emit = vi.spyOn(layout.events, 'emit')

    await project.runtime.dispatch({ name: 'plugin:send-to-plugin' })
    await project.runtime.dispatch({ name: 'plugin:send-default-data' })
    await project.runtime.dispatch({ name: 'plugin:send-to-scene' })

    expect(port.received).toContainEqual({ name: 'plugin:receive', data: { message: 'scenario-to-plugin' } })
    expect(port.received).toContainEqual({ name: 'sighty:data', data: { message: 'default-data-message' } })
    expect(emit).toHaveBeenCalledWith(
      { name: 'plugin:scene-event', visibility: 'public', data: { message: 'existing-scene-path' } },
      { scope: 'story', storyId: 'main' },
    )

    await expect(project.runtime.dispatch({ name: 'plugin:bad-name' }))
      .rejects.toThrow('does not receive message plugin:undeclared')
    await expect(project.runtime.dispatch({ name: 'plugin:bad-field' }))
      .rejects.toThrow('accepts only name and data')
    await expect(project.runtime.dispatch({ name: 'plugin:missing-key' }))
      .rejects.toThrow("La scène Sighty missing n'est pas active dans la composition.")
  })

  it('publishes emitted messages without a clock, routes them through guards, and closes their binding', async () => {
    project = createPluginProject()
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await project.runtime.initialize()
    const port = probePorts[0]
    if (port === undefined) throw new Error('The plugin port was not registered.')
    const events: Array<{ name: string; sourceSceneKey?: string; timeMs?: number; data?: unknown }> = []
    project.runtime.events.onEvent((event) => events.push(event))

    port.emit({ name: 'plugin:choose', data: { allowed: false } })
    await vi.waitFor(() => expect(guardEvents).toHaveLength(1))
    expect(project.runtime.getMountedSceneKey('main')).toBe('menu')
    expect(events[0]).toMatchObject({ name: 'plugin:choose', sourceSceneKey: 'menu' })
    expect(events[0]).not.toHaveProperty('timeMs')
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('SIGHTY_ACCESS_DENIED'))
    warning.mockClear()

    port.emit({ name: 'plugin:choose', data: { allowed: true } })
    await vi.waitFor(() => expect(project?.runtime.getMountedSceneKey('main')).toBe('next'))
    expect(guardEvents).toHaveLength(2)
    expect(events[1]).toMatchObject({ name: 'plugin:choose', sourceSceneKey: 'menu' })
    expect(events[1]).not.toHaveProperty('timeMs')
    expect(port.destroyed()).toBe(false)
    expect(port.listenerCount()).toBe(0)

    port.emit({ name: 'plugin:choose', data: { allowed: true } })
    expect(events).toHaveLength(2)
    expect(warning).not.toHaveBeenCalled()

    project.runtime.destroy()
    project = undefined
    expect(port.destroyed()).toBe(true)
  })

  it('warns and drops plugin messages outside the declared emits interface', async () => {
    project = createPluginProject()
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await project.runtime.initialize()
    const port = probePorts[0]
    if (port === undefined) throw new Error('The plugin port was not registered.')
    const events: string[] = []
    project.runtime.events.onEvent((event) => events.push(event.name))

    port.emit({ name: 'plugin:undeclared-output' })

    expect(events).toEqual([])
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('SIGHTY_PLUGIN_EVENT_NOT_DECLARED'))
  })

  it('rejects a plugin perso id shared by two scene keys', async () => {
    project = createDuplicatePluginProject()

    await expect(project.runtime.initialize()).rejects.toThrow('is declared by both menu and next')
  })
})

/** @vitest-environment jsdom */

import { describe, expect, it, vi } from 'vitest'

import { TagComponent } from 'codplay'
import { createPluginComponents, createPluginDefinition, createPluginScene } from '../src'
import { DEFAULT_SIGHTY_PLUGIN_DATA_MESSAGE, resolvePluginMessageConfiguration } from '../src/plugins/plugin-config'
import type { SightyPluginMessage, SightyPluginPort } from '../src'
import { prepareSightyPlugins } from '../src/plugins/plugin-engine'
import { PluginPortRegistry } from '../src/plugins/plugin-port-registry'

/** Creates a no-op plugin definition for factory and engine composition tests. */
function createDefinition(type = 'test-plugin') {
  return createPluginDefinition({
    type,
    interface: { receives: [{ name: 'plugin:receive' }], emits: [{ prefix: 'plugin:emit:' }] },
    createPort: () => createPort().port,
  })
}

/** Creates a observable plugin port with independent message and subscription state. */
function createPort() {
  const received: SightyPluginMessage[] = []
  const listeners = new Set<(message: SightyPluginMessage) => void>()
  const port: SightyPluginPort = {
    receive: (message) => received.push(message),
    onEmit: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    destroy: () => listeners.clear(),
  }
  return {
    port,
    received,
    emit: (message: SightyPluginMessage) => listeners.forEach((listener) => listener(message)),
    listenerCount: () => listeners.size,
  }
}

describe('Sighty plugin scene and port helpers', () => {
  it('uses the default namespaced data message and allows a configured name', () => {
    expect(resolvePluginMessageConfiguration(undefined).dataMessage).toBe(DEFAULT_SIGHTY_PLUGIN_DATA_MESSAGE)
    expect(resolvePluginMessageConfiguration({ dataMessage: 'elce:menu:state' }).dataMessage).toBe('elce:menu:state')
  })

  it('creates a minimal direct scene with a stable plugin perso id', () => {
    const input = { sceneId: 'menu / résumé', type: 'test-plugin', initial: { label: 'Sommaire' } }
    const scene = createPluginScene(input)
    const story = scene.stories.main
    const perso = story?.persos[0]

    expect(scene.id).toBe(input.sceneId)
    expect(story?.id).toBe('main')
    expect(story?.initial?.move).toBe('@root')
    expect(story?.persos).toHaveLength(1)
    expect(perso?.id).toMatch(/^sighty-plugin-[a-f0-9-]+$/)
    expect(perso?.id).toBe(createPluginScene(input).stories.main?.persos[0]?.id)
    expect(perso?.type).toBe(input.type)
    expect(perso?.initial).toEqual({ label: input.initial.label, move: '@root' })
    expect(scene.listen).toEqual([])
    expect(scene.eventimes).toEqual([])
    expect(scene.tracks).toEqual({})
  })

  it('rejects invalid scene ids, plugin types, and non-serializable initial data', () => {
    expect(() => createPluginScene({ sceneId: ' ', type: 'test-plugin', initial: {} })).toThrow('sceneId')
    expect(() => createPluginScene({ sceneId: 'menu', type: '', initial: {} })).toThrow('component type')
    expect(() => createPluginScene({ sceneId: 'menu', type: 'test-plugin', initial: { callback: () => undefined } }))
      .toThrow('serializable plain values')
    expect(() => createPluginScene({ sceneId: 'menu', type: 'test-plugin', initial: { element: document.createElement('div') } }))
      .toThrow('serializable plain values')
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(() => createPluginScene({ sceneId: 'menu', type: 'test-plugin', initial: cyclic }))
      .toThrow('serializable plain values')
  })

  it('validates plugin names, interfaces, and duplicate declarations', () => {
    expect(() => createPluginDefinition({
      ...createDefinition(),
      type: ' ',
    })).toThrow('type')
    expect(() => createPluginDefinition({
      ...createDefinition(),
      interface: { receives: [{ name: 'same' }, { name: 'same' }], emits: [] },
    })).toThrow('repeats')
    expect(() => createPluginDefinition({
      ...createDefinition(),
      interface: { receives: [{ prefix: '' }], emits: [] },
    })).toThrow('non-empty')
    expect(() => createPluginDefinition({
      ...createDefinition(),
      interface: { receives: [{ name: 'bad', prefix: 'bad' } as never], emits: [] },
    })).toThrow('exactly one')
  })

  it('derives compile-only component definitions and applies explicit registration overrides', () => {
    const plugin = createDefinition('site-widget')
    const compileOnly = createPluginComponents([plugin])[0]
    const existing = {
      type: 'site-widget',
      component: TagComponent,
      modules: ['replace-text'],
      validateInitial: () => undefined,
    }
    const prepared = prepareSightyPlugins({ engine: { components: { register: [existing] } } }, { register: [plugin] })

    expect(compileOnly?.type).toBe('site-widget')
    expect(prepared.codplay?.engine?.components?.register).toEqual([existing])
    expect(prepared.codplay?.engine?.components?.override?.map(({ type }) => type)).toEqual(['site-widget'])
  })

  it('rejects accidental duplicate plugin types and accepts explicit overrides', () => {
    const original = createDefinition('site-widget')
    const replacement = createDefinition('site-widget')
    expect(() => prepareSightyPlugins(undefined, { register: [original, replacement] })).toThrow('more than once')
    expect(prepareSightyPlugins(undefined, { register: [original], override: [replacement] }).definitions).toEqual([replacement])
    expect(() => prepareSightyPlugins(undefined, { override: [replacement, replacement] })).toThrow('overridden more than once')
  })

  it('queues inbound messages, follows the newest port, and removes only the destroyed occurrence', () => {
    const registry = new PluginPortRegistry()
    const first = createPort()
    const second = createPort()
    const observed: string[] = []
    registry.receive('plugin-perso', { name: 'plugin:queued:first' })
    registry.receive('plugin-perso', { name: 'plugin:queued:second' })
    const unsubscribe = registry.subscribe('plugin-perso', (message) => observed.push(message.name))
    const unregisterFirst = registry.register('plugin-perso', first.port)

    expect(first.received.map(({ name }) => name)).toEqual(['plugin:queued:first', 'plugin:queued:second'])
    expect(first.listenerCount()).toBe(1)
    first.emit({ name: 'plugin:emit:first' })
    const unregisterSecond = registry.register('plugin-perso', second.port)

    expect(first.listenerCount()).toBe(0)
    expect(second.listenerCount()).toBe(1)
    registry.receive('plugin-perso', { name: 'plugin:latest' })
    second.emit({ name: 'plugin:emit:second' })
    expect(second.received.map(({ name }) => name)).toEqual(['plugin:latest'])
    expect(observed).toEqual(['plugin:emit:first', 'plugin:emit:second'])

    unregisterSecond()
    expect(first.listenerCount()).toBe(1)
    first.emit({ name: 'plugin:emit:restored' })
    expect(observed.at(-1)).toBe('plugin:emit:restored')
    unregisterFirst()
    expect(first.listenerCount()).toBe(0)
    unsubscribe()
    registry.clear()
  })

  it('drops subscribers on registry clear', () => {
    const registry = new PluginPortRegistry()
    const port = createPort()
    const listener = vi.fn()
    registry.register('plugin-perso', port.port)
    registry.subscribe('plugin-perso', listener)

    registry.clear()
    port.emit({ name: 'plugin:emit:after-clear' })

    expect(port.listenerCount()).toBe(0)
    expect(listener).not.toHaveBeenCalled()
  })
})

import { describe, expect, it } from 'vitest'
import { deriveSceneInstanceId, SceneRegistry, type SceneEntry } from '../src/runtime/scene-registry'
import type { SightyRuntimeBuild } from '../src/runtime/types'

/** Creates a registry whose derived identifiers follow the production formula. */
function createRegistry(instanceIds: Readonly<Record<string, string>> = {}): SceneRegistry<string> {
  return new SceneRegistry<string>(instanceIds, (sceneKey) => deriveSceneInstanceId('scenario', sceneKey))
}

/** Creates an entry that retains the given addresses; its build is never read by the registry. */
function entry(
  sceneKey: string,
  resourceAddresses: readonly string[],
  version = 1,
  prepared = true,
): SceneEntry<string> {
  return {
    sceneKey,
    version,
    origin: 'direct',
    prepared,
    build: {} as SightyRuntimeBuild,
    styleSheet: '',
    onReset: undefined,
    resourceAddresses,
    packageStyleSlot: undefined,
    packageResourceAddresses: [],
  }
}

describe('SceneRegistry', () => {
  it('reports an address as introduced by its first entry and freed by its last', () => {
    const registry = createRegistry()

    expect(registry.put(entry('a', ['shared.png', 'a.png']))).toEqual({
      introduced: ['shared.png', 'a.png'],
      freed: [],
    })
    expect(registry.put(entry('b', ['shared.png', 'b.png']))).toEqual({
      introduced: ['b.png'],
      freed: [],
    })

    expect(registry.remove('a')).toEqual(['a.png'])
    expect([...registry.addresses()].sort()).toEqual(['b.png', 'shared.png'])
    expect([...registry.remove('b')].sort()).toEqual(['b.png', 'shared.png'])
    expect(registry.addresses()).toEqual([])
  })

  it('frees only the addresses a replacing entry no longer retains', () => {
    const registry = createRegistry()
    registry.put(entry('a', ['kept.png', 'old.png']))

    const change = registry.put(entry('a', ['kept.png', 'new.png'], 2))

    expect(change).toEqual({ introduced: ['new.png'], freed: ['old.png'] })
    expect(registry.get('a')?.version).toBe(2)
    expect([...registry.addresses()].sort()).toEqual(['kept.png', 'new.png'])
  })

  it('removes an unknown scene without touching the count', () => {
    const registry = createRegistry()
    registry.put(entry('a', ['a.png']))

    expect(registry.remove('missing')).toEqual([])
    expect(registry.addresses()).toEqual(['a.png'])
  })

  it('restores the entries and the count it captured', () => {
    const registry = createRegistry()
    registry.put(entry('a', ['a.png']))
    const snapshot = registry.capture()

    registry.put(entry('b', ['b.png']))
    registry.remove('a')
    registry.restore(snapshot)

    expect(registry.keys()).toEqual(['a'])
    expect(registry.addresses()).toEqual(['a.png'])
    expect(registry.remove('a')).toEqual(['a.png'])
  })

  it('clears every entry and returns every retained address', () => {
    const registry = createRegistry({ a: 'instance-a' })
    registry.put(entry('a', ['a.png']))
    registry.put(entry('b', ['a.png', 'b.png']))

    expect([...registry.clear()].sort()).toEqual(['a.png', 'b.png'])
    expect(registry.keys()).toEqual([])
    expect(registry.instanceIdFor('a')).toBe('instance-a')
  })

  it('retains no address for an unprepared entry, and counts it once it is prepared', () => {
    const registry = createRegistry()

    expect(registry.put(entry('a', ['a.png'], 1, false))).toEqual({ introduced: [], freed: [] })
    expect(registry.addresses()).toEqual([])
    expect(registry.isRetained('a.png')).toBe(false)

    expect(registry.put(entry('a', ['a.png'], 1, true))).toEqual({ introduced: ['a.png'], freed: [] })
    expect(registry.isRetained('a.png')).toBe(true)
    expect(registry.put(entry('a', ['a.png'], 1, false)).freed).toEqual(['a.png'])
  })

  it('frees nothing when an unprepared entry is removed', () => {
    const registry = createRegistry()
    registry.put(entry('a', ['a.png'], 1, false))

    expect(registry.remove('a')).toEqual([])
    expect(registry.has('a')).toBe(false)
  })

  it('keeps the identifier given at creation and derives one for a scene added later', () => {
    const registry = createRegistry({ declared: 'instance-declared' })

    expect(registry.assignInstanceId('declared')).toBe('instance-declared')
    expect(registry.instanceIdFor('added')).toBeUndefined()
    expect(registry.assignInstanceId('added')).toBe(deriveSceneInstanceId('scenario', 'added'))
    expect(registry.instanceIdFor('added')).toBe(deriveSceneInstanceId('scenario', 'added'))
  })
})

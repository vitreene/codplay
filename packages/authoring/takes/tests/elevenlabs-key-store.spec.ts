import { describe, expect, it } from 'vitest'
import { ElevenLabsKeyStore } from '../src'

/** A storage that keeps its items in memory, like the browser's. */
function memoryStorage(): Storage {
  const items = new Map<string, string>()
  return {
    get length() { return items.size },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => { items.delete(key) },
    setItem: (key, value) => { items.set(key, value) },
  }
}

/** A storage the browser refuses to use (private mode, quota). */
function refusingStorage(): Storage {
  const refuse = (): never => { throw new Error('refused') }
  return { length: 0, clear: refuse, getItem: refuse, key: refuse, removeItem: refuse, setItem: refuse }
}

describe('ElevenLabsKeyStore', () => {
  it('remembers a trimmed key, gives it back to another store, then forgets it', () => {
    const storage = memoryStorage()
    expect(new ElevenLabsKeyStore(storage).remember('  secret ')).toBe(true)
    expect(new ElevenLabsKeyStore(storage).load()).toBe('secret')
    expect(new ElevenLabsKeyStore(storage).clear()).toBe(true)
    expect(new ElevenLabsKeyStore(storage).load()).toBeNull()
  })

  it('does not remember an empty key', () => {
    const storage = memoryStorage()
    expect(new ElevenLabsKeyStore(storage).remember('   ')).toBe(false)
    expect(storage.length).toBe(0)
  })

  it('keeps the storage key it had in audio-capture', () => {
    const storage = memoryStorage()
    new ElevenLabsKeyStore(storage).remember('secret')
    expect(storage.getItem('codplay.audio-capture.elevenlabs.api-key.v1')).toBe('secret')
  })

  it.each([
    ['without storage', null],
    ['with a storage the browser refuses', refusingStorage()],
  ])('reports nothing and writes nothing %s', (_name, storage) => {
    const store = new ElevenLabsKeyStore(storage)
    expect(store.load()).toBeNull()
    expect(store.remember('secret')).toBe(false)
    expect(store.clear()).toBe(false)
  })
})

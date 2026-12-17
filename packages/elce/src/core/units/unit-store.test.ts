import { describe, expect, it } from 'vitest'
import { UnitStore } from './unit-store'
import { unitIdOf, unitKey, unitKindOf } from './unit-key'
import type { UnitDefinition } from './unit-types'

const pageDefinition: UnitDefinition<{ readonly title: string }> = {
  kind: 'page',
  validate(value, key) {
    if (value.title === '') throw new Error(`Titre vide : ${key}`)
  },
}
const documentDefinition: UnitDefinition<{ readonly name: string }> = { kind: 'document', validate() {} }

function makeStore(): UnitStore {
  const store = new UnitStore([pageDefinition as UnitDefinition, documentDefinition as UnitDefinition])
  store.transact((transaction) => {
    transaction.write('document', { name: 'Doc' })
    transaction.write('page:a', { title: 'A' })
    transaction.write('page:b', { title: 'B' })
  })
  return store
}

describe('unit keys', () => {
  it('builds and splits keys', () => {
    expect(unitKey('page', 'p1')).toBe('page:p1')
    expect(unitKey('catalog')).toBe('catalog')
    expect(unitKindOf('page:p1')).toBe('page')
    expect(unitKindOf('catalog')).toBe('catalog')
    expect(unitIdOf('page:p:1')).toBe('p:1')
    expect(unitIdOf('catalog')).toBeUndefined()
  })
})

describe('UnitStore', () => {
  it('lists the units of a kind in creation order and reads them directly', () => {
    const store = makeStore()
    expect(store.keysOfKind('page')).toEqual(['page:a', 'page:b'])
    expect(store.read('page:b')).toEqual({ title: 'B' })
    expect(store.read('page:zzz')).toBeUndefined()
  })

  it('produces a batch holding only the units that really changed, with their values before and after', () => {
    const store = makeStore()
    const before = store.read('page:a')
    const { batch } = store.transact((transaction) => {
      transaction.write('page:a', { title: 'A2' })
      transaction.write('page:b', transaction.read('page:b'))
      transaction.write('page:c', { title: 'C' })
    })
    expect(batch.changes).toEqual([
      { key: 'page:a', before, after: { title: 'A2' } },
      { key: 'page:c', before: undefined, after: { title: 'C' } },
    ])
  })

  it('gives a new version to changed units only', () => {
    const store = makeStore()
    const versionA = store.version('page:a')
    const versionB = store.version('page:b')
    store.transact((transaction) => transaction.write('page:a', { title: 'A2' }))
    expect(store.version('page:a')).toBeGreaterThan(versionA)
    expect(store.version('page:b')).toBe(versionB)
  })

  it('never reuses a version after a unit is removed then created again', () => {
    const store = makeStore()
    const seen = store.version('page:a')
    store.transact((transaction) => transaction.remove('page:a'))
    expect(store.version('page:a')).toBe(0)
    store.transact((transaction) => transaction.write('page:a', { title: 'A' }))
    expect(store.version('page:a')).toBeGreaterThan(seen)
  })

  it('counts a transaction that only removes a unit as a change of the store', () => {
    const store = makeStore()
    const revision = store.currentRevision
    store.transact((transaction) => transaction.remove('page:b'))
    expect(store.currentRevision).toBeGreaterThan(revision)
    expect(store.keysOfKind('page')).toEqual(['page:a'])
  })

  it('rolls back every write when the work throws', () => {
    const store = makeStore()
    const versionA = store.version('page:a')
    expect(() => store.transact((transaction) => {
      transaction.write('page:a', { title: 'A2' })
      transaction.write('page:c', { title: 'C' })
      transaction.remove('page:b')
      throw new Error('boom')
    })).toThrow('boom')
    expect(store.read('page:a')).toEqual({ title: 'A' })
    expect(store.has('page:c')).toBe(false)
    expect(store.read('page:b')).toEqual({ title: 'B' })
    expect(store.version('page:a')).toBe(versionA)
    expect(store.keysOfKind('page')).toEqual(['page:a', 'page:b'])
  })

  it('refuses a value its kind rejects, and an unknown kind, and leaves the store untouched', () => {
    const store = makeStore()
    expect(() => store.transact((transaction) => transaction.write('page:a', { title: '' }))).toThrow('Titre vide : page:a')
    expect(() => store.transact((transaction) => transaction.write('bdc:x', {}))).toThrow('Type d\'unité inconnu')
    expect(store.read('page:a')).toEqual({ title: 'A' })
  })

  it('reverts and replays a batch, each producing a batch over the same keys', () => {
    const store = makeStore()
    const { batch } = store.transact((transaction) => {
      transaction.write('page:a', { title: 'A2' })
      transaction.write('page:c', { title: 'C' })
      transaction.remove('page:b')
    })
    const reverted = store.revert(batch)
    expect(reverted.changes.map((change) => change.key).sort()).toEqual(['page:a', 'page:b', 'page:c'])
    expect(store.read('page:a')).toEqual({ title: 'A' })
    expect(store.read('page:b')).toEqual({ title: 'B' })
    expect(store.has('page:c')).toBe(false)
    const replayed = store.replay(batch)
    expect(replayed.changes.map((change) => change.key).sort()).toEqual(['page:a', 'page:b', 'page:c'])
    expect(store.read('page:a')).toEqual({ title: 'A2' })
    expect(store.has('page:b')).toBe(false)
    expect(store.read('page:c')).toEqual({ title: 'C' })
  })

  it('counts the units a gesture reads and writes, however many units the store holds', () => {
    const store = makeStore()
    for (let index = 0; index < 1500; index += 1) store.transact((transaction) => transaction.write(`page:p${index}`, { title: 'P' }))
    const before = store.counters
    store.transact((transaction) => {
      const page = transaction.read('page:p700') as { title: string }
      transaction.write('page:p700', { title: `${page.title}!` })
    })
    const after = store.counters
    expect(after.unitsRead - before.unitsRead).toBe(1)
    expect(after.unitsWritten - before.unitsWritten).toBe(1)
  })
})

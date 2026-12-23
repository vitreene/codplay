import { describe, expect, it } from 'vitest'
import { LazyUnitReader } from './lazy-unit-reader'
import type { UnitSource } from './lazy-unit-reader'
import { UnitRuleSet } from './unit-rules'
import type { UnitRule } from './unit-rules'
import type { ChangeBatch, UnitKey } from './unit-types'

/** A source that keeps units in memory and records what was asked of it. */
function memorySource(units: Record<UnitKey, unknown>) {
  const loads: UnitKey[] = []
  const lists: string[] = []
  const source: UnitSource = {
    load: async (keys) => {
      loads.push(...keys)
      return new Map(keys.filter((key) => key in units).map((key) => [key, units[key]]))
    },
    keysOfKind: async (kind) => {
      lists.push(kind)
      return Object.keys(units).filter((key) => key.startsWith(`${kind}:`))
    },
  }
  return { source, loads, lists }
}

describe('LazyUnitReader', () => {
  it('loads only the units a read asks for and reads the batch as already applied', async () => {
    const { source, loads } = memorySource({ 'page:a': { id: 'a' }, 'page:b': { id: 'b' }, 'page:c': { id: 'c' } })
    const batch: ChangeBatch = { changes: [{ key: 'page:a', before: { id: 'a' }, after: { id: 'a', name: 'new' } }] }
    const reader = new LazyUnitReader(source, batch)

    const result = await reader.run((units) => [units.read('page:a'), units.read('page:b')])

    expect(result).toEqual([{ id: 'a', name: 'new' }, { id: 'b' }])
    expect(loads).toEqual(['page:b'])
  })

  it('lists a kind with the batch creations and removals applied', async () => {
    const { source, lists } = memorySource({ 'chapter:one': {}, 'chapter:two': {} })
    const batch: ChangeBatch = { changes: [
      { key: 'chapter:two', before: {}, after: undefined },
      { key: 'chapter:three', before: undefined, after: {} },
    ] }
    const reader = new LazyUnitReader(source, batch)

    const keys = await reader.run((units) => units.keysOfKind('chapter'))

    expect(keys).toEqual(['chapter:one', 'chapter:three'])
    expect(lists).toEqual(['chapter'])
  })

  it('reports an absent unit as absent and loads it once', async () => {
    const { source, loads } = memorySource({})
    const reader = new LazyUnitReader(source, { changes: [] })

    const result = await reader.run((units) => [units.has('page:x'), units.read('page:x'), units.has('page:x')])

    expect(result).toEqual([false, undefined, false])
    expect(loads).toEqual(['page:x'])
  })

  it('lets the rules run on it and lets their failure through', async () => {
    const { source, loads } = memorySource({ 'page:p': { bdcIds: ['b1'] }, 'bdc:b1': { id: 'b1' }, 'bdc:other': { id: 'other' } })
    const rule: UnitRule = {
      name: 'page-bdcs-exist',
      triggers: ['page'],
      check(reader, changes) {
        for (const change of changes) {
          for (const id of (change.after as { bdcIds: string[] }).bdcIds) {
            if (!reader.has(`bdc:${id}`)) throw new Error(`BDC absent : ${id}`)
          }
        }
      },
    }
    const rules = new UnitRuleSet([rule])
    const good: ChangeBatch = { changes: [{ key: 'page:p', before: { bdcIds: [] }, after: { bdcIds: ['b1'] } }] }
    const bad: ChangeBatch = { changes: [{ key: 'page:p', before: { bdcIds: [] }, after: { bdcIds: ['b1', 'missing'] } }] }

    await new LazyUnitReader(source, good).run((reader) => rules.evaluate(reader, good))
    await expect(new LazyUnitReader(source, bad).run((reader) => rules.evaluate(reader, bad))).rejects.toThrow('BDC absent : missing')
    expect(loads).not.toContain('bdc:other')
  })
})

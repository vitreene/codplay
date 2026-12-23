import { describe, expect, it } from 'vitest'
import { UnitRuleSet } from './unit-rules'
import type { UnitRule } from './unit-rules'
import { UnitStore } from './unit-store'
import type { UnitDefinition } from './unit-types'

const anyKind = (kind: string): UnitDefinition => ({ kind, validate() {} })

/** Builds a store whose transactions run the rules inside, as a command does. */
function writeWithRules(store: UnitStore, rules: UnitRuleSet, work: (write: (key: string, value: unknown) => void) => void) {
  return store.transact((transaction) => {
    work((key, value) => transaction.write(key, value))
    rules.evaluate(transaction, transaction.toBatch())
  })
}

describe('UnitRuleSet', () => {
  const pageHasTitle: UnitRule = {
    name: 'page-has-title',
    triggers: ['page'],
    check(_reader, changes) {
      for (const change of changes) if (change.after !== undefined && (change.after as { title: string }).title === '') throw new Error('Titre vide')
    },
  }

  it('runs a rule only when a unit of its kinds changed, and counts the checks', () => {
    const store = new UnitStore([anyKind('page'), anyKind('document')])
    const rules = new UnitRuleSet([pageHasTitle])
    writeWithRules(store, rules, (write) => write('document', { name: 'Doc' }))
    expect(rules.evaluatedCount).toBe(0)
    writeWithRules(store, rules, (write) => write('page:a', { title: 'A' }))
    expect(rules.evaluatedCount).toBe(1)
  })

  it('cancels the writes of a transaction whose rule fails', () => {
    const store = new UnitStore([anyKind('page')])
    const rules = new UnitRuleSet([pageHasTitle])
    writeWithRules(store, rules, (write) => write('page:a', { title: 'A' }))
    expect(() => writeWithRules(store, rules, (write) => { write('page:a', { title: '' }); write('page:b', { title: 'B' }) })).toThrow('Titre vide')
    expect(store.read('page:a')).toEqual({ title: 'A' })
    expect(store.has('page:b')).toBe(false)
  })

  it('hands the rule the values before and after, so it can skip an unchanged part', () => {
    const seen: unknown[] = []
    const store = new UnitStore([anyKind('document')])
    const rules = new UnitRuleSet([{ name: 'spy', triggers: ['document'], check: (_reader, changes) => { seen.push(...changes) } }])
    writeWithRules(store, rules, (write) => write('document', { name: 'A' }))
    writeWithRules(store, rules, (write) => write('document', { name: 'B' }))
    expect(seen).toEqual([
      { key: 'document', before: undefined, after: { name: 'A' } },
      { key: 'document', before: { name: 'A' }, after: { name: 'B' } },
    ])
  })
})

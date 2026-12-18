import { describe, expect, it } from 'vitest'
import { UnitStore } from './unit-store'
import type { ChangeBatch } from './unit-types'
import { ControllerUnitChangeSource } from './controller-unit-change-source'

const definitions = [{ kind: 'bdc', validate: () => undefined }]

/** Builds a controller double holding a replaceable unit store and notifying its listeners. */
function createController() {
  let store = new UnitStore(definitions)
  const listeners = new Set<() => void>()
  return {
    controller: {
      getSnapshot: () => ({ context: { units: { units: store } } }),
      subscribe: (listener: () => void) => {
        listeners.add(listener)
        return { unsubscribe: () => listeners.delete(listener) }
      },
    },
    current: () => store,
    replaceStore() {
      store = new UnitStore(definitions)
      listeners.forEach((listener) => listener())
    },
    listenerCount: () => listeners.size,
  }
}

describe('ControllerUnitChangeSource', () => {
  it('reports the batch of each commit, and null once the controller replaced its store', () => {
    const fixture = createController()
    const reported: (ChangeBatch | null)[] = []
    const stop = new ControllerUnitChangeSource(fixture.controller).subscribe((batch) => reported.push(batch))

    fixture.current().transact((transaction) => transaction.write('bdc:b1', { id: 'b1' }))
    fixture.replaceStore()
    fixture.current().transact((transaction) => transaction.write('bdc:b2', { id: 'b2' }))

    expect(reported.map((batch) => batch?.changes.map((change) => change.key) ?? null)).toEqual([['bdc:b1'], null, ['bdc:b2']])
    stop()
  })

  it('stops reporting and releases the controller subscription', () => {
    const fixture = createController()
    const reported: (ChangeBatch | null)[] = []
    const stop = new ControllerUnitChangeSource(fixture.controller).subscribe((batch) => reported.push(batch))

    stop()
    fixture.current().transact((transaction) => transaction.write('bdc:b1', { id: 'b1' }))

    expect(reported).toEqual([])
    expect(fixture.listenerCount()).toBe(0)
  })
})

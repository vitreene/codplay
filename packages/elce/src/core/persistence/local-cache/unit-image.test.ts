import { describe, expect, it } from 'vitest'
import { UnitStore } from '../../units/unit-store'
import type { ChangeBatch } from '../../units/unit-types'
import { UnitImage, journalChangesOf } from './unit-image'

const DEFINITIONS = [{ kind: 'page', validate() {} }, { kind: 'document', validate() {} }]

/** Runs gestures on a live store and keeps the batch each one committed. */
function recordGestures(gestures: readonly ((store: UnitStore) => void)[]): { store: UnitStore; batches: ChangeBatch[]; initial: UnitStore } {
  const store = new UnitStore(DEFINITIONS)
  store.transact((transaction) => {
    transaction.write('document', { name: 'A' })
    transaction.write('page:1', { n: 1 })
    transaction.write('page:2', { n: 2 })
  })
  const initial = new UnitStore(DEFINITIONS)
  initial.transact((transaction) => {
    for (const [key, value] of store.snapshot()) transaction.write(key, value)
  })
  const batches: ChangeBatch[] = []
  store.onCommit((batch) => batches.push(batch))
  for (const gesture of gestures) gesture(store)
  return { store, batches, initial }
}

describe('UnitImage', () => {
  it('replays the journal into the same units, in the same order, as the live store', () => {
    const { store, batches, initial } = recordGestures([
      (live) => live.transact((transaction) => transaction.write('page:3', { n: 3 })),
      (live) => live.transact((transaction) => transaction.write('page:1', { n: 10 })),
      (live) => live.transact((transaction) => transaction.remove('page:2')),
      (live) => live.transact((transaction) => transaction.write('page:2', { n: 20 })),
    ])
    const image = UnitImage.fromEntries('d', initial.snapshot())
    image.replay(batches.map((batch) => ({ documentId: 'd', changes: journalChangesOf(batch) })))
    expect(image.entries()).toEqual(store.snapshot())
  })

  it('replays Undo and Redo batches like any other gesture', () => {
    const { store, batches, initial } = recordGestures([
      (live) => live.transact((transaction) => transaction.write('page:3', { n: 3 })),
      (live) => {
        const { batch } = live.transact((transaction) => transaction.remove('page:1'))
        live.revert(batch)
        live.replay(batch)
      },
    ])
    const image = UnitImage.fromEntries('d', initial.snapshot())
    image.replay(batches.map((batch) => ({ documentId: 'd', changes: journalChangesOf(batch) })))
    expect(image.entries()).toEqual(store.snapshot())
  })

  it('lists only the records a journal touched, so a compaction rewrites them alone', () => {
    const { batches, initial } = recordGestures([
      (live) => live.transact((transaction) => transaction.write('page:3', { n: 3 })),
      (live) => live.transact((transaction) => transaction.remove('page:2')),
    ])
    const image = UnitImage.fromEntries('d', initial.snapshot())
    image.replay(batches.map((batch) => ({ documentId: 'd', changes: journalChangesOf(batch) })))
    expect(image.touchedRecords('d').map((record) => record.key)).toEqual(['page:3'])
    expect(image.removedKeys()).toEqual(['page:2'])
    expect(image.touchedRecords('d')[0]?.position).toBe(3)
    expect(image.nextUnitPosition).toBe(4)
  })

  it('reads back records sorted by position whatever the order the cache returned them in', () => {
    const image = new UnitImage(
      [
        { documentId: 'd', key: 'page:b', position: 1, value: 'b' },
        { documentId: 'd', key: 'page:a', position: 0, value: 'a' },
      ],
      2,
    )
    expect(image.entries().map(([key]) => key)).toEqual(['page:a', 'page:b'])
  })
})

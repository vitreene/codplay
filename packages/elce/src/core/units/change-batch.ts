import type { ChangeBatch, UnitChange } from './unit-types'

/** The batch of a gesture that changed nothing. */
export const EMPTY_CHANGE_BATCH: ChangeBatch = { changes: [] }

/**
 * Joins two successive batches into the one batch of both gestures: each unit
 * keeps the value it had before the first and the value it had after the
 * second, and a unit that ends where it began disappears from the result.
 */
export function composeBatches(first: ChangeBatch, second: ChangeBatch): ChangeBatch {
  const composed = new Map<string, UnitChange>(first.changes.map((change) => [change.key, change]))
  for (const change of second.changes) {
    const earlier = composed.get(change.key)
    composed.set(change.key, earlier === undefined ? change : { key: change.key, before: earlier.before, after: change.after })
  }
  return { changes: [...composed.values()].filter((change) => change.before !== change.after) }
}

import { describe, expect, it } from 'vitest'
import { composeBatches } from './change-batch'

describe('composeBatches', () => {
  it('keeps the first value before and the last value after for a unit changed twice', () => {
    const composed = composeBatches(
      { changes: [{ key: 'page:a', before: 1, after: 2 }, { key: 'page:b', before: undefined, after: 5 }] },
      { changes: [{ key: 'page:a', before: 2, after: 3 }, { key: 'page:c', before: 7, after: undefined }] },
    )
    expect(composed.changes).toEqual([
      { key: 'page:a', before: 1, after: 3 },
      { key: 'page:b', before: undefined, after: 5 },
      { key: 'page:c', before: 7, after: undefined },
    ])
  })

  it('drops a unit that returns to its first value', () => {
    const composed = composeBatches(
      { changes: [{ key: 'page:a', before: 1, after: 2 }] },
      { changes: [{ key: 'page:a', before: 2, after: 1 }] },
    )
    expect(composed.changes).toEqual([])
  })
})

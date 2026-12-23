import { describe, expect, it } from 'vitest'
import { InvalidUnitPatchError, patchOfBatches, readUnitPatch } from './unit-patch'

describe('unit patch', () => {
  it('keeps each unit once, in its last state, across several gestures', () => {
    const patch = patchOfBatches([
      { changes: [{ key: 'page:a', before: { n: 0 }, after: { n: 1 } }, { key: 'bdc:b', before: undefined, after: { n: 1 } }] },
      { changes: [{ key: 'page:a', before: { n: 1 }, after: { n: 2 } }, { key: 'bdc:b', before: { n: 1 }, after: undefined }] },
    ])

    expect(patch).toEqual({ units: [{ key: 'page:a', value: { n: 2 } }, { key: 'bdc:b', removed: true }] })
  })

  it('reads a well-formed patch', () => {
    const body = { units: [{ key: 'page:a', value: { id: 'a' } }, { key: 'bdc:b', removed: true }, { key: 'document', value: {} }] }

    expect(readUnitPatch(body)).toEqual(body)
  })

  it('refuses a patch that is empty, repeats a key, or carries an unsafe id', () => {
    for (const body of [undefined, {}, { units: [] }, { units: [{ key: 'page:a', value: 1 }, { key: 'page:a', removed: true }] }, { units: [{ key: 'page:a"x', value: 1 }] }]) {
      expect(() => readUnitPatch(body), JSON.stringify(body)).toThrow(InvalidUnitPatchError)
    }
  })

  it('refuses a unit that has neither a value nor a removal, or both', () => {
    for (const entry of [{ key: 'page:a' }, { key: 'page:a', value: null }, { key: 'page:a', value: 1, removed: true }, { key: 'page:a', removed: false }]) {
      expect(() => readUnitPatch({ units: [entry] }), JSON.stringify(entry)).toThrow(InvalidUnitPatchError)
    }
  })
})

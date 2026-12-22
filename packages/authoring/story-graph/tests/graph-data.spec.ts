import { describe, expect, it } from 'vitest'
import { blockIdOfPort, blockPortKey } from '../src/graph-data'

describe('block ports', () => {
  it('gives back the block whose port a key names', () => {
    expect(blockIdOfPort(blockPortKey('item-7'))).toBe('item-7')
    expect(blockIdOfPort(blockPortKey('block-1'))).toBe('block-1')
  })
})

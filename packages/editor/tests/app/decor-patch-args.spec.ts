import { describe, expect, it } from 'vitest'
import { patchToDecorArgs } from '../../src/decor-editor/patch-to-decor-args'

describe('decor fields written by an edit', () => {
  it('writes what the patch sets, and nothing when it sets nothing', () => {
    expect(patchToDecorArgs({ style: { color: 'red' } })).toEqual({ style: { color: 'red' } })
    expect(patchToDecorArgs({})).toBeNull()
  })

  it('writes a group the patch returns to inheritance as `undefined`, so the decor loses it whole', () => {
    // The last property of a group left: the patch prunes the emptied group and keeps its key as undefined.
    const args = patchToDecorArgs({ offset: undefined })
    expect(args).not.toBeNull()
    expect(Object.hasOwn(args!, 'offset')).toBe(true)
    expect(args!.offset).toBeUndefined()
  })

  it('does not touch a group the patch does not mention', () => {
    const args = patchToDecorArgs({ style: { color: 'red' } })
    expect(Object.hasOwn(args!, 'offset')).toBe(false)
  })

  it('never writes the content of an item into a decor: the text and its size belong to the content', () => {
    expect(patchToDecorArgs({ text: 'Bonjour' })).toBeNull()
    expect(patchToDecorArgs({ textAutoSize: { mode: 'fit' } as never })).toBeNull()
    expect(patchToDecorArgs({ text: 'Bonjour', style: { color: 'red' } })).toEqual({ style: { color: 'red' } })
  })
})

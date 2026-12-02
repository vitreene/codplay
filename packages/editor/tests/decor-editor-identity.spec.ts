import { describe, expect, it } from 'vitest'
import { formatModifiedCount, formatPosition, formatSeconds } from '../src/decor-editor/identity-view'

describe('identity of the palette', () => {
  it('writes a time in seconds with the decimal comma and two decimals', () => {
    expect(formatSeconds(0)).toBe('0,00 s')
    expect(formatSeconds(4700)).toBe('4,70 s')
    expect(formatSeconds(1250)).toBe('1,25 s')
  })

  it('names the keyframe by its rank and time', () => {
    expect(formatPosition({ keyframeNumber: 2, timeMs: 4700 }, false)).toBe('Keyframe 2 · 4,70 s')
  })

  it('names the playhead instant of a temporary decor, and the initial decor otherwise', () => {
    expect(formatPosition({ keyframeNumber: null, timeMs: 1250 }, true)).toBe('Instant · 1,25 s')
    expect(formatPosition({ keyframeNumber: null, timeMs: 1250 }, false)).toBe('Décor initial')
  })

  it('counts the modified properties in words, and says nothing when none changed', () => {
    expect(formatModifiedCount(0)).toBe('')
    expect(formatModifiedCount(1)).toBe('1 modifié')
    expect(formatModifiedCount(3)).toBe('3 modifiés')
  })
})

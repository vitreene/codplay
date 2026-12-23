import { afterEach, describe, expect, it } from 'vitest'
import { getAudioBuffer, loadAudioBuffer, releaseAudioBuffer, useAudioContext } from '../../../src/runtime/audio'
import { createRuntimePreload } from '../../../src/runtime/preload'

/** A tiny file the fetch of the test can read without a server. */
const SOUND_URL = 'data:audio/wav;base64,UklGRg=='
const decoded = { duration: 2.5 } as AudioBuffer

describe('audio-buffer preload', () => {
  afterEach(() => releaseAudioBuffer(SOUND_URL))

  it('decodes a sound once per URL and keeps it for the component', async () => {
    let decodes = 0
    const decode = async () => { decodes += 1; return decoded }
    const signal = new AbortController().signal

    const first = await loadAudioBuffer(SOUND_URL, signal, decode)
    await loadAudioBuffer(SOUND_URL, signal, decode)

    expect(first).toEqual({ type: 'audio-buffer', durationMs: 2500 })
    expect(decodes).toBe(1)
    expect(getAudioBuffer(SOUND_URL)).toBe(decoded)
  })

  it('drops the decoded sound when it is released', async () => {
    await loadAudioBuffer(SOUND_URL, new AbortController().signal, async () => decoded)
    releaseAudioBuffer(SOUND_URL)

    expect(getAudioBuffer(SOUND_URL)).toBeUndefined()
  })

  it('is prepared by the preload service from a manifest entry of the audio-buffer type', async () => {
    useAudioContext({ decodeAudioData: async () => decoded } as unknown as AudioContext)
    const preload = createRuntimePreload()

    const result = await preload.load({
      manifest: { entries: [{ url: SOUND_URL, type: 'audio-buffer', policy: { cache: 'default' } }] },
    })

    expect(result.ok).toBe(true)
    expect(getAudioBuffer(SOUND_URL)).toBe(decoded)
    if (result.ok) expect(result.data.metadata[SOUND_URL]).toEqual({ type: 'audio-buffer', durationMs: 2500 })
  })

  it('warns in broadcast mode and fails in author mode when a sound cannot be decoded', async () => {
    useAudioContext({ decodeAudioData: async () => { throw new Error('not a sound') } } as unknown as AudioContext)
    const manifest = { entries: [{ url: SOUND_URL, type: 'audio-buffer', policy: { cache: 'default' } }] } as const

    const broadcast = await createRuntimePreload().load({ manifest })
    expect(broadcast).toMatchObject({ ok: true, data: { warnings: [{ details: { url: SOUND_URL, error: 'not a sound' } }] } })

    const author = await createRuntimePreload().load({ manifest, options: { mode: 'author' } })
    expect(author).toMatchObject({ ok: false, error: { code: 'RUNTIME_PRELOAD_RESOURCES_UNAVAILABLE' } })
    expect(getAudioBuffer(SOUND_URL)).toBeUndefined()
  })
})

import { describe, expect, it, vi } from 'vitest'
import type { RiveFile, RiveRuntime } from '../src'

const { loadRiveRuntime } = vi.hoisted(() => ({ loadRiveRuntime: vi.fn() }))

vi.mock('@rive-app/canvas-advanced-single', () => ({
  default: loadRiveRuntime,
}))

import {
  getRiveResource,
  preloadRiveResource,
  registerRiveResource,
  RIVE_FORMAT,
} from '../src/rive/core/rive-preload'
import { RIVE_ENGINE } from '../src/rive/core/rive-core'

describe('Rive V2 preload', () => {
  it('decodes one document through the shared preload strategy boundary', async () => {
    const file = {} as RiveFile
    const runtime = { load: vi.fn(async () => file) } as unknown as RiveRuntime
    loadRiveRuntime.mockResolvedValue(runtime)
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      arrayBuffer: async () => new ArrayBuffer(8),
    })))

    await preloadRiveResource('/preload.riv', new AbortController().signal)

    expect(runtime.load).toHaveBeenCalledWith(expect.any(Uint8Array))
    expect(getRiveResource('/preload.riv')).toEqual({ runtime, file })
  })

  it('is declared to the engine as the format of .riv documents', () => {
    expect(RIVE_FORMAT).toMatchObject({ type: 'rive', extensions: ['.riv'], strategy: preloadRiveResource })
    expect(RIVE_ENGINE.formats).toEqual([RIVE_FORMAT])
  })

  it('releases the native file and forgets the document once the cache drops it', () => {
    const file = { unref: vi.fn() } as unknown as RiveFile
    registerRiveResource('/released.riv', { runtime: {} as RiveRuntime, file })

    RIVE_FORMAT.release!('/released.riv')

    expect(file.unref).toHaveBeenCalledOnce()
    expect(() => getRiveResource('/released.riv')).toThrow('was not preloaded')
  })
})

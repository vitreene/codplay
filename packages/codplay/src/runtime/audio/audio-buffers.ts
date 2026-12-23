import type { RuntimePreloadResourceMetadata } from '../preload/preload-types'
import { getAudioContext } from './audio-output'

/** Decodes the bytes of one sound file into a buffer the audio graph can play. */
export type AudioDecoder = (bytes: ArrayBuffer) => Promise<AudioBuffer>

/** Sounds decoded by the preload, kept once per URL until the cache drops them. */
const buffersByUrl = new Map<string, AudioBuffer>()

/**
 * Preload strategy of `audio-buffer`: fetches one sound file and decodes it once
 * per URL, on the shared context by default so its rate needs no conversion.
 */
export async function loadAudioBuffer(
  url: string,
  signal: AbortSignal,
  decode: AudioDecoder = (bytes) => getAudioContext().decodeAudioData(bytes),
): Promise<RuntimePreloadResourceMetadata> {
  const buffer = buffersByUrl.get(url) ?? await fetchAndDecode(url, signal, decode)
  storeAudioBuffer(url, buffer)
  return { type: 'audio-buffer', durationMs: buffer.duration * 1000 }
}

/** Keeps one decoded sound for `url`. */
export function storeAudioBuffer(url: string, buffer: AudioBuffer): void {
  buffersByUrl.set(url, buffer)
}

/** Returns the decoded sound of `url`, or `undefined` when the preload did not prepare it. */
export function getAudioBuffer(url: string): AudioBuffer | undefined {
  return buffersByUrl.get(url)
}

/** Drops the decoded sound of `url`, once the preload cache let go of it. */
export function releaseAudioBuffer(url: string): void {
  buffersByUrl.delete(url)
}

/** Downloads one sound file and decodes its bytes. */
async function fetchAndDecode(url: string, signal: AbortSignal, decode: AudioDecoder): Promise<AudioBuffer> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Failed to load audio: ${url} (HTTP ${response.status})`)
  return decode(await response.arrayBuffer())
}

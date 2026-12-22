/**
 * Storage key of the remembered ElevenLabs key. It keeps the name it had in `audio-capture`, so
 * a key already remembered in a browser is still found.
 */
const API_KEY_STORAGE_KEY = 'codplay.audio-capture.elevenlabs.api-key.v1'

/**
 * Remembers the ElevenLabs key in the browser's local storage when the author opts in. The key
 * never goes anywhere else: not in a document, not in an event.
 */
export class ElevenLabsKeyStore {
  private readonly storage: Storage | null

  /** `storage` defaults to the browser's local storage; it is null where there is none. */
  constructor(storage: Storage | null = browserLocalStorage()) {
    this.storage = storage
  }

  /** Returns the remembered key, or null when none is saved or storage is unavailable. */
  load(): string | null {
    try {
      return this.storage?.getItem(API_KEY_STORAGE_KEY) ?? null
    } catch {
      return null
    }
  }

  /** Saves a non-empty key; returns whether it was written. */
  remember(apiKey: string): boolean {
    if (this.storage === null || apiKey.trim() === '') return false
    try {
      this.storage.setItem(API_KEY_STORAGE_KEY, apiKey.trim())
      return true
    } catch {
      return false
    }
  }

  /** Removes the remembered key; returns whether storage accepted the removal. */
  clear(): boolean {
    if (this.storage === null) return false
    try {
      this.storage.removeItem(API_KEY_STORAGE_KEY)
      return true
    } catch {
      return false
    }
  }
}

/** Returns local storage when the current browser allows access to it. */
function browserLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

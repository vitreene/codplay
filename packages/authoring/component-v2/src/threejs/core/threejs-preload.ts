import { getThreeRuntime } from './threejs-core'

const pendingBinaries = new Map<string, Promise<ArrayBuffer>>()

/** Fetches one binary through the Three.js FileLoader; callers of one URL share a single request. */
export function fetchThreeBinary(src: string, signal: AbortSignal): Promise<ArrayBuffer> {
  let pending = pendingBinaries.get(src)
  if (pending === undefined) {
    pending = loadThreeBinary(src, signal)
    pendingBinaries.set(src, pending)
    const forget = (): void => {
      if (pendingBinaries.get(src) === pending) pendingBinaries.delete(src)
    }
    void pending.then(forget, forget)
  }
  return raceAbort(pending, signal)
}

/** Fetches one binary resource through Three.js and returns its raw bytes. */
async function loadThreeBinary(src: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const runtime = await getThreeRuntime()
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const loader = new runtime.FileLoader()
    loader.setResponseType('arraybuffer')
    let settled = false

    const cleanup = (): void => {
      signal.removeEventListener('abort', abort)
    }
    const abort = (): void => {
      loader.abort()
      settleError(createAbortError())
    }
    const settleError = (error: unknown): void => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }

    if (signal.aborted) {
      settleError(createAbortError())
      return
    }

    signal.addEventListener('abort', abort, { once: true })
    try {
      loader.load(
        src,
        (data) => {
          if (settled) return
          settled = true
          cleanup()
          resolve(data as ArrayBuffer)
        },
        undefined,
        settleError,
      )
    } catch (error) {
      settleError(error)
    }
  })
}

/** Creates the abort error expected by the shared preload boundary. */
function createAbortError(): Error {
  const error = new Error('Three.js resource preload aborted.')
  error.name = 'AbortError'
  return error
}

/** Lets one preload caller stop waiting without interrupting shared Three.js work. */
function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(createAbortError())

  return new Promise<T>((resolve, reject) => {
    const abort = (): void => {
      signal.removeEventListener('abort', abort)
      reject(createAbortError())
    }
    signal.addEventListener('abort', abort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', abort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort)
        reject(error)
      },
    )
  })
}

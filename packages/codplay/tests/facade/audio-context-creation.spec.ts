/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodPlay } from '../../src'
import { releaseAudioBuffer } from '../../src/runtime/audio'
import type { SceneDoc } from '../../src/scene/types'

const SOUND = 'data:audio/wav;base64,UklGRg=='

/** Counts the audio contexts the page creates and the ones closed; jsdom has none of its own. */
const created = { count: 0, closed: 0 }
class CountingAudioContext {
  readonly state = 'running'
  readonly currentTime = 0
  readonly destination = {}
  constructor() { created.count += 1 }
  async decodeAudioData() { return { duration: 1 } }
  createGain() { return { gain: { value: 1 }, connect: () => undefined, disconnect: () => undefined } }
  async close() { created.closed += 1 }
}

/** A player with a manual frame clock, as the facade tests use. */
const createPlayer = () => new CodPlay({ frameScheduler: { request: () => 1, cancel: () => undefined }, pauseOnDocumentHidden: false, engine: { idle: false } })

/** Preloads one compiled scene, registers its resources, mounts it in a fresh root and starts it. */
async function mountAndPlay(codplay: CodPlay, instanceId: string, build: Extract<ReturnType<CodPlay['build']>, { ok: true }>) {
  const preloaded = await codplay.preload.load({ manifest: build.compiledScene.resources })
  if (!preloaded.ok) throw new Error('Fixture resources did not load')
  codplay.resources.register(preloaded.data)
  const root = document.createElement('div')
  document.body.appendChild(root)
  const instance = codplay.instances.create({ instanceId, compiledScene: build.compiledScene, functions: build.functions, root })
  await instance.telco.play()
}

/** A scene declared by this test, with a text and, when asked, a sound. */
function scene(withSound: boolean): SceneDoc {
  return {
    id: 'audio-context-creation',
    stories: {
      main: {
        id: 'main',
        persos: [
          { id: 'title', type: 'tag', initial: { tag: 'p', content: 'Bonjour' }, actions: {} },
          ...(withSound ? [{ id: 'voice', type: 'sound' as const, initial: { src: SOUND }, actions: {} }] : []),
        ],
      },
    },
  }
}

describe('audio context creation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    releaseAudioBuffer(SOUND)
    created.count = 0
    created.closed = 0
  })

  it('creates no audio context for a scene without sound nor at build, one for the page once a sound is decoded, and no player closes it', async () => {
    vi.stubGlobal('AudioContext', CountingAudioContext)
    const first = createPlayer()

    const silent = first.build({ scene: scene(false) })
    if (!silent.ok) throw new Error('Silent fixture did not compile')
    await mountAndPlay(first, 'silent', silent)
    expect(created.count).toBe(0)

    const sounding = first.build({ scene: scene(true) })
    if (!sounding.ok) throw new Error('Sound fixture did not compile')
    expect(created.count).toBe(0)
    await mountAndPlay(first, 'sounding', sounding)
    expect(created.count).toBe(1)

    first.destroy()
    expect(created.closed).toBe(0)

    // A second player of the page plays on the same context.
    const second = createPlayer()
    const again = second.build({ scene: scene(true) })
    if (!again.ok) throw new Error('Sound fixture did not compile')
    await mountAndPlay(second, 'again', again)
    second.destroy()
    expect(created.count).toBe(1)
    expect(created.closed).toBe(0)
    document.body.replaceChildren()
  })
})

/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi, type Mock } from 'vitest'
import { BaseComponent, CodPlay, type ComponentUpdateInput, type RuntimePreloadStrategy, type RuntimeResourceFormat } from '../../src'
import { createRuntimePreload, createRuntimePreloadCache } from '../../src/runtime/preload'
import type { SceneDoc } from '../../src/scene/types'

/** Substrate-neutral component whose initial state carries resource URLs. */
class ModelComponent extends BaseComponent<Record<string, unknown>> {
  static readonly declaredServices = [] as const

  update(_input: ComponentUpdateInput): void {}
}

const MODEL_COMPONENT = {
  type: 'model-fixture',
  component: ModelComponent,
  modules: [],
  validateInitial: () => undefined,
}

/** A format with spies on what it is asked to do. */
type FormatSpy = RuntimeResourceFormat & Readonly<{
  strategy: Mock<RuntimePreloadStrategy>
  release: Mock<(url: string) => void>
}>

const MODEL_URL = '/models/actor.glb'
const CLIP_URL = '/motions/walk.fbx'

/** A format whose strategy and release are spies. */
function createFormat(type: string, extension: string, priority?: 'high' | 'low'): FormatSpy {
  return {
    type,
    extensions: [extension],
    strategy: vi.fn<RuntimePreloadStrategy>(async () => undefined),
    release: vi.fn<(url: string) => void>(),
    ...(priority === undefined ? {} : { priority }),
  }
}

/** A scene whose author names only URLs: no type, no manifest. */
function createScene(): SceneDoc<string> {
  return {
    id: 'format-scene',
    stories: {
      main: {
        id: 'main',
        persos: [{
          id: 'actor',
          type: 'model-fixture',
          initial: { src: MODEL_URL, animations: { walk: { src: CLIP_URL, format: 'fbx' } } },
          actions: { swap: { src: '/models/other.glb' } },
        }],
      },
    },
  } as SceneDoc<string>
}

describe('resource formats declared at the engine', () => {
  let player: CodPlay | undefined

  afterEach(() => {
    player?.destroy()
    player = undefined
  })

  /** A CodPlay with the model component and two formats. */
  function createPlayer(options: ConstructorParameters<typeof CodPlay>[0] = {}): { glb: FormatSpy; fbx: FormatSpy } {
    const glb = createFormat('fixture-glb', '.glb', 'high')
    const fbx = createFormat('fixture-fbx', '.fbx')
    player = new CodPlay({
      ...options,
      engine: {
        ...options.engine,
        components: { register: [MODEL_COMPONENT] },
        formats: [glb, fbx],
      },
    })
    return { glb, fbx }
  }

  it('derives the manifest of a scene from the URLs its author wrote, at any depth', () => {
    createPlayer()
    const build = player!.build({ scene: createScene() })

    expect(build.ok).toBe(true)
    if (!build.ok) return
    expect(build.compiledScene.resources.entries).toEqual([
      { url: MODEL_URL, type: 'fixture-glb', policy: { cache: 'default', priority: 'high' } },
      { url: CLIP_URL, type: 'fixture-fbx', policy: { cache: 'default', priority: 'normal' } },
      { url: '/models/other.glb', type: 'fixture-glb', policy: { cache: 'default', priority: 'high' } },
    ])
    expect(build.compiledScene.requirements.resources).toEqual([MODEL_URL, CLIP_URL, '/models/other.glb'])
  })

  it('prepares each type with the strategy of its format', async () => {
    const { glb, fbx } = createPlayer()
    const build = player!.build({ scene: createScene() })
    if (!build.ok) throw new Error('The scene did not build.')

    const result = await player!.preload.load({ manifest: build.compiledScene.resources })

    expect(result.ok).toBe(true)
    expect(glb.strategy.mock.calls.map(([url]) => url)).toEqual([MODEL_URL, '/models/other.glb'])
    expect(fbx.strategy.mock.calls.map(([url]) => url)).toEqual([CLIP_URL])
  })

  it('releases a resource when the shared cache drops it, and not before', async () => {
    const cache = createRuntimePreloadCache()
    const { glb } = createPlayer({ preload: { cache } })
    const other = createRuntimePreload({ cache, strategies: { 'fixture-glb': glb.strategy } })
    const manifest = { entries: [{ url: MODEL_URL, type: 'fixture-glb', policy: { cache: 'default' as const } }] }

    await player!.preload.load({ manifest })
    await other.load({ manifest })
    player!.preload.release([MODEL_URL])
    expect(glb.release).not.toHaveBeenCalled()

    other.release([MODEL_URL])
    expect(glb.release).toHaveBeenCalledExactlyOnceWith(MODEL_URL)
  })

  it('stops releasing once it is destroyed', async () => {
    const cache = createRuntimePreloadCache()
    const { glb } = createPlayer({ preload: { cache } })
    const other = createRuntimePreload({ cache, strategies: { 'fixture-glb': glb.strategy } })
    const manifest = { entries: [{ url: MODEL_URL, type: 'fixture-glb', policy: { cache: 'default' as const } }] }
    await player!.preload.load({ manifest })
    await other.load({ manifest })
    const { preload } = player!

    player!.destroy()
    player = undefined
    preload.release([MODEL_URL])
    other.release([MODEL_URL])

    expect(glb.release).not.toHaveBeenCalled()
  })

  it.each([
    ['a type declared twice', [createFormat('same', '.aaa'), createFormat('same', '.bbb')]],
    ['an extension declared twice', [createFormat('one', '.aaa'), createFormat('two', '.aaa')]],
    ['an extension the engine already knows', [createFormat('one', '.png')]],
  ])('refuses %s', (_name, formats) => {
    expect(() => new CodPlay({ engine: { formats } })).toThrow()
  })

  it('links every format source to its exact path on export, with no occurrence list', () => {
    createPlayer()
    const build = player!.build({ scene: createScene() }, { export: true })

    expect(build.ok).toBe(true)
    if (!build.ok) return
    const base = ['scene', 'stories', 'main', 'persos', 0] as const
    expect(build.resourceReferences).toEqual([
      { url: MODEL_URL, type: 'fixture-glb', path: [...base, 'initial', 'src'] },
      { url: CLIP_URL, type: 'fixture-fbx', path: [...base, 'initial', 'animations', 'walk', 'src'] },
      { url: '/models/other.glb', type: 'fixture-glb', path: [...base, 'actions', 'swap', 'src'] },
    ])
  })

  it('refuses a remote URL on export, as for any other resource', () => {
    createPlayer()
    const scene = createScene()
    ;(scene.stories.main!.persos[0] as { initial: Record<string, unknown> }).initial.src = 'https://cdn.example/actor.glb'
    const build = player!.build({ scene }, { export: true })

    expect(build.ok).toBe(false)
  })
})

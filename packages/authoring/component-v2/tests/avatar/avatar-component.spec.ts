/** @vitest-environment jsdom */

import { Scene, type Camera, type Mesh, type Object3D } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ComponentAnimation, ComponentServices } from 'codplay'
import type { CompiledScene } from 'codplay/scene/compiled'
import { RuntimeCapabilityCatalog } from 'codplay/runtime/catalog'
import { RuntimeEngine } from 'codplay/runtime/engine'
import { AVATAR_DEFINITION, THREE_LIBRARY } from '../../src'
import { THREE_GLB_FORMAT } from '../../src/threejs/core/threejs-formats'
import { createSyntheticRig } from './fixtures/synthetic-rig'

const URL = 'https://codplay.test/synthetic-avatar.glb'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Supplies the empty service facade used by substrate-only test components. */
function emptyServices(): ComponentServices {
  return {
    declare: () => undefined,
    get: () => { throw new Error('No service is declared in this test.') },
    apply: () => undefined,
  }
}

/** Prepares Three.js through the same engine boundary a player uses. */
async function createPreparedEngine(): Promise<RuntimeEngine> {
  const catalog = new RuntimeCapabilityCatalog()
  catalog.registerLibrary(THREE_LIBRARY)
  const engine = new RuntimeEngine(catalog)
  await engine.prepareScene({
    requirements: { components: [], services: [], modules: [], resources: [], libraries: ['three'] },
  } as unknown as CompiledScene)
  return engine
}

/** Preloads the synthetic avatar the way the `three-glb` format does. */
async function preloadSyntheticAvatar(): Promise<void> {
  const glb = await new GLTFExporter().parseAsync(createSyntheticRig(), { binary: true }) as ArrayBuffer
  vi.stubGlobal('fetch', vi.fn(async () => new Response(glb, { status: 200 })))
  await THREE_GLB_FORMAT.strategy(URL, new AbortController().signal)
}

/** The scene target a Three host publishes, with its registry of objects. */
function createTarget(): {
  scene: Scene
  renderer: never
  getCamera: () => Camera | null
  setCamera: (camera: Camera | null) => void
  registerObject: (persoId: string, object: Object3D) => void
  unregisterObject: (persoId: string, object: Object3D) => void
  getObject: (persoId: string) => Object3D | null
  resize: () => void
  render: () => void
} {
  const objects = new Map<string, Object3D>()
  return {
    scene: new Scene(),
    renderer: {} as never,
    getCamera: () => null,
    setCamera: () => undefined,
    registerObject: (persoId, object) => { objects.set(persoId, object) },
    unregisterObject: (persoId, object) => {
      if (objects.get(persoId) === object) objects.delete(persoId)
    },
    getObject: (persoId) => objects.get(persoId) ?? null,
    resize: () => undefined,
    render: () => undefined,
  }
}

/** The influence of one morph on the avatar model. */
function influence(model: Object3D, name: string): number {
  let found = 0
  model.traverse((node) => {
    const mesh = node as Mesh
    const index = mesh.morphTargetDictionary?.[name]
    if (index !== undefined) found = mesh.morphTargetInfluences![index]!
  })
  return found
}

/** The frame a stream samples at `timeMs`; the avatar's stream always has one. */
function frameAt(stream: ComponentAnimation, timeMs: number): NonNullable<ReturnType<ComponentAnimation['sample']>> {
  const frame = stream.sample(timeMs)
  if (frame === undefined) throw new Error(`The stream has no frame at ${timeMs} ms.`)
  return frame
}

describe('AvatarComponent', () => {
  it('attaches its model once parsed, writes it from the contributions, and leaves with it', async () => {
    await preloadSyntheticAvatar()
    const engine = await createPreparedEngine()
    const target = createTarget()
    const avatar = new AVATAR_DEFINITION.component({
      services: emptyServices(),
      runtime: engine.getComponentRuntimeContext(),
      perso: {
        id: 'avatar',
        storyId: 'main',
        initial: { src: URL, morphPrefix: 'Wolf3D_Head_', position: [1, 0, 2], modelRotationY: 0.5 },
      },
    } as never)
    const registered: ComponentAnimation[] = []
    const input = {
      state: {},
      timeMs: 0,
      target,
      activeActions: [],
      registerAnimation: (animation: ComponentAnimation) => { registered.push(animation) },
    } as never

    try {
      avatar.initialize?.()
      const quiet = { blink: false, breathe: false, headDrift: false, eyes: false, posture: false, variation: false, pose: 'straight' }
      const feature = (avatar as unknown as { getTarget: () => { contribute: (contribution: unknown) => void } }).getTarget()
      feature.contribute({ persoId: 'lips', idle: quiet, visemes: [{ at: 1000, viseme: 'aa', durationMs: 300, weight: 1 }] })

      await vi.waitFor(() => {
        avatar.update(input)
        expect(target.scene.children).toHaveLength(1)
      })

      const model = target.scene.children[0]!
      expect(target.getObject('avatar')).toBe(model)
      expect(model.position.x).toBeCloseTo(1)
      expect(model.position.z).toBeCloseTo(2)
      expect(model.rotation.y).toBeCloseTo(0.5)

      const stream = registered.at(-1)!
      expect(stream.id).toBe('avatar-controller')
      expect(stream.endAt).toBe(Number.POSITIVE_INFINITY)
      frameAt(stream, 1150).apply?.()
      expect(influence(model, 'viseme_aa')).toBeCloseTo(0.6, 6)
      frameAt(stream, 2000).apply?.()
      expect(influence(model, 'viseme_aa')).toBeCloseTo(0, 6)

      const before = frameAt(stream, 1150).value
      feature.contribute({ persoId: 'lips', idle: quiet, visemes: [] })
      expect(frameAt(stream, 1150).value).not.toBe(before)
    } finally {
      avatar.destroy()
    }
    expect(target.scene.children).toHaveLength(0)
    expect(target.getObject('avatar')).toBeNull()
    engine.destroy()
  })

  it('reports a model that was never preloaded when it is next updated', async () => {
    const engine = await createPreparedEngine()
    const avatar = new AVATAR_DEFINITION.component({
      services: emptyServices(),
      runtime: engine.getComponentRuntimeContext(),
      perso: { id: 'avatar', storyId: 'main', initial: { src: 'https://codplay.test/missing.glb' } },
    } as never)
    avatar.initialize?.()
    await vi.waitFor(() => {
      expect(() => avatar.update({ state: {}, timeMs: 0, target: createTarget(), activeActions: [] } as never)).toThrow(/not preloaded/)
    })
    avatar.destroy()
    engine.destroy()
  })
})

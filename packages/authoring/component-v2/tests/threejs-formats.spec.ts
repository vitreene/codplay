/** @vitest-environment jsdom */

import type { SkinnedMesh } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { getThreeClips, parseThreeModel } from '../src/threejs/core'
import { THREE_FBX_FORMAT, THREE_GLB_FORMAT, THREE_PRELOAD_STRATEGIES } from '../src/threejs/core/threejs-formats'
import { createSharedSkeletonGlb } from './fixtures/synthetic-glb'

/** Collects the skinned meshes of one parsed scene. */
function skinnedMeshes(scene: { traverse: (visit: (node: unknown) => void) => void }): SkinnedMesh[] {
  const meshes: SkinnedMesh[] = []
  scene.traverse((node) => {
    if ((node as SkinnedMesh).isSkinnedMesh) meshes.push(node as SkinnedMesh)
  })
  return meshes
}

describe('Three.js resource formats', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('declares one preload strategy per format type', () => {
    expect(THREE_PRELOAD_STRATEGIES['three-glb']).toBe(THREE_GLB_FORMAT.strategy)
    expect(THREE_PRELOAD_STRATEGIES['three-fbx']).toBe(THREE_FBX_FORMAT.strategy)
    expect(THREE_GLB_FORMAT.extensions).toEqual(['.glb'])
    expect(THREE_FBX_FORMAT.extensions).toEqual(['.fbx'])
  })

  it('parses an independent scene per call and keeps the single shared skeleton', async () => {
    const url = 'https://codplay.test/avatar-instances.glb'
    const fetchMock = vi.fn(async () => new Response(await createSharedSkeletonGlb(), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await THREE_GLB_FORMAT.strategy(url, new AbortController().signal)

    const first = skinnedMeshes((await parseThreeModel(url)).scene)
    const second = skinnedMeshes((await parseThreeModel(url)).scene)

    expect(first).toHaveLength(2)
    expect(new Set(first.map((mesh) => mesh.skeleton)).size).toBe(1)
    expect(new Set(second.map((mesh) => mesh.skeleton)).size).toBe(1)
    expect(first[0]!.skeleton).not.toBe(second[0]!.skeleton)
    expect(first[0]!.skeleton.bones[0]).not.toBe(second[0]!.skeleton.bones[0])
    first[0]!.morphTargetInfluences![0] = 1
    expect(second[0]!.morphTargetInfluences![0]).toBe(0)
  })

  it('downloads one URL once for concurrent preloads', async () => {
    const url = 'https://codplay.test/avatar-shared.glb'
    const fetchMock = vi.fn(async () => new Response(await createSharedSkeletonGlb(), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal

    await Promise.all([THREE_GLB_FORMAT.strategy(url, signal), THREE_GLB_FORMAT.strategy(url, signal)])

    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('refuses to parse a model that was not preloaded or was released', async () => {
    const url = 'https://codplay.test/avatar-release.glb'
    await expect(parseThreeModel(url)).rejects.toThrow('was not preloaded')

    vi.stubGlobal('fetch', vi.fn(async () => new Response(await createSharedSkeletonGlb(), { status: 200 })))
    await THREE_GLB_FORMAT.strategy(url, new AbortController().signal)
    THREE_GLB_FORMAT.release(url)

    await expect(parseThreeModel(url)).rejects.toThrow('was not preloaded')
  })

  it('aborts the Three.js file request when the preload signal is aborted', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Promise<Response>(() => undefined)))
    const controller = new AbortController()
    const loading = THREE_GLB_FORMAT.strategy('https://codplay.test/avatar-abort.glb', controller.signal)

    controller.abort()

    await expect(loading).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('propagates the FBX parse error through the strategy and keeps nothing for that URL', async () => {
    const url = 'https://codplay.test/broken.fbx'
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 })))

    await expect(THREE_FBX_FORMAT.strategy(url, new AbortController().signal)).rejects.toThrow()

    expect(() => getThreeClips(url)).toThrow('was not preloaded')
  })
})

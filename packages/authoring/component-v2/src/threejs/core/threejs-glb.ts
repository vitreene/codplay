import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { fetchThreeBinary } from './threejs-preload'

const modelBytes = new Map<string, ArrayBuffer>()

/** Preload strategy of `three-glb`: keeps the raw bytes so each consumer parses its own scene. */
export async function preloadThreeGlb(src: string, signal: AbortSignal): Promise<void> {
  if (modelBytes.has(src)) return
  modelBytes.set(src, await fetchThreeBinary(src, signal))
}

/**
 * Parses the retained GLB bytes into a fresh scene owned by the caller.
 *
 * The bytes are parsed once per consumer instead of once and cloned: cloning
 * with `SkeletonUtils.clone` splits the model's single skeleton into one per
 * `SkinnedMesh`, and the retargeter applies its additive bone transforms and
 * `origin` once per skeleton.
 */
export async function parseThreeModel(src: string): Promise<GLTF> {
  const bytes = modelBytes.get(src)
  if (bytes === undefined) throw new Error(`Three.js model "${src}" was not preloaded.`)
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  return new GLTFLoader().parseAsync(bytes, '')
}

/** Frees the bytes retained for one GLB resource. */
export function releaseThreeGlb(src: string): void {
  modelBytes.delete(src)
}

import type { AnimationClip } from 'three'
import { fetchThreeBinary } from './threejs-preload'

const clipsByUrl = new Map<string, readonly AnimationClip[]>()

/** Preload strategy of `three-fbx`: parses the animation clips once per URL and drops the bytes. */
export async function preloadThreeFbx(src: string, signal: AbortSignal): Promise<void> {
  if (clipsByUrl.has(src)) return
  const bytes = await fetchThreeBinary(src, signal)
  if (clipsByUrl.has(src)) return
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js')
  clipsByUrl.set(src, new FBXLoader().parse(bytes, '').animations)
}

/** Returns the raw clips parsed from one preloaded FBX resource. */
export function getThreeClips(src: string): readonly AnimationClip[] {
  const clips = clipsByUrl.get(src)
  if (clips === undefined) throw new Error(`Three.js animation "${src}" was not preloaded.`)
  return clips
}

/** Frees the clips retained for one FBX resource. */
export function releaseThreeFbx(src: string): void {
  clipsByUrl.delete(src)
}

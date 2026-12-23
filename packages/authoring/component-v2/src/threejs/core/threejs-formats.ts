import type { RuntimePreloadStrategy } from 'codplay'
import { preloadThreeFbx, releaseThreeFbx } from './threejs-fbx'
import { preloadThreeGlb, releaseThreeGlb } from './threejs-glb'

/** One resource format that the Three.js integration prepares and later releases. */
export type ThreeResourceFormat = Readonly<{
  type: string
  extensions: readonly string[]
  strategy: RuntimePreloadStrategy
  priority: 'high' | 'normal' | 'low'
  release: (url: string) => void
}>

/** GLB models; `.gltf` is not declared because its external resources are not resolved. */
export const THREE_GLB_FORMAT: ThreeResourceFormat = {
  type: 'three-glb',
  extensions: ['.glb'],
  strategy: preloadThreeGlb,
  priority: 'high',
  release: releaseThreeGlb,
}

/** FBX animation clips. */
export const THREE_FBX_FORMAT: ThreeResourceFormat = {
  type: 'three-fbx',
  extensions: ['.fbx'],
  strategy: preloadThreeFbx,
  priority: 'normal',
  release: releaseThreeFbx,
}

/** Strategy table of both formats, keyed by resource type. */
export const THREE_PRELOAD_STRATEGIES: Readonly<Record<string, RuntimePreloadStrategy>> = {
  [THREE_GLB_FORMAT.type]: THREE_GLB_FORMAT.strategy,
  [THREE_FBX_FORMAT.type]: THREE_FBX_FORMAT.strategy,
}

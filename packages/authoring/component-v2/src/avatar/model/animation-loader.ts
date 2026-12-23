import type { AnimationClip } from 'three'
import { getThreeClips, parseThreeModel } from '../../threejs/core'
import type { AvatarAnimationSource } from '../components/avatar-types.js'

/** Resolves one Avatar animation from a resource prepared by the Three.js preload. */
export async function resolveAvatarAnimation(
  source: AvatarAnimationSource,
  fallbackName: string,
): Promise<AnimationClip> {
  const format = source.format ?? inferAnimationFormat(source.src)
  const clips = format === 'fbx'
    ? getThreeClips(source.src)
    : (await parseThreeModel(source.src)).animations
  const clip = selectClip(clips, source.clip, fallbackName)
  if (clip === undefined) {
    throw new Error(`Avatar animation "${fallbackName}" was not found in "${source.src}".`)
  }
  return normalizeClip(clip, format, source.scale)
}

/** Infers the supported animation container from one resource URL. */
function inferAnimationFormat(src: string): 'glb' | 'fbx' {
  const path = src.split(/[?#]/, 1)[0] ?? src
  return path.toLowerCase().endsWith('.fbx') ? 'fbx' : 'glb'
}

/** Selects one named or indexed clip, with a single-clip convenience fallback. */
function selectClip(
  clips: readonly AnimationClip[],
  selector: string | number | undefined,
  fallbackName: string,
): AnimationClip | undefined {
  if (typeof selector === 'number') return clips[Math.trunc(selector)]
  if (typeof selector === 'string') return clips.find((clip) => clip.name === selector)
  return clips.find((clip) => clip.name === fallbackName) ?? (clips.length === 1 ? clips[0] : undefined)
}

/** Clones one clip and adapts common Mixamo names and source units. */
function normalizeClip(
  sourceClip: AnimationClip,
  format: 'glb' | 'fbx',
  scale: number | undefined,
): AnimationClip {
  const clip = sourceClip.clone()
  const positionScale = scale ?? (format === 'fbx' ? 0.01 : 1)

  for (const track of clip.tracks) {
    track.name = track.name.replace(/^mixamorig:?/, '')
    if (!track.name.endsWith('.position') || positionScale === 1) continue
    for (let index = 0; index < track.values.length; index += 1) {
      track.values[index] = (track.values[index] ?? 0) * positionScale
    }
  }

  return clip
}

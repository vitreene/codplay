/**
 * Samples the animation clips of the avatar at any time. TalkingHead plays a
 * clip through a three.js mixer that advances by frame (`playAnimation`,
 * l. 4356-4440); here a clip is only read: the rotation or position of every
 * bone it animates at one moment, taken from the keyframe tracks.
 */
import type { AnimationClip, Interpolant } from 'three'
import type { ThreeRuntime } from '../../threejs/core'
import type { PoseValue } from '../rig/avatar-rig'
import { POSE_PROP_KEYS } from '../rig/pose-props'

type SampledTrack = Readonly<{ key: string; interpolant: Interpolant; rotation: boolean; value: PoseValue }>

type PreparedClip = Readonly<{ durationMs: number; tracks: readonly SampledTrack[]; values: Map<string, PoseValue> }>

const POSE_KEYS: ReadonlySet<string> = new Set(POSE_PROP_KEYS)

/** Reads clips by name. */
export class ClipSampler {
  private readonly prepared = new Map<string, PreparedClip>()

  /** Prepares every clip: the tracks the avatar's pose can take, each with its interpolant. */
  constructor(three: ThreeRuntime, clips: ReadonlyMap<string, AnimationClip>) {
    for (const [name, clip] of clips) {
      const tracks: SampledTrack[] = []
      for (const track of clip.tracks) {
        const rotation = track.name.endsWith('.quaternion')
        if (!POSE_KEYS.has(track.name) || !(rotation || track.name.endsWith('.position'))) continue
        const size = rotation ? 4 : 3
        const result = new Float32Array(size)
        tracks.push({
          key: track.name,
          interpolant: rotation
            ? new three.QuaternionLinearInterpolant(track.times, track.values, size, result)
            : new three.LinearInterpolant(track.times, track.values, size, result),
          rotation,
          value: rotation ? new three.Quaternion() : new three.Vector3(),
        })
      }
      this.prepared.set(name, {
        durationMs: clip.duration * 1000,
        tracks,
        values: new Map(tracks.map((track) => [track.key, track.value])),
      })
    }
  }

  /** Whether a clip of that name is loaded. */
  has(name: string): boolean {
    return this.prepared.has(name)
  }

  /** Length of a clip at speed 1, in ms. */
  durationMs(name: string): number {
    return this.prepared.get(name)!.durationMs
  }

  /** The pose properties a clip animates. */
  keys(name: string): readonly string[] {
    return this.prepared.get(name)!.tracks.map((track) => track.key)
  }

  /**
   * The pose of a clip `clipMs` after its start (already scaled by speed and
   * looped). The returned map is reused by the next call.
   */
  sample(name: string, clipMs: number): ReadonlyMap<string, PoseValue> {
    const clip = this.prepared.get(name)!
    const seconds = Math.min(clipMs, clip.durationMs) / 1000
    for (const { interpolant, rotation, value } of clip.tracks) {
      const result = interpolant.evaluate(seconds)
      if (rotation) (value as { set: (x: number, y: number, z: number, w: number) => void }).set(result[0]!, result[1]!, result[2]!, result[3]!)
      else (value as { set: (x: number, y: number, z: number) => void }).set(result[0]!, result[1]!, result[2]!)
    }
    return clip.values
  }
}

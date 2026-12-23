import { CLIP_FADE_IN_MS } from '../config/avatar-config'
import { poseProgress } from '../time/th-curves'

/** One clip playing on the avatar, from `startAt` until `endAt`. */
export class ClipRun {
  readonly name: string
  readonly startAt: number
  readonly speed: number
  readonly loop: boolean
  /** When the clip ends or is released; infinite while it runs. */
  endAt = Infinity
  /** How long a released clip keeps playing after `endAt`, slowing to a stop while it fades out; 0 once it has handed its pose over. */
  releaseMs = 0

  constructor(name: string, startAt: number, speed: number, loop: boolean) {
    this.name = name
    this.startAt = startAt
    this.speed = speed
    this.loop = loop
  }

  /** Whether the clip drives the pose at `timeMs`, released and slowing down included. */
  activeAt(timeMs: number): boolean {
    return timeMs >= this.startAt && timeMs < this.endAt + this.releaseMs
  }

  /** Whether the clip was released before `timeMs` and is still slowing down then. */
  releasingAt(timeMs: number): boolean {
    return timeMs > this.endAt && timeMs < this.endAt + this.releaseMs
  }

  /** How far into the clip `timeMs` is, in ms of the clip: looped, or held on the last frame. */
  clipMs(timeMs: number, durationMs: number): number {
    const elapsed = this.playedMs(timeMs) * this.speed
    return this.loop ? elapsed % durationMs : Math.min(elapsed, durationMs)
  }

  /**
   * The share of the clip in the pose: it fades in over the pose the avatar
   * had (`action.fadeIn(0.5)`, l. 4392), and once released fades out along a
   * pose transition of `releaseMs`.
   */
  weight(timeMs: number): number {
    const shown = Math.min(1, (Math.min(timeMs, this.endAt) - this.startAt) / CLIP_FADE_IN_MS)
    return timeMs <= this.endAt ? shown : shown * (1 - poseProgress(timeMs - this.endAt, this.releaseMs))
  }

  /** Time played at `timeMs`, at full speed until `endAt`, then at a speed falling evenly to 0 over `releaseMs`. */
  private playedMs(timeMs: number): number {
    if (timeMs <= this.endAt) return timeMs - this.startAt
    const after = Math.min(timeMs - this.endAt, this.releaseMs)
    return this.endAt - this.startAt + after - (after * after) / (2 * this.releaseMs)
  }

  /** When a clip that does not loop ends by itself. */
  naturalEnd(durationMs: number): number {
    return this.startAt + durationMs / this.speed
  }
}

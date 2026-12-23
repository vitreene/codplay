import { getAudioBuffer, getAudioContext } from '../../audio'
import { BaseComponent } from '../base-component'
import type { ComponentUpdateInput } from '../component-types'
import type { MediaComponentSurface } from '../component-surface-types'
import type { SoundInitial } from './sound-types'
import { WebAudioPlayback } from './web-audio-playback'

/** What media-sync sees of a sound whose source was not prepared: silent, paused, of unknown length. */
const SILENT_SURFACE: MediaComponentSurface = {
  seekTo: () => undefined,
  play: () => undefined,
  pause: () => undefined,
  stopAt: () => undefined,
  getCurrentTimeMs: () => 0,
  getDurationMs: () => null,
  isPaused: () => true,
}

/**
 * Logical component of one sound: it has no markup, plays the source decoded by
 * the preload through Web Audio, and is driven by media-sync like a media.
 */
export class SoundComponent extends BaseComponent<SoundInitial> {
  /** A sound projects nothing onto a node: it declares no service. */
  static readonly declaredServices = [] as const

  private playback: WebAudioPlayback | undefined

  /** Builds the playback from the preloaded buffer of the declared source, at its initial volume. */
  override initialize(): void {
    const buffer = getAudioBuffer(this.perso.initial.src)
    if (buffer !== undefined) this.playback = new WebAudioPlayback(getAudioContext(), buffer, this.perso.initial.volume)
  }

  /** A sound has no state to present: its volume and playback come from broadcasts. */
  update(_input: ComponentUpdateInput): void {
    // Nothing to project; media-sync drives the surface.
  }

  /** The media surface media-sync drives. */
  getSurface(): MediaComponentSurface {
    return this.playback ?? SILENT_SURFACE
  }

  /** Stops the sound at the final player teardown. */
  override destroy(): void {
    this.playback?.destroy()
    this.playback = undefined
  }
}

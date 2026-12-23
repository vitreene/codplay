import type { MediaComponentSurface } from '../component-surface-types'

/** Part of the audio context the playback uses; a test supplies its own. */
export type PlaybackContext = Pick<AudioContext, 'currentTime' | 'destination' | 'state' | 'createGain' | 'createBufferSource' | 'resume'>

/** A seek closer than this to the playing position does not restart the source. */
const SEEK_TOLERANCE_MS = 40

/** How long the scene waits for the audio output to start before it runs on its own clock, in ms. */
const OUTPUT_START_GRACE_MS = 1000

/**
 * Plays one decoded sound through the audio graph and publishes it as a media
 * surface, so media-sync drives it like any other media. The position is read
 * from the audio clock, which never steps back.
 */
export class WebAudioPlayback implements MediaComponentSurface {
  private readonly context: PlaybackContext
  private readonly buffer: AudioBuffer
  private readonly gain: GainNode
  /** Source currently playing; sources are single-use, each play makes a new one. */
  private source: AudioBufferSourceNode | null = null
  /** Context time at which the current source started. */
  private startedAtSeconds = 0
  /** Sound position, in ms, at which the current source started. */
  private startedAtMs = 0
  /** Position held while paused. */
  private pausedAtMs = 0
  private rate = 1
  private window: { startMs: number; endMs: number | null } = { startMs: 0, endMs: null }
  /** The output did not start within the grace period: the sound waits, paused, for a context that runs. */
  private awaitingOutput = false
  /** The context was asked to resume for the current request. */
  private resumeRequested = false
  /** Ends the wait for the output: a context still not running then counts as blocked. */
  private graceTimer: ReturnType<typeof setTimeout> | undefined = undefined

  /** Creates the playback and its gain stage at the starting volume, wired to the context output. */
  constructor(context: PlaybackContext, buffer: AudioBuffer, volume = 1) {
    this.context = context
    this.buffer = buffer
    this.gain = context.createGain()
    this.gain.gain.value = volume
    this.gain.connect(context.destination)
  }

  /**
   * Starts the sound at the held position. A browser starts the context only after a user
   * gesture: it is asked to resume and the source is scheduled at once, so nothing of the
   * beginning is lost; the scene waits for it on the audio clock, a slight latency. A context
   * still not running after the grace period counts as blocked: the source is dropped, the
   * scene runs on its own clock, and media-sync retries from the position it reaches.
   */
  play(): void {
    if (this.source !== null) return
    if (this.context.state === 'running') {
      this.dropRequest()
      this.startSource(this.pausedAtMs)
      return
    }
    this.requestResume()
    if (this.awaitingOutput) return
    this.startSource(this.pausedAtMs)
    this.graceTimer = setTimeout(() => this.giveUpOutput(), OUTPUT_START_GRACE_MS)
  }

  /** Holds the current position and stops the source; a pending request is dropped. */
  pause(): void {
    this.dropRequest()
    if (this.source === null) return
    this.pausedAtMs = this.getCurrentTimeMs()
    this.stopSource()
  }

  /** Moves to one position; a playing sound restarts there, a paused one only holds it. */
  seekTo(mediaMs: number): void {
    const target = this.clamp(mediaMs)
    if (this.source === null) {
      this.pausedAtMs = target
      return
    }
    if (Math.abs(this.getCurrentTimeMs() - target) <= SEEK_TOLERANCE_MS) return
    this.stopSource()
    this.startSource(target)
  }

  /** Stops the sound and holds one position. */
  stopAt(mediaMs: number): void {
    this.dropRequest()
    this.stopSource()
    this.pausedAtMs = this.clamp(mediaMs)
  }

  /** Reads the sound position from the audio clock, within the playback window. */
  getCurrentTimeMs(): number {
    if (this.source === null) return this.clamp(this.pausedAtMs)
    return this.clamp(this.startedAtMs + (this.context.currentTime - this.startedAtSeconds) * 1000 * this.rate)
  }

  /** Duration of the decoded sound. */
  getDurationMs(): number {
    return this.buffer.duration * 1000
  }

  /** Whether no source is playing: stopped, paused, or at its end. */
  isPaused(): boolean {
    return this.source === null
  }

  /** Whether the audio output did not start in time: the sound waits for it, paused. */
  isAwaitingOutput(): boolean {
    return this.awaitingOutput
  }

  /** Sets the window media-sync plays: positions and the source end stay within it. */
  setPlaybackWindow(startMs: number, endMs: number | null): void {
    this.window = { startMs: Math.max(0, startMs), endMs: endMs === null ? null : Math.max(startMs, endMs) }
  }

  /** Changes the speed; as with any resampled sound, the pitch follows. */
  setRate(rate: number): void {
    if (this.source === null) {
      this.rate = rate
      return
    }
    this.startedAtMs = this.getCurrentTimeMs()
    this.startedAtSeconds = this.context.currentTime
    this.rate = rate
    this.source.playbackRate.value = rate
  }

  /** Applies the transitioned properties; `volume` sets the gain of this sound. */
  applyTransition(values: Readonly<Record<string, number>>): void {
    if (values.volume !== undefined) this.gain.gain.value = Math.min(1, Math.max(0, values.volume))
  }

  /** Stops the source and releases the gain stage. */
  destroy(): void {
    this.dropRequest()
    this.stopSource()
    this.gain.disconnect()
  }

  /** Starts a new source at one position, ending at the window end. */
  private startSource(positionMs: number): void {
    const source = this.context.createBufferSource()
    source.buffer = this.buffer
    source.playbackRate.value = this.rate
    source.connect(this.gain)
    source.onended = () => this.onSourceEnded(source)
    const endMs = this.endMs()
    this.source = source
    this.startedAtSeconds = this.context.currentTime
    this.startedAtMs = positionMs
    source.start(0, positionMs / 1000, Math.max(0, endMs - positionMs) / 1000)
  }

  /** Asks the context to start, once per request: a blocked browser leaves it pending until a gesture. */
  private requestResume(): void {
    if (this.resumeRequested) return
    this.resumeRequested = true
    void this.context.resume()
  }

  /** The context did not start in time: holds the position the audio clock gave, without the source. */
  private giveUpOutput(): void {
    this.graceTimer = undefined
    if (this.source === null || this.context.state === 'running') return
    this.pausedAtMs = this.getCurrentTimeMs()
    this.stopSource()
    this.awaitingOutput = true
  }

  /** Forgets a pending play request, so the next play asks the context again. */
  private dropRequest(): void {
    clearTimeout(this.graceTimer)
    this.graceTimer = undefined
    this.awaitingOutput = false
    this.resumeRequested = false
  }

  /** Stops the current source without letting its end event count as a natural end. */
  private stopSource(): void {
    const source = this.source
    if (source === null) return
    this.source = null
    source.onended = null
    source.stop()
    source.disconnect()
  }

  /** A source that reached its end holds the sound at that end. */
  private onSourceEnded(source: AudioBufferSourceNode): void {
    if (source !== this.source) return
    this.source = null
    this.pausedAtMs = this.endMs()
  }

  /** End of what plays: the window end, or the sound's own end. */
  private endMs(): number {
    const duration = this.getDurationMs()
    return this.window.endMs === null ? duration : Math.min(this.window.endMs, duration)
  }

  /** Keeps one position within the window and the sound. */
  private clamp(mediaMs: number): number {
    return Math.min(this.endMs(), Math.max(this.window.startMs, mediaMs))
  }
}

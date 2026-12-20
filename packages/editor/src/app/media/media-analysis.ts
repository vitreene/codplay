import type { Waveform } from '@codplay/takes'

/** What the Editor knows of a sound or a video, computed once from its file and attached to the media. */
export type MediaAnalysis = Readonly<{
  waveform: Waveform
}>

/** Largest number of points a waveform may hold: a boundary against a body that is not an analysis. */
const MAX_WAVEFORM_POINTS = 8192

/** Tells whether an untrusted JSON value is an analysis the server accepts to store. */
export function isMediaAnalysis(value: unknown): value is MediaAnalysis {
  if (!isRecord(value) || !isRecord(value.waveform)) return false
  const { version, sampleRate, durationSec, points, min, max } = value.waveform
  return version === 1
    && isPositive(sampleRate)
    && typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec >= 0
    && Number.isInteger(points) && (points as number) > 0 && (points as number) <= MAX_WAVEFORM_POINTS
    && isSamples(min, points as number)
    && isSamples(max, points as number)
}

/** Tells whether a value is an array of `length` numbers between -1 and 1. */
function isSamples(value: unknown, length: number): boolean {
  return Array.isArray(value) && value.length === length && value.every((sample) => typeof sample === 'number' && sample >= -1 && sample <= 1)
}

/** Tells whether a value is a finite number above zero. */
function isPositive(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

/** Narrows an untrusted value to an object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

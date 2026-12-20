import { describe, expect, it } from 'vitest'
import { WaveformAnalyzer, type DecodedAudio } from '../src'

const SOUND = new Blob([new Uint8Array([0])])

/** A decoder that hands back the given channels, whatever the file. */
const decoding = (channels: Float32Array[], sampleRate = 1000) =>
  async (): Promise<DecodedAudio> => ({ channels, sampleRate })

describe('WaveformAnalyzer', () => {
  it('keeps the lowest and highest sample of each run, and gives the duration', async () => {
    // 8 samples in 4 points: runs of 2.
    const samples = Float32Array.from([0, 0.5, -0.25, 0.25, 1, -1, 0.125, 0.0625])
    const waveform = await new WaveformAnalyzer({ points: 4, decode: decoding([samples], 2000) }).analyze(SOUND)

    expect(waveform).toEqual({
      version: 1,
      sampleRate: 2000,
      durationSec: 0.004,
      points: 4,
      min: [0, -0.25, -1, 0.0625],
      max: [0.5, 0.25, 1, 0.125],
    })
  })

  it('mixes stereo with constant power', async () => {
    const left = Float32Array.from([0.5, 0.5])
    const right = Float32Array.from([0.5, -0.5])
    const waveform = await new WaveformAnalyzer({ points: 2, decode: decoding([left, right]) }).analyze(SOUND)

    expect(waveform.max[0]).toBeCloseTo(Math.SQRT2 * 0.5, 4)
    expect(waveform.max[1]).toBe(0)
  })

  it('clamps samples to the range of a waveform', async () => {
    const waveform = await new WaveformAnalyzer({ points: 1, decode: decoding([Float32Array.from([2, -3])]) }).analyze(SOUND)
    expect(waveform.min).toEqual([-1])
    expect(waveform.max).toEqual([1])
  })

  it('pads the points a short take does not reach with silence', async () => {
    const waveform = await new WaveformAnalyzer({ points: 4, decode: decoding([Float32Array.from([0.5])]) }).analyze(SOUND)
    expect(waveform.max).toEqual([0.5, 0, 0, 0])
    expect(waveform.min).toEqual([0.5, 0, 0, 0])
  })

  it('answers an empty take with a flat waveform of the requested size', async () => {
    const waveform = await new WaveformAnalyzer({ points: 3, decode: decoding([]) }).analyze(SOUND)
    expect(waveform).toMatchObject({ points: 3, durationSec: 0, min: [0, 0, 0], max: [0, 0, 0] })
  })

  it('has 2048 points by default', async () => {
    const waveform = await new WaveformAnalyzer({ decode: decoding([Float32Array.from([0.1])]) }).analyze(SOUND)
    expect(waveform.points).toBe(2048)
    expect(waveform.min).toHaveLength(2048)
  })
})

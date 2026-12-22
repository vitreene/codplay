/** The shape of a take's sound: one min/max pair per point, over the whole duration. */
export type Waveform = Readonly<{
  version: 1
  sampleRate: number
  durationSec: number
  points: number
  min: number[]
  max: number[]
}>

/** A decoded take: one array of samples, between -1 and 1, per channel. */
export type DecodedAudio = Readonly<{
  channels: readonly Float32Array[]
  sampleRate: number
}>

export type WaveformAnalyzerOptions = Readonly<{
  /** Number of min/max pairs, 2048 by default. */
  points?: number
  /** Rate the take is decoded at, 22 050 Hz by default: enough for a shape, and cheap. */
  sampleRate?: number
  /** Decodes a take; the browser's `AudioContext` by default. A caller can pass its own, for a test. */
  decode?: (audio: Blob, sampleRate: number) => Promise<DecodedAudio>
}>

const DEFAULT_POINTS = 2048
const DEFAULT_SAMPLE_RATE = 22_050

/** Computes the waveform of a take: decode, mix to mono, then reduce to min/max points. */
export class WaveformAnalyzer {
  private readonly points: number
  private readonly sampleRate: number
  private readonly decode: (audio: Blob, sampleRate: number) => Promise<DecodedAudio>

  constructor(options: WaveformAnalyzerOptions = {}) {
    this.points = options.points ?? DEFAULT_POINTS
    this.sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE
    this.decode = options.decode ?? decodeWithAudioContext
  }

  /** Returns the waveform of an audio or video file. */
  async analyze(audio: Blob): Promise<Waveform> {
    const decoded = await this.decode(audio, this.sampleRate)
    const mono = mixToMono(decoded.channels)
    const { min, max } = reduceToMinMax(mono, this.points)
    return {
      version: 1,
      sampleRate: decoded.sampleRate,
      durationSec: Number((mono.length / decoded.sampleRate).toFixed(3)),
      points: this.points,
      min,
      max,
    }
  }
}

/** Decodes a file with the browser, resampled to the requested rate. */
async function decodeWithAudioContext(audio: Blob, sampleRate: number): Promise<DecodedAudio> {
  const context = new AudioContext({ sampleRate })
  try {
    const buffer = await context.decodeAudioData(await audio.arrayBuffer())
    return {
      channels: Array.from({ length: buffer.numberOfChannels }, (_value, channel) => buffer.getChannelData(channel)),
      sampleRate: buffer.sampleRate,
    }
  } finally {
    void context.close()
  }
}

/** Keeps a mono take as is; mixes the first two channels of a stereo one with constant power. */
function mixToMono(channels: readonly Float32Array[]): Float32Array {
  const [left, right] = channels
  if (left === undefined) return new Float32Array()
  if (right === undefined) return left
  const mono = new Float32Array(left.length)
  for (let index = 0; index < left.length; index += 1) mono[index] = (Math.SQRT2 * (left[index] + right[index])) / 2
  return mono
}

/** Splits the samples into equal runs, one per point, and keeps the lowest and highest of each. */
function reduceToMinMax(samples: Float32Array, points: number): Pick<Waveform, 'min' | 'max'> {
  const min = new Array<number>(points).fill(0)
  const max = new Array<number>(points).fill(0)
  const runLength = Math.max(1, Math.ceil(samples.length / points))
  for (let point = 0; point < points; point += 1) {
    const start = point * runLength
    if (start >= samples.length) break
    const end = Math.min(samples.length, start + runLength)
    let lowest = 1
    let highest = -1
    for (let index = start; index < end; index += 1) {
      const sample = Math.max(-1, Math.min(1, samples[index]))
      if (sample < lowest) lowest = sample
      if (sample > highest) highest = sample
    }
    min[point] = Number(lowest.toFixed(4))
    max[point] = Number(highest.toFixed(4))
  }
  return { min, max }
}

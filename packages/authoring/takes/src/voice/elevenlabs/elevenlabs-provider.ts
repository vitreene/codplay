import type { AudioAlignment, AudioTranscript } from '../../audio/types'
import { alignAudioToText } from './forced-alignment'
import { requestElevenLabs, type ElevenLabsSend } from './request'
import { transcribeAudio } from './speech-to-text'
import { generateSpeechWithTimestamps, type GeneratedSpeech } from './text-to-speech'
import { transformVoice } from './voice-transformation'
import {
  DEFAULT_ELEVENLABS_VOICE_ID,
  DEFAULT_ELEVENLABS_VOICES,
  loadElevenLabsVoices,
  type ElevenLabsVoice,
} from './voices'

export type ElevenLabsModelId = 'eleven_multilingual_v2' | 'eleven_flash_v2_5' | 'eleven_turbo_v2_5'

export type ElevenLabsProviderOptions = Readonly<{
  /** Network function, `fetch` by default; a caller can pass its own to observe the requests. */
  fetch?: typeof fetch
}>

/**
 * The ElevenLabs operations on a voice take, for one API key: speech synthesis with timings,
 * speech recognition, forced alignment of a transcript, voice transformation and the voice
 * list. Each operation is a paid request: call it once per need. Errors are already worded for
 * the author (missing key, missing permission, credits, rate limit).
 */
export class ElevenLabsProvider {
  /** The voices offered before the account list is loaded. */
  static readonly presetVoices: readonly ElevenLabsVoice[] = DEFAULT_ELEVENLABS_VOICES
  /** The preset voice selected first. */
  static readonly defaultVoiceId = DEFAULT_ELEVENLABS_VOICE_ID

  private readonly send: ElevenLabsSend

  constructor(apiKey: string, options: ElevenLabsProviderOptions = {}) {
    const fetchFn = options.fetch ?? ((input, init) => fetch(input, init))
    this.send = (url, operation, init) => requestElevenLabs(url, apiKey, operation, init, fetchFn)
  }

  /** Lists every voice of the account. */
  listVoices(): Promise<readonly ElevenLabsVoice[]> {
    return loadElevenLabsVoices(this.send)
  }

  /** Recognizes the text of a take, without word timings. */
  transcribe(audio: Blob, fileName: string): Promise<AudioTranscript> {
    return transcribeAudio(this.send, audio, fileName)
  }

  /** Aligns an author-supplied transcript on a take, by character and by word. */
  align(audio: Blob, fileName: string, text: string): Promise<AudioAlignment> {
    return alignAudioToText(this.send, audio, fileName, text)
  }

  /** Speaks a text with a voice and returns the MP3 with its character and word timings. */
  generateSpeech(voiceId: string, text: string, modelId: ElevenLabsModelId): Promise<GeneratedSpeech> {
    return generateSpeechWithTimestamps(this.send, voiceId, text, modelId)
  }

  /** Converts a take to another voice; the source take is not replaced. */
  transformVoice(voiceId: string, audio: Blob, fileName: string): Promise<Blob> {
    return transformVoice(this.send, voiceId, audio, fileName)
  }
}

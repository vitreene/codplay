/**
 * `temp` — compatibility layer over `@codplay/takes`, which now owns the ElevenLabs operations
 * `audio-capture` used to hold. It keeps the former function names so the panel and the public
 * exports do not change. Scope: this package only. Removal condition: the panel calls
 * `ElevenLabsProvider` and `ElevenLabsKeyStore` directly, in the review of the Avatar
 * compatibility layer.
 */
import {
  ElevenLabsKeyStore,
  ElevenLabsProvider,
  type AudioAlignment,
  type AudioTranscript,
  type ElevenLabsModelId,
  type ElevenLabsVoice,
  type GeneratedSpeech,
} from '@codplay/takes'

export type { AudioAlignment, AudioCharacter, AudioTranscript, AudioWord } from '@codplay/takes'
export type { ElevenLabsVoice, GeneratedSpeech }

export const DEFAULT_ELEVENLABS_VOICES = ElevenLabsProvider.presetVoices
export const DEFAULT_ELEVENLABS_VOICE_ID = ElevenLabsProvider.defaultVoiceId

const keyStore = new ElevenLabsKeyStore()

export const loadRememberedElevenLabsApiKey = (): string | null => keyStore.load()
export const rememberElevenLabsApiKey = (apiKey: string): boolean => keyStore.remember(apiKey)
export const clearRememberedElevenLabsApiKey = (): boolean => keyStore.clear()

export const loadElevenLabsVoices = (apiKey: string): Promise<readonly ElevenLabsVoice[]> =>
  new ElevenLabsProvider(apiKey).listVoices()

export const transcribeAudio = (apiKey: string, audio: Blob, fileName: string): Promise<AudioTranscript> =>
  new ElevenLabsProvider(apiKey).transcribe(audio, fileName)

export const alignAudioToText = (apiKey: string, audio: Blob, fileName: string, text: string): Promise<AudioAlignment> =>
  new ElevenLabsProvider(apiKey).align(audio, fileName, text)

export const generateSpeechWithTimestamps = (
  apiKey: string,
  voiceId: string,
  text: string,
  modelId: ElevenLabsModelId,
): Promise<GeneratedSpeech> => new ElevenLabsProvider(apiKey).generateSpeech(voiceId, text, modelId)

export const transformVoice = (apiKey: string, voiceId: string, audio: Blob, fileName: string): Promise<Blob> =>
  new ElevenLabsProvider(apiKey).transformVoice(voiceId, audio, fileName)

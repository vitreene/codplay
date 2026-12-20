export type { AudioAlignment, AudioCharacter, AudioTranscript, AudioWord } from './audio/types'
export { ElevenLabsKeyStore } from './voice/elevenlabs/api-key-store'
export {
  ElevenLabsProvider,
  type ElevenLabsModelId,
  type ElevenLabsProviderOptions,
} from './voice/elevenlabs/elevenlabs-provider'
export type { GeneratedSpeech } from './voice/elevenlabs/text-to-speech'
export type { ElevenLabsVoice } from './voice/elevenlabs/voices'
export {
  WaveformAnalyzer,
  type DecodedAudio,
  type Waveform,
  type WaveformAnalyzerOptions,
} from './waveform/waveform'

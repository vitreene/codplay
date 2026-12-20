/// <reference path="./jsx.d.ts" />

export {
  alignAudioToText,
  clearRememberedElevenLabsApiKey,
  generateSpeechWithTimestamps,
  loadElevenLabsVoices,
  loadRememberedElevenLabsApiKey,
  rememberElevenLabsApiKey,
  transcribeAudio,
  transformVoice,
  type AudioAlignment,
  type AudioCharacter,
  type AudioTranscript,
  type AudioWord,
  type ElevenLabsVoice,
  type GeneratedSpeech,
} from './takes-compat'
export { registerAudioCaptureElement, type AudioCaptureInsertEventDetail } from './ui/audio-capture-element'
export {
  startHeadMotionCapture,
  type HeadMotionCaptureOptions,
  type HeadMotionCaptureSession,
  type HeadMotionSample,
  type HeadMotionValues,
} from './head-tracking/head-motion-tracker'
export type { HeadMotionRivePreviewConfig } from './head-tracking/head-motion-rive-preview'

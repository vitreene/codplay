# Takes

`@codplay/takes` processes media takes: the recordings, imports and generated
voices that an avatar or a narrated scene is built from. Each aspect of a take is
handled by its own class, with no user interface: an application brings its own.

Today it handles the voice with ElevenLabs. Waveform analysis, speech recognition
by word, lip-sync and camera capture join it later.

## Voice with ElevenLabs

```ts
import { ElevenLabsKeyStore, ElevenLabsProvider } from '@codplay/takes'

// The key stays in memory; the store remembers it in this browser only on request.
const keyStore = new ElevenLabsKeyStore()
const provider = new ElevenLabsProvider(keyStore.load() ?? 'xi-…')

// Speak a text: an MP3 with the timing of every character and word.
const speech = await provider.generateSpeech(
  ElevenLabsProvider.defaultVoiceId,
  'Bonjour tout le monde',
  'eleven_flash_v2_5',
)
speech.words // [{ text: 'Bonjour', start: 0, end: 0.42 }, …] (seconds)

// Align a transcript on a recording you already have.
const alignment = await provider.align(recording, 'take.wav', 'Bonjour tout le monde')
```

Every operation is a paid request: call it once per need. Errors are worded for the
author (missing key or permission, credits, rate limit) and never repeat the key.
Pass `{ fetch }` as second argument of the provider to observe the requests, for
example in a test.

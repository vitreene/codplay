import { describe, expect, it } from 'vitest'
import { ElevenLabsProvider } from '../src'
import { jsonResponse, scriptedFetch } from './fetch-fixture'

const AUDIO = new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/wav' })

/** Character timings of "Bonjour toi", one second per word. */
const BONJOUR_TOI = {
  characters: [...'Bonjour toi'],
  character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 1, 1.1, 1.2],
  character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 1.1, 1.2, 1.3],
}

describe('ElevenLabsProvider', () => {
  describe('generateSpeech', () => {
    it('returns the MP3, its characters and its words, and sends the key and the model', async () => {
      const { fetch, seen } = scriptedFetch(jsonResponse({
        audio_base64: btoa('mp3-bytes'),
        alignment: BONJOUR_TOI,
      }))
      const speech = await new ElevenLabsProvider('secret', { fetch }).generateSpeech('voice/1', '  Bonjour toi ', 'eleven_flash_v2_5')

      expect(speech.audio.type).toBe('audio/mpeg')
      expect(speech.audio.size).toBe('mp3-bytes'.length)
      expect(speech.transcript).toBe('Bonjour toi')
      expect(speech.characters).toHaveLength(11)
      expect(speech.words).toEqual([
        { text: 'Bonjour', start: 0, end: 0.7 },
        { text: 'toi', start: 1, end: 1.3 },
      ])
      expect(seen).toHaveLength(1)
      expect(seen[0].url).toContain('/v1/text-to-speech/voice%2F1/with-timestamps')
      expect(seen[0].headers.get('xi-api-key')).toBe('secret')
      expect(JSON.parse(String(seen[0].init.body))).toEqual({ text: 'Bonjour toi', model_id: 'eleven_flash_v2_5' })
    })

    it('refuses an empty text before any request', async () => {
      const { fetch, seen } = scriptedFetch()
      await expect(new ElevenLabsProvider('secret', { fetch }).generateSpeech('v', '   ', 'eleven_flash_v2_5')).rejects.toThrow('texte à prononcer')
      expect(seen).toHaveLength(0)
    })

    it('rejects timings whose arrays disagree', async () => {
      const { fetch } = scriptedFetch(jsonResponse({
        audio_base64: btoa('x'),
        alignment: { ...BONJOUR_TOI, character_end_times_seconds: [0.1] },
      }))
      await expect(new ElevenLabsProvider('secret', { fetch }).generateSpeech('v', 'Bonjour toi', 'eleven_flash_v2_5')).rejects.toThrow('illisible')
    })
  })

  describe('align', () => {
    it('groups the aligned characters into timed words', async () => {
      const { fetch, seen } = scriptedFetch(jsonResponse({
        characters: [
          { text: 'A', start: 0, end: 0.2 },
          { text: 'b', start: 0.2, end: 0.4 },
          { text: ' ', start: 0.4, end: 0.5 },
          { text: 'c', start: 0.5, end: 0.9 },
        ],
      }))
      const alignment = await new ElevenLabsProvider('secret', { fetch }).align(AUDIO, 'take.wav', ' Ab c ')

      expect(alignment.words).toEqual([
        { text: 'Ab', start: 0, end: 0.4 },
        { text: 'c', start: 0.5, end: 0.9 },
      ])
      expect((seen[0].init.body as FormData).get('text')).toBe('Ab c')
    })

    it('refuses an empty transcript before any request', async () => {
      const { fetch, seen } = scriptedFetch()
      await expect(new ElevenLabsProvider('secret', { fetch }).align(AUDIO, 'take.wav', ' ')).rejects.toThrow('texte à aligner')
      expect(seen).toHaveLength(0)
    })

    it('rejects an answer without characters', async () => {
      const { fetch } = scriptedFetch(jsonResponse({ words: [] }))
      await expect(new ElevenLabsProvider('secret', { fetch }).align(AUDIO, 'take.wav', 'a')).rejects.toThrow('incomplet')
    })
  })

  describe('transcribe', () => {
    it('asks for the text only and returns it', async () => {
      const { fetch, seen } = scriptedFetch(jsonResponse({ text: 'bonjour' }))
      const transcript = await new ElevenLabsProvider('secret', { fetch }).transcribe(AUDIO, 'take.wav')

      expect(transcript).toEqual({ text: 'bonjour' })
      const form = seen[0].init.body as FormData
      expect(form.get('model_id')).toBe('scribe_v2')
      expect(form.get('timestamps_granularity')).toBe('none')
    })
  })

  describe('transformVoice', () => {
    it('returns the converted audio with the type of the answer', async () => {
      const { fetch, seen } = scriptedFetch(new Response(new Uint8Array([9, 9]), { headers: { 'content-type': 'audio/mpeg' } }))
      const audio = await new ElevenLabsProvider('secret', { fetch }).transformVoice('voice-1', AUDIO, 'take.wav')

      expect(audio.size).toBe(2)
      expect(audio.type).toBe('audio/mpeg')
      expect(seen[0].url).toContain('/v1/voice-changer/voice-1')
    })

    it('rejects an empty answer', async () => {
      const { fetch } = scriptedFetch(new Response(new Uint8Array(), { headers: { 'content-type': 'audio/mpeg' } }))
      await expect(new ElevenLabsProvider('secret', { fetch }).transformVoice('voice-1', AUDIO, 'take.wav')).rejects.toThrow('vide')
    })
  })

  describe('listVoices', () => {
    it('follows the pagination to the last page', async () => {
      const { fetch, seen } = scriptedFetch(
        jsonResponse({ voices: [{ voice_id: 'a', name: 'A' }], has_more: true, next_page_token: 'page-2' }),
        jsonResponse({ voices: [{ voice_id: 'b', name: 'B' }, { nope: true }], has_more: false }),
      )
      const voices = await new ElevenLabsProvider('secret', { fetch }).listVoices()

      expect(voices).toEqual([{ voiceId: 'a', name: 'A' }, { voiceId: 'b', name: 'B' }])
      expect(new URL(seen[1].url).searchParams.get('next_page_token')).toBe('page-2')
    })

    it('stops on a page token it has already followed', async () => {
      const looping = { voices: [{ voice_id: 'a', name: 'A' }], has_more: true, next_page_token: 'same' }
      const { fetch } = scriptedFetch(jsonResponse(looping), jsonResponse(looping))
      await expect(new ElevenLabsProvider('secret', { fetch }).listVoices()).rejects.toThrow('pagination')
    })

    it('rejects an account without voice', async () => {
      const { fetch } = scriptedFetch(jsonResponse({ voices: [], has_more: false }))
      await expect(new ElevenLabsProvider('secret', { fetch }).listVoices()).rejects.toThrow('Aucune voix')
    })
  })

  describe('errors', () => {
    it('refuses an empty key before any request', async () => {
      const { fetch, seen } = scriptedFetch()
      await expect(new ElevenLabsProvider('  ', { fetch }).listVoices()).rejects.toThrow('clé API')
      expect(seen).toHaveLength(0)
    })

    it('names the missing permission', async () => {
      const { fetch } = scriptedFetch(jsonResponse({ detail: { status: 'missing_permissions', message: 'The API key is missing the permission speech_to_text' } }, 401))
      await expect(new ElevenLabsProvider('secret', { fetch }).transcribe(AUDIO, 'take.wav')).rejects.toThrow('permission « speech_to_text » manquante')
    })

    it.each([
      [401, {}, 'refusé l’authentification'],
      [402, {}, 'pas assez de crédits'],
      [429, {}, 'limite actuellement'],
      [500, { detail: { message: 'boom' } }, 'boom'],
    ])('words the status %i', async (status, body, expected) => {
      const { fetch } = scriptedFetch(jsonResponse(body, status))
      await expect(new ElevenLabsProvider('secret', { fetch }).transcribe(AUDIO, 'take.wav')).rejects.toThrow(expected)
    })

    it('never repeats the key in a provider message', async () => {
      const { fetch } = scriptedFetch(jsonResponse({ detail: { message: 'bad key secret-key-123' } }, 500))
      const failure = await new ElevenLabsProvider('secret-key-123', { fetch }).transcribe(AUDIO, 'take.wav').catch((error: Error) => error)
      expect(String(failure)).not.toContain('secret-key-123')
      expect(String(failure)).toContain('[clé masquée]')
    })

    it('words a network failure', async () => {
      const { fetch } = scriptedFetch(new TypeError('offline'))
      await expect(new ElevenLabsProvider('secret', { fetch }).transcribe(AUDIO, 'take.wav')).rejects.toThrow('connexion à ElevenLabs a échoué')
    })
  })

  it('offers the preset voices, George first selected', () => {
    expect(ElevenLabsProvider.presetVoices).toHaveLength(10)
    expect(ElevenLabsProvider.presetVoices.some(({ voiceId }) => voiceId === ElevenLabsProvider.defaultVoiceId)).toBe(true)
  })
})

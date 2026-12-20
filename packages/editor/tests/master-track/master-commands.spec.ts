import { describe, expect, it } from 'vitest'
import { runCommand } from '../../src/app/commands/facade'
import type { EditorScene } from '../../src/app/commands/types'
import { clearMaster, masterEndMs, placeMaster, setSceneDuration } from '../../src/master-track/master-commands'

/** An empty scene whose author set 5 s. */
function sceneOfFiveSeconds(): EditorScene {
  return {
    id: 'scene',
    meta: { title: 'Scene', durationMs: 5_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [], contents: {}, decors: {}, zones: {}, markerTracks: {},
  }
}

const SOUND = { id: 'range-1', mediaId: 'media-1', source: '/api/media/media-1.mp3', durationMs: 47_000 }

describe('master track commands', () => {
  it('lays a sound on the track and gives the scene its duration, keeping the one of the author', () => {
    const scene = placeMaster(sceneOfFiveSeconds(), SOUND)

    expect(scene.masterTrack).toEqual({ ranges: [{ ...SOUND, startMs: 0 }] })
    expect(scene.meta).toMatchObject({ durationMs: 47_000, durationSource: 'audio-primary', authorDurationMs: 5_000 })
    expect(masterEndMs(scene)).toBe(47_000)
  })

  it('refuses a second sound and a sound without duration', () => {
    const scene = placeMaster(sceneOfFiveSeconds(), SOUND)
    expect(() => placeMaster(scene, { ...SOUND, id: 'range-2' })).toThrow('already holds a sound')
    expect(() => placeMaster(sceneOfFiveSeconds(), { ...SOUND, durationMs: 0 })).toThrow('no duration')
  })

  it('clears the sound and gives the scene back the duration of the author', () => {
    const cleared = clearMaster(placeMaster(sceneOfFiveSeconds(), SOUND), { rangeId: 'range-1' })

    expect(cleared).toEqual(sceneOfFiveSeconds())
    expect(masterEndMs(cleared)).toBeNull()
  })

  it('refuses to clear a sound that is not on the track', () => {
    expect(() => clearMaster(sceneOfFiveSeconds(), { rangeId: 'range-1' })).toThrow('no sound')
  })

  it('sets the duration of the scene while no sound conducts it', () => {
    expect(setSceneDuration(sceneOfFiveSeconds(), { durationMs: 9_000 }).meta.durationMs).toBe(9_000)
  })

  it('keeps the duration of the sound when the author sets one, and uses it once the sound is cleared', () => {
    const placed = setSceneDuration(placeMaster(sceneOfFiveSeconds(), SOUND), { durationMs: 9_000 })
    expect(placed.meta).toMatchObject({ durationMs: 47_000, authorDurationMs: 9_000 })

    expect(clearMaster(placed, { rangeId: 'range-1' }).meta).toMatchObject({ durationMs: 9_000, durationSource: 'arbitrary' })
  })

  it('runs through the command facade, the one way to write the document', () => {
    const placed = runCommand(sceneOfFiveSeconds(), { name: 'placeMaster', args: SOUND })
    expect(placed.meta.durationMs).toBe(47_000)
    expect(runCommand(placed, { name: 'clearMaster', args: { rangeId: 'range-1' } })).toEqual(sceneOfFiveSeconds())
  })
})

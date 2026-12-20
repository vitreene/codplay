import { describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { masterPersoId } from '../../src/builder-v2/master-persos'
import type { EditorScene } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/** A scene with a sound of 47 s on its master track and no item. */
function sceneWithMaster(startMs = 0): EditorScene {
  return {
    id: 'scene-master',
    meta: { title: 'Master', durationMs: 47_000 + startMs, durationSource: 'audio-primary', authorDurationMs: 5_000, timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [], contents: {}, decors: {}, zones: {}, markerTracks: {},
    masterTrack: { ranges: [{ id: 'range-1', mediaId: 'media-1', source: '/api/media/media-1.mp3', startMs, durationMs: 47_000 }] },
  }
}

describe('the master track in the build', () => {
  it('plays each sound with a native media that conducts the clock, started at its place in the scene', () => {
    const result = buildSceneDocV2(sceneWithMaster(2_000))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const story = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!
    const perso = story.persos.find((candidate) => candidate.id === masterPersoId('range-1'))!

    expect(perso.type).toBe('media')
    expect(perso.initial).toMatchObject({ tag: 'video', src: '/api/media/media-1.mp3', sync: 'master' })
    expect(perso.actions).toEqual({ 'master-range-1-start': { broadcast: { type: 'START' } } })
    expect(story.eventimes).toContainEqual({ name: 'master-range-1-start', startAt: 2_000 + result.preRollMs })
    expect(result.durationMs).toBe(49_000)
  })

  it('builds nothing without a master', () => {
    const scene = sceneWithMaster()
    delete scene.masterTrack
    const result = buildSceneDocV2(scene)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.some((perso) => perso.id.startsWith('master-'))).toBe(false)
  })

  it('compiles in CodPlay and exposes the sound to its resources', () => {
    const result = buildSceneDocV2(sceneWithMaster())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS })
    const compiled = codplay.build({ scene: result.sceneDoc })
    expect(compiled.ok).toBe(true)
    if (!compiled.ok) return
    expect(compiled.compiledScene.resources.entries).toContainEqual(expect.objectContaining({ url: '/api/media/media-1.mp3' }))
    codplay.destroy()
  })
})

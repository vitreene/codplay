import { describe, expect, it } from 'vitest'
import { createCoreRuntimeCatalog } from '../../../src/runtime/catalog'
import { SceneBuilder } from '../../../src/scene/compiled'
import type { SceneDoc } from '../../../src/scene/types'

/** Builds one scene whose persos are declared by the test, through the core validation catalog. */
function build(persos: SceneDoc['stories'][string]['persos']) {
  const scene: SceneDoc = { id: 'sound-build', stories: { main: { id: 'main', persos } } }
  return new SceneBuilder(createCoreRuntimeCatalog().validationSnapshot()).build(scene)
}

/** The error codes of a failed build. */
function errorCodes(result: ReturnType<typeof build>): readonly string[] {
  return result.diagnostics.errors.map((entry) => entry.code)
}

describe('sound perso: build', () => {
  it('types the source of a sound as audio-buffer and a media source by its extension', () => {
    const result = build([
      { id: 'voice', type: 'sound', initial: { src: '/voice.mp3', sync: 'master' }, actions: {} },
      { id: 'clip', type: 'media', initial: { src: '/clip.mp3', tag: 'audio' }, actions: {} },
      { id: 'film', type: 'media', initial: { src: '/film.mp4' }, actions: {} },
    ])

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Sound fixture did not compile')
    expect(Object.fromEntries(result.compiledScene.resources.entries.map((entry) => [entry.url, entry.type])))
      .toEqual({ '/voice.mp3': 'audio-buffer', '/clip.mp3': 'audio', '/film.mp4': 'video' })
  })

  it('lists the source of a sound among the resources the scene requires', () => {
    const result = build([{ id: 'voice', type: 'sound', initial: { src: '/voice.mp3' }, actions: {} }])
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Sound fixture did not compile')
    expect(result.compiledScene.requirements.resources).toEqual(['/voice.mp3'])
  })

  it('gives audio-buffer to a URL shared with a media perso', () => {
    const result = build([
      { id: 'clip', type: 'media', initial: { src: '/shared.mp3', tag: 'audio' }, actions: {} },
      { id: 'voice', type: 'sound', initial: { src: '/shared.mp3' }, actions: {} },
    ])

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Sound fixture did not compile')
    expect(result.compiledScene.resources.entries.map((entry) => entry.type)).toEqual(['audio-buffer'])
  })

  it.each(['independent', 'free', 1])('rejects the clock mode %s of a sound', (sync) => {
    expect(errorCodes(build([{ id: 'voice', type: 'sound', initial: { src: '/v.mp3', sync } as never, actions: {} }])))
      .toContain('AUTHOR_SOUND_SYNC_INVALID')
  })

  it('refuses a sound without source and an action that changes its initial configuration', () => {
    expect(errorCodes(build([{ id: 'voice', type: 'sound', initial: {} as never, actions: {} }]))).toContain('AUTHOR_SOUND_SRC_INVALID')
    expect(errorCodes(build([{ id: 'voice', type: 'sound', initial: { src: '/v.mp3' }, actions: { go: { src: '/w.mp3' } as never } }])))
      .toContain('AUTHOR_SOUND_INITIAL_ONLY')
  })
})

describe('sound perso: initial volume', () => {
  it('keeps an initial volume from 0 to 1 in the compiled declaration', () => {
    const result = build([{ id: 'music', type: 'sound', initial: { src: '/m.mp3', volume: 0.5 }, actions: {} }])
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error('Sound fixture did not compile')
    expect(result.compiledScene.scene.stories.main!.persos[0]!.initial).toMatchObject({ volume: 0.5 })
  })

  it.each([-0.1, 1.5, '0.5'])('refuses the initial volume %s', (volume) => {
    expect(errorCodes(build([{ id: 'music', type: 'sound', initial: { src: '/m.mp3', volume } as never, actions: {} }])))
      .toContain('AUTHOR_SOUND_VOLUME_INVALID')
  })

  it('refuses a volume carried by an action: the volume changes by transition', () => {
    expect(errorCodes(build([{ id: 'music', type: 'sound', initial: { src: '/m.mp3' }, actions: { go: { volume: 0.2 } as never } }])))
      .toContain('AUTHOR_SOUND_INITIAL_ONLY')
  })
})

describe('broadcast: type and transition', () => {
  const sound = (broadcast: Record<string, unknown>) => build([
    { id: 'voice', type: 'sound', initial: { src: '/v.mp3' }, actions: { go: { broadcast } } },
  ])

  it('accepts a transition alone, a type alone, and both', () => {
    const volume = { volume: { to: 0.3, duration: 500, ease: 'inQuad' } }
    expect(sound({ transition: volume }).ok).toBe(true)
    expect(sound({ type: 'START' }).ok).toBe(true)
    expect(sound({ type: 'STOP', transition: { volume: { from: 1, to: 0, duration: 800 } } }).ok).toBe(true)
  })

  it('refuses RESUME, which only a media perso accepts', () => {
    expect(errorCodes(sound({ type: 'RESUME' }))).toContain('AUTHOR_MEDIA_BROADCAST_TYPE_INVALID')
  })

  it('refuses a broadcast with neither a type nor a transition', () => {
    expect(errorCodes(sound({}))).toContain('AUTHOR_MEDIA_BROADCAST_EMPTY')
  })

  it('refuses the former transition form and invalid animations', () => {
    expect(errorCodes(sound({ transition: { from: { volume: 0 }, to: { volume: 1 }, duration: 1000 } })))
      .toContain('AUTHOR_MEDIA_BROADCAST_TRANSITION_PROPERTY_INVALID')
    expect(errorCodes(sound({ transition: { volume: { to: 0.3, duration: 0 } } })))
      .toContain('AUTHOR_MEDIA_BROADCAST_TRANSITION_VALUES_INVALID')
    expect(errorCodes(sound({ transition: { volume: { to: 'low', duration: 500 } } })))
      .toContain('AUTHOR_MEDIA_BROADCAST_TRANSITION_VALUES_INVALID')
    expect(errorCodes(sound({ transition: { volume: { to: 0.3, duration: 500, ease: 'nowhere' } } })))
      .toContain('AUTHOR_MEDIA_BROADCAST_TRANSITION_EASE_INVALID')
  })

  it('applies the same rules to a media perso', () => {
    const result = build([
      { id: 'clip', type: 'media', initial: { src: '/clip.mp3' }, actions: { go: { broadcast: { transition: { volume: { to: 0, duration: 500 } } } } } },
    ])
    expect(result.ok).toBe(true)
  })
})

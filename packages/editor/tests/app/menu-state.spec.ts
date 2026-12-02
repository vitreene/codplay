import { describe, expect, it } from 'vitest'
import { filterScenes } from '../../src/app/layout/menu-state'

describe('filterScenes', () => {
  const scenes = [{ title: 'Démo Anime.js' }, { title: 'Rotation — scène neuve' }, { title: 'Test 3d' }]

  it('keeps every scene when nothing is typed, or only spaces', () => {
    expect(filterScenes(scenes, '')).toEqual(scenes)
    expect(filterScenes(scenes, '   ')).toEqual(scenes)
  })

  it('matches a part of the title, whatever the case and the accents', () => {
    expect(filterScenes(scenes, 'demo').map((scene) => scene.title)).toEqual(['Démo Anime.js'])
    expect(filterScenes(scenes, 'SCENE').map((scene) => scene.title)).toEqual(['Rotation — scène neuve'])
  })

  it('returns nothing when no title matches', () => {
    expect(filterScenes(scenes, 'zzz')).toEqual([])
  })
})

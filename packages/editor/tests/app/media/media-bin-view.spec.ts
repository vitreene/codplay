import { describe, expect, it } from 'vitest'
import { mediaBinGroups } from '../../../src/app/media/media-bin-view'
import type { StoredMedia } from '../../../src/app/media/media-types'

/** A catalogue entry owned by `sceneIds`. */
function media(id: string, kind: StoredMedia['kind'], sceneIds: string[]): StoredMedia {
  return { id, name: id, kind, mimeType: `${kind}/x`, size: 1, width: null, height: null, url: `/api/media/${id}`, sceneIds }
}

describe('media bin groups', () => {
  const catalogue = [media('a', 'image', ['one']), media('b', 'video', ['one']), media('c', 'image', ['two']), media('d', 'audio', [])]
  const names = (scope: 'scene' | 'all', sceneId: string | null) => mediaBinGroups(catalogue, sceneId, scope).map((group) => [group.kind, group.media.map((item) => item.id)])

  it('groups by kind, in catalogue order, with no empty group', () => {
    expect(names('all', 'one')).toEqual([['image', ['a', 'c']], ['video', ['b']], ['audio', ['d']]])
  })

  it('keeps the media of the scene when asked, and none without a scene', () => {
    expect(names('scene', 'one')).toEqual([['image', ['a']], ['video', ['b']]])
    expect(names('scene', 'two')).toEqual([['image', ['c']]])
    expect(names('scene', null)).toEqual([])
  })
})

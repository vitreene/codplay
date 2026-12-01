import { MEDIA_KIND_GROUPS, type MediaKind } from './media-config'
import type { StoredMedia } from './media-types'

/** Which media the bin lists: the ones of the current scene, or every media. */
export type MediaBinScope = 'scene' | 'all'

/** The media of one kind, under its title. */
export type MediaBinGroup = Readonly<{ kind: MediaKind; title: string; media: StoredMedia[] }>

/** Groups the media to list by kind, in catalogue order; a kind without media has no group. */
export function mediaBinGroups(media: readonly StoredMedia[], sceneId: string | null, scope: MediaBinScope): MediaBinGroup[] {
  const listed = media.filter((candidate) => scope === 'all' || (sceneId !== null && candidate.sceneIds.includes(sceneId)))
  return MEDIA_KIND_GROUPS
    .map(({ kind, title }) => ({ kind, title, media: listed.filter((candidate) => candidate.kind === kind) }))
    .filter((group) => group.media.length > 0)
}

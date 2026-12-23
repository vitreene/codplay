import { BDC_TYPE } from '../../learning-definition'
import { MEDIA_TYPE } from '../../../../core/media/media-config'
import { mediaTypeFromMimeType } from '../../../../domain/media/media-resource-service'
import type { MediaId, MediaMetadata } from '../../../../core/document/content-document-types'
import type { LearningBdc } from '../../document/learning-document-types'
import { fail } from './command-helpers'

/** Reads media records by identifier. */
export interface MediaLookup {
  /** Returns a media record, or undefined when it does not exist. */
  media(mediaId: MediaId): MediaMetadata | undefined
}

/** Validates Card media references independently of which layout projects them. */
export function assertCardMediaAllowed(document: MediaLookup, mediaId: MediaId): void {
  const media = document.media(mediaId)
  if (media === undefined || (mediaTypeFromMimeType(media.mimeType) === null || mediaTypeFromMimeType(media.mimeType) === MEDIA_TYPE.AUDIO)) {
    fail(`Le média ${mediaId} ne peut pas être rattaché à une Carte.`)
  }
}

/** Keeps Question illustrations inside the media types supported by its card. */
export function assertQuestionMediaAllowed(document: MediaLookup, mediaId: MediaId): void {
  const media = document.media(mediaId)
  if (media === undefined) fail(`Le média ${mediaId} ne peut pas illustrer une Question.`)
  if ((mediaTypeFromMimeType(media.mimeType) === null || mediaTypeFromMimeType(media.mimeType) === MEDIA_TYPE.AUDIO)) fail(`Le média ${mediaId} ne peut pas illustrer une Question.`)
}

/** Points the media references of one BDC from duplicate records to the canonical record. */
export function rebaseBdcMedia(bdc: LearningBdc, canonicalMediaId: MediaId, duplicateIds: ReadonlySet<MediaId>): LearningBdc {
  switch (bdc.type) {
    case BDC_TYPE.AVATAR:
      return bdc.avatar?.take != null && duplicateIds.has(bdc.avatar.take.audioMediaId)
        ? { ...bdc, avatar: { ...bdc.avatar, take: { ...bdc.avatar.take, audioMediaId: canonicalMediaId } } } : bdc
    case BDC_TYPE.CARD:
      return bdc.card != null && duplicateIds.has(bdc.card.mediaId ?? '')
        ? { ...bdc, card: { ...bdc.card, mediaId: canonicalMediaId } }
        : bdc
    case BDC_TYPE.QUESTION:
      return bdc.question !== null && duplicateIds.has(bdc.question.mediaId ?? '')
        ? { ...bdc, question: { ...bdc.question, mediaId: canonicalMediaId } }
        : bdc
    default:
      return bdc
  }
}

import { MEDIA_TYPE } from '../../../../core/media/media-config'
import type { BdcId, MediaId, MediaMetadata } from '../../../../core/document/content-document-types'
import { mediaTypeFromMimeType } from '../../../../domain/media/media-resource-service'
import { BDC_TYPE } from '../../learning-definition'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandHandlers } from '../processing/learning-command-handlers'
import { fail } from '../operations/command-helpers'
import { assertCardMediaAllowed, assertQuestionMediaAllowed, rebaseBdcMedia } from '../operations/media-commands'

/** Adds a media record, refusing one already present. */
function addMedia(transaction: LearningTransaction, media: MediaMetadata): void {
  if (transaction.hasMedia(media.id)) fail(`Média déjà présent : ${media.id}`)
  transaction.writeMedia(media)
}

/** Assigns (or clears) the illustration of a Card. */
function setCardMedia(transaction: LearningTransaction, bdcId: BdcId, mediaId: MediaId | null): void {
  const bdc = transaction.bdc(bdcId)
  if (bdc.type !== BDC_TYPE.CARD || bdc.card == null) fail(`Le bdc ${bdcId} n’est pas une Carte.`)
  if (mediaId !== null) assertCardMediaAllowed({ media: (id) => transaction.media(id) }, mediaId)
  transaction.writeBdc({ ...bdc, card: { ...bdc.card, mediaId } })
}

/** Assigns (or clears) the illustration of a Question. */
function setQuestionMedia(transaction: LearningTransaction, bdcId: BdcId, mediaId: MediaId | null): void {
  const bdc = transaction.bdc(bdcId)
  if (bdc.type !== BDC_TYPE.QUESTION) fail(`Le bdc ${bdcId} n’est pas une Question.`)
  if (bdc.question === null) fail(`Bdc Question incomplet : ${bdcId}`)
  if (mediaId !== null) assertQuestionMediaAllowed({ media: (id) => transaction.media(id) }, mediaId)
  transaction.writeBdc({ ...bdc, question: { ...bdc.question, mediaId } })
}

/** Handles the media commands: a media record, and the one BDC or the summary that refers to it. */
export const MEDIA_HANDLERS = {
  'media.add': (transaction, command) => {
    addMedia(transaction, command.media)
  },
  'bdc.card.media.set': (transaction, command) => {
    setCardMedia(transaction, command.bdcId, command.mediaId)
  },
  'bdc.card.media.attach': (transaction, command) => {
    addMedia(transaction, command.media)
    setCardMedia(transaction, command.bdcId, command.media.id)
  },
  'bdc.question.media.set': (transaction, command) => {
    setQuestionMedia(transaction, command.bdcId, command.mediaId)
  },
  'bdc.question.media.attach': (transaction, command) => {
    addMedia(transaction, command.media)
    setQuestionMedia(transaction, command.bdcId, command.media.id)
  },
  'summary.background.media.attach': (transaction, command) => {
    addMedia(transaction, command.media)
    if (mediaTypeFromMimeType(command.media.mimeType) !== MEDIA_TYPE.IMAGE) fail(`Le média ${command.media.id} ne peut pas servir de fond au Sommaire.`)
    const document = transaction.document()
    transaction.writeDocument({ ...document, summary: { ...document.summary, backgroundMediaId: command.media.id } })
  },
  'media.merge': (transaction, command) => {
    const canonical = transaction.media(command.canonicalMediaId)
    if (canonical === undefined) fail(`Média canonique inconnu : ${command.canonicalMediaId}`)
    if (command.duplicateMediaIds.length === 0) fail('La fusion doit retirer au moins un média.')
    if (new Set(command.duplicateMediaIds).size !== command.duplicateMediaIds.length) fail('La liste des médias à fusionner contient un doublon.')
    if (command.duplicateMediaIds.includes(command.canonicalMediaId)) fail('Le média canonique ne peut pas être fusionné avec lui-même.')
    for (const mediaId of command.duplicateMediaIds) {
      const media = transaction.media(mediaId)
      if (media === undefined) fail(`Média à fusionner inconnu : ${mediaId}`)
      if (media.mimeType !== canonical.mimeType || media.size !== canonical.size) fail(`Média incompatible avec la ressource canonique : ${mediaId}`)
    }
    const duplicateIds = new Set(command.duplicateMediaIds)
    for (const bdc of transaction.bdcs()) {
      const rebased = rebaseBdcMedia(bdc, command.canonicalMediaId, duplicateIds)
      if (rebased !== bdc) transaction.writeBdc(rebased)
    }
    for (const mediaId of command.duplicateMediaIds) transaction.removeMedia(mediaId)
  },
} satisfies LearningCommandHandlers

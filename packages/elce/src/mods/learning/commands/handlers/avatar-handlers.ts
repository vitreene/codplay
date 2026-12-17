import { AVATAR_BDC_TYPE } from '../../../../resources/bdcs/avatar/avatar-config'
import { assertAvatarContent } from '../../../../resources/bdcs/avatar/domain/avatar-service'
import { clearAvatarWordAssociations } from '../../../../resources/bdcs/avatar/domain/avatar-carousel-associations'
import type { ElceCarouselService } from '../../../../resources/bdcs/carousel/domain/carousel-service'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import type { LearningCommandHandlers } from '../processing/learning-command-handlers'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningBdc } from '../../document/learning-document-types'
import type { AvatarContent } from '../../../../resources/bdcs/avatar/domain/avatar-types'

/**
 * Stores a new Avatar value. When the take changes, the Carousels of the Avatar's
 * page lose their word cues, and take their durations from the new take if the
 * Avatar had none before.
 */
function writeAvatar(transaction: LearningTransaction, carouselService: ElceCarouselService, bdc: LearningBdc, avatar: AvatarContent): void {
  assertAvatarContent(avatar)
  if (avatar.take?.id !== bdc.avatar?.take?.id && bdc.pageId !== null) {
    for (const siblingId of transaction.page(bdc.pageId).bdcIds) {
      const sibling = transaction.bdc(siblingId)
      const [cleared] = clearAvatarWordAssociations([sibling], bdc.id)
      const next = cleared ?? sibling
      const reconciled = next.carousel != null && bdc.avatar?.take == null && avatar.take != null
        ? { ...next, carousel: carouselService.reconcileCueDurations(next.carousel, undefined, () => undefined, avatar.take.durationMs) }
        : next
      if (reconciled !== sibling) transaction.writeBdc(reconciled)
    }
  }
  transaction.writeBdc({ ...bdc, avatar })
}

/** Builds the handlers of the Avatar edits and of the word cues that tie a Carousel to an Avatar take. */
export function createAvatarHandlers(resources: LearningCommandResourceServices) {
  const { carouselService } = resources
  return {
    'bdc.avatar.update': (transaction, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc.type !== AVATAR_BDC_TYPE || bdc.avatar == null) throw new Error('Ce BDC n’est pas un Avatar.')
      writeAvatar(transaction, carouselService, bdc, command.avatar)
    },
    'bdc.avatar.take.set': (transaction, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc.type !== AVATAR_BDC_TYPE || bdc.avatar == null) throw new Error('Ce BDC n’est pas un Avatar.')
      if (command.media !== undefined) transaction.writeMedia(command.media)
      writeAvatar(transaction, carouselService, bdc, { ...bdc.avatar, take: command.take })
    },
    'bdc.carousel.word.set': (transaction, command) => {
      const carousel = transaction.bdc(command.bdcId)
      const avatar = transaction.bdc(command.avatarBdcId)
      const take = avatar.avatar?.take
      if (carousel.carousel == null || carousel.pageId === null || carousel.pageId !== avatar.pageId
        || take == null || !Number.isInteger(command.wordIndex) || !Number.isInteger(command.startAtMs)) throw new Error('La carte et la prise doivent appartenir à la même Diapo.')
      const word = take.words[command.wordIndex]
      const content = carousel.carousel
      const index = content.cards.findIndex((entry) => entry.bdcId === command.cardBdcId)
      if (word === undefined || word.startAtMs !== command.startAtMs || index <= 0) throw new Error('Choisissez un mot pour une carte après la première, qui reste à zéro.')
      const previousWordStartAtMs = content.cards.slice(0, index).reduce((latestStartAtMs, entry) => {
        const reference = entry.cue?.word
        if (reference?.avatarBdcId !== avatar.id || reference.takeId !== take.id) return latestStartAtMs
        const startAtMs = take.words[reference.wordIndex]?.startAtMs
        return startAtMs !== undefined && startAtMs > latestStartAtMs ? startAtMs : latestStartAtMs
      }, 0)
      if (word.startAtMs <= previousWordStartAtMs) throw new Error('Choisissez un mot après les associations précédentes.')
      const cards = content.cards.map((entry, entryIndex) => entryIndex === index
        ? { ...entry, cue: { word: { avatarBdcId: avatar.id, takeId: take.id, wordIndex: command.wordIndex } } }
        : entry)
      const reconciled = carouselService.reconcileCueDurations(
        { ...content, cards },
        command.cardBdcId,
        (reference) => reference.avatarBdcId === avatar.id && reference.takeId === take.id ? take.words[reference.wordIndex]?.startAtMs : undefined,
        take.durationMs,
        { clearLaterAssociationsOvertaken: true },
      )
      transaction.writeBdc({ ...carousel, carousel: reconciled })
    },
  } satisfies LearningCommandHandlers
}

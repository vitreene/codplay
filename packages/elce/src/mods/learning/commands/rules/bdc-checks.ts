import { assertAvatarContent } from '../../../../resources/bdcs/avatar/domain/avatar-service'
import { AVATAR_PRESET_ID } from '../../../../resources/bdcs/avatar/avatar-config'
import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../../learning-definition'
import { CARD_LAYOUT_IDS, CARD_PRESET_ID } from '../../../../resources/bdcs/card/card-config'
import { STATISTICAL_GRAPH_LAYOUT_IDS } from '../../../../resources/bdcs/statistical-graph/statistical-graph-config'
import type { CardLayoutId } from '../../../../resources/bdcs/card/card-config'
import type { StatisticalGraphLayoutId } from '../../../../resources/bdcs/statistical-graph/statistical-graph-config'
import type { BdcId, MediaId, PageId } from '../../../../core/document/content-document-types'
import type { LearningBdc, LearningPage } from '../../document/learning-document-types'
import type { MediaMetadata } from '../../../../core/document/content-document-types'
import { ListReferenceService } from '../../../../resources/list/domain/list-reference-service'
import { ListService } from '../../../../resources/list/domain/list-service'
import { LIST_PRESET_ID } from '../../../../resources/list/list-config'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import { fail } from '../operations/command-helpers'
import { assertCardMediaAllowed, assertQuestionMediaAllowed } from '../operations/media-commands'

const listReferenceService: ListReferenceService = new ListReferenceService()
const listService: ListService = new ListService()

/** Reads the units a BDC check may need beyond the BDC itself. */
export interface BdcCheckLookup {
  /** Returns a page, or undefined when it does not exist. */
  page(pageId: PageId): LearningPage | undefined
  /** Returns a BDC, or undefined when it does not exist. */
  bdc(bdcId: BdcId): LearningBdc | undefined
  /** Returns a media record, or undefined when it does not exist. */
  media(mediaId: MediaId): MediaMetadata | undefined
  /** Tells whether the page belongs to an Evaluation chapter. */
  pageBelongsToEvaluationChapter(page: LearningPage): boolean
}

/** Checks one BDC alone: its payload matches its type, and what it points to exists and fits. */
export function assertBdcInvariants(bdc: LearningBdc, lookup: BdcCheckLookup, resources: LearningCommandResourceServices): void {
  if (bdc.type !== BDC_TYPE.AVATAR && bdc.avatar != null) fail(`Payload Avatar inattendu : ${bdc.id}`)
  if (bdc.type !== BDC_TYPE.LIST && bdc.list != null) fail(`Payload Liste inattendu : ${bdc.id}`)
  switch (bdc.type) {
    case BDC_TYPE.AVATAR: {
      if (bdc.presetId !== AVATAR_PRESET_ID || bdc.avatar == null || bdc.parentBdcId !== null || bdc.section != null || bdc.question != null
        || bdc.card != null || bdc.carousel != null || bdc.statisticalGraph != null || bdc.evaluationResult != null) fail(`BDC Avatar incomplet : ${bdc.id}`)
      if (bdc.pageId !== null && lookup.page(bdc.pageId)?.type !== PAGE_TYPE.DIAPO) fail('Un Avatar doit être placé dans une Diapo.')
      assertAvatarContent(bdc.avatar)
      if (bdc.avatar.take !== null && !(lookup.media(bdc.avatar.take.audioMediaId)?.mimeType.startsWith('audio/') ?? false)) {
        fail(`La voix de l’Avatar ${bdc.id} doit référencer un média audio.`)
      }
      break
    }
    case BDC_TYPE.QUESTION: {
      if (bdc.question === null || bdc.section !== null || bdc.parentBdcId !== null || bdc.statisticalGraph != null) fail(`Bdc Question incomplet : ${bdc.id}`)
      resources.questionService.assertValid(bdc.question)
      if (bdc.question.mediaId !== null) assertQuestionMediaAllowed(lookup, bdc.question.mediaId)
      break
    }
    case BDC_TYPE.EVALUATION_RESULT: {
      if (bdc.presetId !== DEFAULT_PRESET_ID.EVALUATION_RESULT
        || bdc.evaluationResult == null
        || bdc.section !== null
        || bdc.question !== null
        || bdc.carousel != null
        || bdc.card != null
        || bdc.statisticalGraph != null) {
        fail(`Bdc Résultat incomplet : ${bdc.id}`)
      }
      if (bdc.parentBdcId !== null) fail(`Le BDC Résultat ${bdc.id} ne peut pas être enfant d’un autre BDC.`)
      if (bdc.pageId !== null) {
        const page = lookup.page(bdc.pageId)
        if (page === undefined || !lookup.pageBelongsToEvaluationChapter(page)) {
          fail(`Le BDC Résultat ${bdc.id} doit appartenir à une page d’un chapitre Évaluation.`)
        }
      }
      resources.evaluationResultService.assertValid(bdc.evaluationResult)
      break
    }
    case BDC_TYPE.CAROUSEL: {
      if (bdc.carousel === null || bdc.carousel === undefined || bdc.section !== null || bdc.question !== null || bdc.card != null || bdc.statisticalGraph != null) {
        fail(`Bdc Carousel incomplet : ${bdc.id}`)
      }
      resources.carouselService.assertValid(bdc.carousel)
      for (const [index, entry] of bdc.carousel.cards.entries()) {
        const word = entry.cue?.word
        if (word === undefined) continue
        const avatar = lookup.bdc(word.avatarBdcId)
        const take = avatar?.avatar?.take
        const wordExists = take?.words[word.wordIndex] !== undefined
        if (avatar?.pageId !== bdc.pageId || bdc.pageId === null || take == null || take.id !== word.takeId
          || !wordExists || index === 0) {
          fail('Association de mot incohérente avec la prise ou la Diapo du Carousel.')
        }
      }
      if (bdc.parentBdcId !== null) fail(`Un bdc Carousel ne peut pas être enfant d’un autre BDC : ${bdc.id}`)
      break
    }
    case BDC_TYPE.CARD: {
      if (bdc.card === null || bdc.card === undefined || bdc.section !== null || bdc.question !== null
        || bdc.evaluationResult != null
        || bdc.carousel != null || bdc.statisticalGraph != null || (bdc.pageId !== null && bdc.parentBdcId !== null)) {
        fail(`Bdc Carte incomplet : ${bdc.id}`)
      }
      if (bdc.parentBdcId !== null) {
        const parent = lookup.bdc(bdc.parentBdcId)
        switch (parent?.type) {
          case BDC_TYPE.CAROUSEL:
          case BDC_TYPE.SECTION:
            break
          case BDC_TYPE.EVALUATION_RESULT:
            if (parent.evaluationResult == null
        || (parent.evaluationResult.success.cardBdcId !== bdc.id && parent.evaluationResult.failure.cardBdcId !== bdc.id)
              || bdc.presetId !== CARD_PRESET_ID.TEXT_SHORT) {
              fail(`La Carte ${bdc.id} doit être une Carte Texte court référencée par son BDC Résultat.`)
            }
            break
          default:
            fail(`Le parent de la Carte ${bdc.id} doit être un Carousel ou une Section.`)
        }
      }
      if (bdc.pageId !== null && lookup.page(bdc.pageId) === undefined) {
        fail(`La page de la Carte ${bdc.id} est absente.`)
      }
      if (!CARD_LAYOUT_IDS.includes(bdc.presetId as CardLayoutId)) fail(`Layout de carte inconnu : ${bdc.presetId}`)
      if (bdc.presetId === CARD_PRESET_ID.LIST && bdc.card.list === null) fail(`La Carte Liste ${bdc.id} ne contient pas son sous-module.`)
      resources.cardService.assertValid(bdc.card)
      if (bdc.card.mediaId !== null) assertCardMediaAllowed(lookup, bdc.card.mediaId)
      break
    }
    case BDC_TYPE.STATISTICAL_GRAPH: {
      if (bdc.statisticalGraph == null || bdc.section !== null || bdc.question !== null
        || bdc.evaluationResult != null || bdc.carousel != null || bdc.card != null) {
        fail(`Bdc Graphe incomplet : ${bdc.id}`)
      }
      if (!STATISTICAL_GRAPH_LAYOUT_IDS.includes(bdc.presetId as StatisticalGraphLayoutId)) {
        fail(`Layout de graphe inconnu : ${bdc.presetId}`)
      }
      if (bdc.parentBdcId !== null) {
        const parent = lookup.bdc(bdc.parentBdcId)
        switch (parent?.type) {
          case BDC_TYPE.CAROUSEL:
          case BDC_TYPE.SECTION:
            break
          default:
            fail(`Le parent du Graphe ${bdc.id} doit être un Carousel ou une Section.`)
        }
      }
      if (bdc.pageId !== null && lookup.page(bdc.pageId) === undefined) {
        fail(`La page du Graphe ${bdc.id} est absente.`)
      }
      resources.statisticalGraphService.assertStatisticalGraphContent(bdc.statisticalGraph)
      break
    }
    case BDC_TYPE.SUMMARY: {
      if (bdc.presetId !== DEFAULT_PRESET_ID.SUMMARY
        || bdc.avatar != null
        || bdc.section != null
        || bdc.question != null
        || bdc.evaluationResult != null
        || bdc.carousel != null
        || bdc.card != null
        || bdc.statisticalGraph != null
        || bdc.parentBdcId !== null) {
        fail(`BDC Sommaire incomplet : ${bdc.id}`)
      }
      if (bdc.pageId === null || lookup.page(bdc.pageId) === undefined) {
        fail(`Le BDC Sommaire ${bdc.id} doit appartenir directement à une page.`)
      }
      break
    }
    case BDC_TYPE.LIST: {
      if (bdc.presetId !== LIST_PRESET_ID || bdc.list == null || bdc.pageId !== null || bdc.parentBdcId === null
        || bdc.avatar != null || bdc.section != null || bdc.question != null || bdc.carousel != null
        || bdc.card != null || bdc.statisticalGraph != null || bdc.evaluationResult != null) {
        fail(`BDC Liste incomplet : ${bdc.id}`)
      }
      const parentOwner = lookup.bdc(bdc.parentBdcId)
      const reference = listReferenceService.referencesIn(parentOwner === undefined ? [] : [parentOwner]).find((candidate) => candidate.bdcId === bdc.id)
      if (reference === undefined) {
        fail(`Le BDC Liste ${bdc.id} doit être référencé par le champ texte de son parent.`)
      }
      const parent = lookup.bdc(bdc.parentBdcId)
      if (reference.field === 'card-message'
        && (parent?.type !== BDC_TYPE.CARD || parent.card == null
          || parent.presetId !== CARD_PRESET_ID.TEXT_SHORT && parent.presetId !== CARD_PRESET_ID.TEXT_IMAGE)) {
        fail(`Le parent de la Liste ${bdc.id} doit être une Carte texte.`)
      }
      if (reference.field === 'section-content' && (parent?.type !== BDC_TYPE.SECTION || parent.section == null)) {
        fail(`Le parent de la Liste ${bdc.id} doit être une Section.`)
      }
      listService.assertValid(bdc.list)
      break
    }
    default:
      if (bdc.card != null || bdc.parentBdcId !== null) fail(`Un bdc ${bdc.type} ne peut pas être un enfant de conteneur : ${bdc.id}`)
      if (bdc.question !== null) fail(`Un bdc ${bdc.type} ne peut pas porter de Question : ${bdc.id}`)
      if (bdc.carousel != null) fail(`Un bdc ${bdc.type} ne peut pas porter un Carousel : ${bdc.id}`)
      if (bdc.statisticalGraph != null) fail(`Un bdc ${bdc.type} ne peut pas porter un Graphe : ${bdc.id}`)
  }
}

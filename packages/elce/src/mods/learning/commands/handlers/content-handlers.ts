import { CARD_LAYOUT_IDS, CARD_PRESET_ID } from '../../../../resources/bdcs/card/card-config'
import { STATISTICAL_GRAPH_LAYOUT_IDS } from '../../../../resources/bdcs/statistical-graph/statistical-graph-config'
import type { CarouselCueWordReference } from '../../../../resources/bdcs/carousel/domain/carousel-types'
import { ListReferenceService } from '../../../../resources/list/domain/list-reference-service'
import { ListService } from '../../../../resources/list/domain/list-service'
import { LIST_PRESET_ID } from '../../../../resources/list/list-config'
import type { RichTextNode } from '../../../../core/document/rich-text-types'
import type { BdcId } from '../../../../core/document/content-document-types'
import type { LearningBdc } from '../../document/learning-document-types'
import { BDC_TYPE } from '../../learning-definition'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import type { LearningCommandHandlers } from '../processing/learning-command-handlers'
import { fail } from '../operations/command-helpers'
import { deleteBdcUnits } from './bdc-deletion'

const listReferenceService = new ListReferenceService()
const listService: ListService = new ListService()

/** Reads a BDC and fails unless it has the expected type and its payload. */
function readTyped(transaction: LearningTransaction, bdcId: BdcId, type: LearningBdc['type'], message: string): LearningBdc {
  const bdc = transaction.bdc(bdcId)
  if (bdc.type !== type) fail(`Le bdc ${bdcId} n’est pas ${message}.`)
  return bdc
}

/** Counts exact List reference nodes throughout one rich-text document. */
function countListReferences(nodes: readonly RichTextNode[] | { readonly content: readonly RichTextNode[] }, bdcId: string): number {
  const children = 'content' in nodes ? nodes.content : nodes
  return children.reduce((count, node) => count
    + (node.type === 'listBdc' && node.attrs?.bdcId === bdcId ? 1 : 0)
    + (node.content === undefined ? 0 : countListReferences(node.content, bdcId)), 0)
}

/** Deletes the Lists a BDC referred to and no longer refers to. */
function deleteDroppedLists(transaction: LearningTransaction, previous: LearningBdc, next: LearningBdc, resources: LearningCommandResourceServices): void {
  const kept = new Set(listReferenceService.referencesIn([next]).map((reference) => reference.bdcId))
  for (const reference of listReferenceService.referencesIn([previous])) {
    if (!kept.has(reference.bdcId) && transaction.hasBdc(reference.bdcId)) deleteBdcUnits(transaction, reference.bdcId, resources)
  }
}

/** Resolves a Carousel word reference to its source transcript timestamp. */
function resolveCarouselWordStart(transaction: LearningTransaction, word: CarouselCueWordReference): number | undefined {
  if (!transaction.hasBdc(word.avatarBdcId)) return undefined
  const avatar = transaction.bdc(word.avatarBdcId)
  const take = avatar.type === BDC_TYPE.AVATAR ? avatar.avatar?.take : undefined
  return take?.id === word.takeId ? take.words[word.wordIndex]?.startAtMs : undefined
}

/** Builds the handlers that replace the authored content of one BDC: Question, Result, Carousel, Card, Graph and List. */
export function createContentHandlers(resources: LearningCommandResourceServices) {
  return {
    'bdc.question.update': (transaction, command) => {
      const bdc = readTyped(transaction, command.bdcId, BDC_TYPE.QUESTION, 'une Question')
      if (bdc.question === null) fail(`Bdc Question incomplet : ${command.bdcId}`)
      resources.questionService.assertValid(command.question)
      transaction.writeBdc({ ...bdc, question: command.question })
    },
    'bdc.evaluation-result.update': (transaction, command) => {
      const bdc = readTyped(transaction, command.bdcId, BDC_TYPE.EVALUATION_RESULT, 'un Résultat d’évaluation')
      if (bdc.evaluationResult == null) fail(`Bdc Résultat incomplet : ${command.bdcId}`)
      resources.evaluationResultService.assertValid(command.evaluationResult)
      transaction.writeBdc({ ...bdc, evaluationResult: command.evaluationResult })
    },
    'bdc.carousel.update': (transaction, command) => {
      const bdc = readTyped(transaction, command.bdcId, BDC_TYPE.CAROUSEL, 'un Carousel')
      if (bdc.carousel == null) fail(`Bdc Carousel incomplet : ${command.bdcId}`)
      const currentIds = bdc.carousel.cards.map((entry) => entry.bdcId).sort()
      const nextIds = command.carousel.cards.map((entry) => entry.bdcId).sort()
      if (currentIds.length !== nextIds.length || currentIds.some((id, index) => id !== nextIds[index])) {
        fail('Une mise à jour Carousel ne peut ni ajouter ni retirer ses BDC enfants.')
      }
      const orderChanged = bdc.carousel.cards.some((entry, index) => command.carousel.cards[index]?.bdcId !== entry.bdcId)
      const currentEntries = new Map(bdc.carousel.cards.map((entry) => [entry.bdcId, entry]))
      const pageAvatar = bdc.pageId === null ? undefined : transaction.page(bdc.pageId).bdcIds
        .map((id) => transaction.bdc(id))
        .find((candidate) => candidate.type === BDC_TYPE.AVATAR)
      const nextCarousel = command.movedBdcId === undefined || !orderChanged
        ? command.carousel
        : resources.carouselService.reconcileCueDurations(
          { ...command.carousel, cards: command.carousel.cards.map((entry) => currentEntries.get(entry.bdcId) ?? entry) },
          command.movedBdcId,
          (word) => resolveCarouselWordStart(transaction, word),
          pageAvatar?.avatar?.take?.durationMs,
        )
      resources.carouselService.assertValid(nextCarousel)
      transaction.writeBdc({ ...bdc, carousel: nextCarousel })
    },
    'bdc.card.update': (transaction, command) => {
      const bdc = readTyped(transaction, command.bdcId, BDC_TYPE.CARD, 'une Carte')
      if (bdc.card == null) fail(`Bdc Carte incomplet : ${command.bdcId}`)
      resources.cardService.assertValid(command.card)
      const updated = { ...bdc, card: command.card }
      transaction.writeBdc(updated)
      deleteDroppedLists(transaction, bdc, updated, resources)
    },
    'bdc.card.layout.set': (transaction, command) => {
      const bdc = readTyped(transaction, command.bdcId, BDC_TYPE.CARD, 'une Carte')
      if (bdc.card == null) fail(`Le bdc ${command.bdcId} n’est pas une Carte.`)
      if (!CARD_LAYOUT_IDS.includes(command.layoutId)) fail(`Layout de carte inconnu : ${command.layoutId}`)
      if (command.layoutId === CARD_PRESET_ID.LIST && bdc.card.list === null) fail('Le sous-module Liste doit être créé avant de choisir cette disposition.')
      transaction.writeBdc({ ...bdc, presetId: command.layoutId })
    },
    'bdc.statistical-graph.update': (transaction, command) => {
      const bdc = readTyped(transaction, command.bdcId, BDC_TYPE.STATISTICAL_GRAPH, 'un Graphe complet')
      if (bdc.statisticalGraph == null) fail(`Le bdc ${command.bdcId} n’est pas un Graphe complet.`)
      resources.statisticalGraphService.assertStatisticalGraphContent(command.statisticalGraph)
      transaction.writeBdc({ ...bdc, statisticalGraph: command.statisticalGraph })
    },
    'bdc.statistical-graph.layout.set': (transaction, command) => {
      const bdc = readTyped(transaction, command.bdcId, BDC_TYPE.STATISTICAL_GRAPH, 'un Graphe complet')
      if (bdc.statisticalGraph == null) fail(`Le bdc ${command.bdcId} n’est pas un Graphe complet.`)
      if (!STATISTICAL_GRAPH_LAYOUT_IDS.includes(command.layoutId)) fail(`Layout de graphe inconnu : ${command.layoutId}`)
      transaction.writeBdc({ ...bdc, presetId: command.layoutId })
    },
    'bdc.list.insert': (transaction, command) => {
      if (transaction.hasBdc(command.bdcId)) fail(`BDC déjà présent : ${command.bdcId}`)
      listService.assertValid(command.list)
      if (countListReferences(command.content, command.bdcId) !== 1) {
        fail(`La référence au BDC Liste ${command.bdcId} doit apparaître une seule fois dans son champ.`)
      }
      const owner = transaction.bdc(command.ownerBdcId)
      if (owner.type === BDC_TYPE.CARD && owner.card != null) {
        if (owner.presetId !== CARD_PRESET_ID.TEXT_SHORT && owner.presetId !== CARD_PRESET_ID.TEXT_IMAGE) {
          fail('Une Liste en flux ne peut être insérée que dans le message d’une Carte texte.')
        }
        const card = { ...owner.card, message: command.content }
        resources.cardService.assertValid(card)
        transaction.writeBdc({ ...owner, card })
      } else if (owner.type === BDC_TYPE.SECTION && owner.section != null && command.markup !== undefined) {
        transaction.writeBdc({ ...owner, section: { ...owner.section, content: command.content, markup: command.markup } })
      } else {
        fail('Une Liste en flux doit appartenir au message d’une Carte texte ou au contenu d’une Section.')
      }
      transaction.writeBdc({
        id: command.bdcId,
        type: BDC_TYPE.LIST,
        presetId: LIST_PRESET_ID,
        pageId: null,
        parentBdcId: owner.id,
        section: null,
        question: null,
        evaluationResult: null,
        carousel: null,
        card: null,
        statisticalGraph: null,
        list: command.list,
      })
    },
    'bdc.list.update': (transaction, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc.type !== BDC_TYPE.LIST || bdc.list == null) fail(`Le BDC ${command.bdcId} n’est pas une Liste.`)
      listService.assertValid(command.list)
      transaction.writeBdc({ ...bdc, list: command.list })
    },
  } satisfies LearningCommandHandlers
}

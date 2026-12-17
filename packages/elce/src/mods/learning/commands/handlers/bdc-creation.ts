import { AVATAR_PRESET_ID } from '../../../../resources/bdcs/avatar/avatar-config'
import { createDefaultAvatar } from '../../../../resources/bdcs/avatar/domain/avatar-service'
import { CARD_LAYOUT_IDS, CARD_PRESET_ID } from '../../../../resources/bdcs/card/card-config'
import type { CardLayoutId } from '../../../../resources/bdcs/card/card-config'
import { CAROUSEL_CONFIG } from '../../../../resources/bdcs/carousel/carousel-config'
import { STATISTICAL_GRAPH_LAYOUT_IDS } from '../../../../resources/bdcs/statistical-graph/statistical-graph-config'
import type { StatisticalGraphLayoutId } from '../../../../resources/bdcs/statistical-graph/statistical-graph-config'
import { BDC_LOCATION } from '../../../../core/document/content-location'
import type { BdcId } from '../../../../core/document/content-document-types'
import { EVALUATION_RESULT_BRANCH, EVALUATION_RESULT_CONFIG } from '../../evaluation/learning-evaluation-config'
import type { EvaluationResultBranch } from '../../evaluation/learning-evaluation-config'
import { CHAPTER_TYPE } from '../../organization/learning-organization-config'
import type { LearningBdc } from '../../document/learning-document-types'
import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../../learning-definition'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import type { LearningCommandOf } from '../processing/learning-command-handlers'
import { fail } from '../operations/command-helpers'
import { cardForBdc, evaluationResultForBdc, questionForBdc, sectionForBdc, statisticalGraphForBdc } from '../operations/bdc-defaults'
import { placeBdcUnits } from './bdc-placement'

type CreateBdcCommand = LearningCommandOf<'bdc.create'>

/** Tells whether a page belongs to an Evaluation chapter. */
function belongsToEvaluationChapter(transaction: LearningTransaction, chapterId: string | null): boolean {
  return chapterId !== null && transaction.chapter(chapterId).type === CHAPTER_TYPE.EVALUATION
}

/** Checks that a BDC type, its preset and its placement agree, as the type's own rules require. */
function assertCreationAllowed(
  transaction: LearningTransaction,
  command: CreateBdcCommand,
  resultCardBdcIds: Readonly<{ success: BdcId; failure: BdcId }> | undefined,
): void {
  if (transaction.hasBdc(command.bdcId)) fail(`Bdc déjà présent : ${command.bdcId}`)
  if (resultCardBdcIds !== undefined && (resultCardBdcIds.success === resultCardBdcIds.failure
    || resultCardBdcIds.success === command.bdcId || resultCardBdcIds.failure === command.bdcId
    || transaction.hasBdc(resultCardBdcIds.success) || transaction.hasBdc(resultCardBdcIds.failure))) {
    fail(`Identifiant de Carte déjà présent pour le BDC Résultat ${command.bdcId}.`)
  }
  if ('initialCardOptions' in command && command.initialCardOptions !== undefined && command.bdcType !== BDC_TYPE.CARD) {
    fail('Les options initiales ne concernent que la création d’un BDC Carte.')
  }
  if ('initialList' in command && command.initialList !== undefined
    && (command.bdcType !== BDC_TYPE.CARD || command.presetId !== CARD_PRESET_ID.LIST)) {
    fail('Le sous-module Liste ne concerne que la création d’une Carte Liste.')
  }
  if (command.bdcType === BDC_TYPE.CARD && command.presetId === CARD_PRESET_ID.LIST
    && (!('initialList' in command) || command.initialList === undefined)) {
    fail('Une Carte Liste doit recevoir son sous-module à la création.')
  }
  if (command.placement.kind === BDC_LOCATION.PAGE) {
    const page = transaction.page(command.placement.pageId)
    if (page.type === PAGE_TYPE.DIAPO
      && command.bdcType !== BDC_TYPE.AVATAR
      && command.bdcType !== BDC_TYPE.CAROUSEL
      && command.bdcType !== BDC_TYPE.QUESTION
      && command.bdcType !== BDC_TYPE.CARD
      && command.bdcType !== BDC_TYPE.EVALUATION_RESULT
      && command.bdcType !== BDC_TYPE.STATISTICAL_GRAPH
      && command.bdcType !== BDC_TYPE.SUMMARY) {
      fail('Une Diapo accepte un Carousel, un Quiz, une Carte, un Graphe, un Résultat d’Évaluation ou un Sommaire.')
    }
  }
  switch (command.bdcType) {
    case BDC_TYPE.AVATAR:
      if (command.presetId !== AVATAR_PRESET_ID) fail('Un BDC Avatar utilise son profil configuré.')
      switch (command.placement.kind) {
        case BDC_LOCATION.PAGE: {
          const page = transaction.page(command.placement.pageId)
          if (page.type !== PAGE_TYPE.DIAPO || !page.bdcIds.some((bdcId) => transaction.bdc(bdcId).type === BDC_TYPE.CAROUSEL)) {
            fail('Un Avatar de Diapo doit être placé à côté de son Carousel.')
          }
          break
        }
        case BDC_LOCATION.CATALOG:
          break
        case BDC_LOCATION.PARENT:
          fail('Un BDC Avatar ne peut pas être enfant d’un autre BDC.')
      }
      break
    case BDC_TYPE.CAROUSEL:
      if (command.presetId !== DEFAULT_PRESET_ID.CAROUSEL || command.initialCardBdcId === undefined) {
        fail('Un BDC Carousel utilise son preset configuré et reçoit une première carte identifiée.')
      }
      switch (command.placement.kind) {
        case BDC_LOCATION.PAGE: {
          const page = transaction.page(command.placement.pageId)
          if (page.type === PAGE_TYPE.DIAPO && page.bdcIds.some((bdcId) => transaction.bdc(bdcId).type === BDC_TYPE.CAROUSEL)) {
            fail(`La page Diapo possède déjà son BDC Carousel : ${page.id}`)
          }
          break
        }
        case BDC_LOCATION.CATALOG:
          fail('Un BDC Carousel est créé directement dans une page Flux.')
        case BDC_LOCATION.PARENT:
          fail('Un BDC Carousel ne peut pas être créé dans un autre BDC pendant cette tranche.')
      }
      break
    case BDC_TYPE.CARD:
      if (!CARD_LAYOUT_IDS.includes(command.presetId as CardLayoutId)) fail('Un BDC Carte utilise un layout configuré.')
      break
    case BDC_TYPE.STATISTICAL_GRAPH:
      if (!STATISTICAL_GRAPH_LAYOUT_IDS.includes(command.presetId as StatisticalGraphLayoutId)) fail('Un BDC Graphe utilise un layout configuré.')
      break
    case BDC_TYPE.EVALUATION_RESULT:
      if (command.presetId !== DEFAULT_PRESET_ID.EVALUATION_RESULT) {
        fail('Un BDC Résultat utilise son preset configuré et ne reçoit pas de média direct.')
      }
      switch (command.placement.kind) {
        case BDC_LOCATION.PAGE:
          if (!belongsToEvaluationChapter(transaction, transaction.page(command.placement.pageId).chapterId)) {
            fail('Un BDC Résultat ne peut être créé que dans une page d’un chapitre Évaluation.')
          }
          break
        case BDC_LOCATION.CATALOG:
          fail('Un BDC Résultat est créé directement dans une page d’Évaluation.')
        case BDC_LOCATION.PARENT:
          fail('Un BDC Résultat ne peut pas être créé dans un autre BDC.')
      }
      break
    case BDC_TYPE.SUMMARY:
      if (command.presetId !== DEFAULT_PRESET_ID.SUMMARY) fail('Un BDC Sommaire utilise son preset configuré.')
      if (command.placement.kind !== BDC_LOCATION.PAGE) fail('Un BDC Sommaire doit être placé directement dans une page.')
      break
    case BDC_TYPE.QUESTION:
      if (command.presetId !== DEFAULT_PRESET_ID.QUESTION) {
        fail('Une Question utilise son preset configuré et reçoit un média par sa zone Illustration.')
      }
      switch (command.placement.kind) {
        case BDC_LOCATION.PAGE:
          transaction.page(command.placement.pageId)
          break
        case BDC_LOCATION.CATALOG:
          fail('Un bdc Question est créé directement dans une page Flux.')
        case BDC_LOCATION.PARENT:
          fail('Un bdc Question ne peut pas être créé dans un autre BDC pendant cette tranche.')
      }
      break
    default:
      break
  }
}

/**
 * Creates a BDC at its placement with the BDCs it owns from the start: the two
 * Result cards of a Result, the first Card of a Carousel. It writes the new BDCs
 * and the one page, catalog or Carousel that receives them.
 */
export function createBdcUnits(transaction: LearningTransaction, command: CreateBdcCommand, resources: LearningCommandResourceServices): void {
  const resultCardBdcIds = command.bdcType === BDC_TYPE.EVALUATION_RESULT
    ? command.initialResultCardBdcIds ?? {
      success: `${command.bdcId}-result-success-card`,
      failure: `${command.bdcId}-result-failure-card`,
    }
    : undefined
  assertCreationAllowed(transaction, command, resultCardBdcIds)
  const statisticalGraph = statisticalGraphForBdc(command.bdcType, resources)
  const bdc: LearningBdc = {
    id: command.bdcId,
    type: command.bdcType,
    presetId: command.presetId,
    pageId: null,
    parentBdcId: null,
    ...(command.bdcType === BDC_TYPE.AVATAR ? { avatar: createDefaultAvatar() } : {}),
    section: sectionForBdc(command.bdcType, command.bdcId),
    question: questionForBdc(command.bdcType, resources),
    evaluationResult: evaluationResultForBdc(command.bdcType, resources, resultCardBdcIds),
    carousel: command.bdcType === BDC_TYPE.CAROUSEL && command.initialCardBdcId !== undefined
      ? { ...resources.carouselService.createDefault(command.initialCardBdcId), cards: [] }
      : null,
    card: command.bdcType !== BDC_TYPE.CARD
      ? cardForBdc(command.bdcType, resources)
      : resources.cardService.createDefault(
        'initialCardOptions' in command && command.initialCardOptions !== undefined ? command.initialCardOptions.imagePosition : undefined,
        'initialCardOptions' in command && command.initialCardOptions !== undefined ? command.initialCardOptions.imageFit : undefined,
        'initialList' in command && command.initialList !== undefined ? command.initialList : null,
      ),
    ...(statisticalGraph === null ? {} : { statisticalGraph }),
  }
  transaction.writeBdc(bdc)
  placeBdcUnits(transaction, bdc, command.placement)
  if (command.bdcType === BDC_TYPE.EVALUATION_RESULT && resultCardBdcIds !== undefined) {
    const cards = [
      { branch: EVALUATION_RESULT_BRANCH.SUCCESS, id: resultCardBdcIds.success },
      { branch: EVALUATION_RESULT_BRANCH.FAILURE, id: resultCardBdcIds.failure },
    ] satisfies readonly Readonly<{ branch: EvaluationResultBranch; id: BdcId }>[]
    for (const { branch, id } of cards) {
      transaction.writeBdc({
        id,
        type: BDC_TYPE.CARD,
        presetId: CARD_PRESET_ID.TEXT_SHORT,
        pageId: null,
        parentBdcId: command.bdcId,
        section: null,
        question: null,
        evaluationResult: null,
        carousel: null,
        card: { ...resources.cardService.createDefault(), overline: EVALUATION_RESULT_CONFIG[branch].label },
      })
    }
    return
  }
  if (command.bdcType !== BDC_TYPE.CAROUSEL) return
  if (transaction.hasBdc(command.initialCardBdcId)) fail(`Bdc déjà présent : ${command.initialCardBdcId}`)
  const initialCard: LearningBdc = {
    id: command.initialCardBdcId,
    type: BDC_TYPE.CARD,
    presetId: CAROUSEL_CONFIG.initialCardLayoutId,
    pageId: null,
    parentBdcId: null,
    section: null,
    question: null,
    evaluationResult: null,
    carousel: null,
    card: resources.cardService.createDefault(),
  }
  transaction.writeBdc(initialCard)
  placeBdcUnits(transaction, initialCard, { kind: BDC_LOCATION.PARENT, parentBdcId: bdc.id })
}

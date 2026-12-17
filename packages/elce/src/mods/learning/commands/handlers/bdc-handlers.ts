import { BDC_LOCATION } from '../../../../core/document/content-location'
import type { BdcId } from '../../../../core/document/content-document-types'
import type { LearningBdc } from '../../document/learning-document-types'
import { BDC_TYPE } from '../../learning-definition'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import type { LearningCommandHandlers } from '../processing/learning-command-handlers'
import { fail } from '../operations/command-helpers'
import { createBdcUnits } from './bdc-creation'
import { deleteBdcUnits } from './bdc-deletion'
import { isAnchoredBdc, placeBdcUnits } from './bdc-placement'

/** Deletes a BDC after checking that it has the type the command names. */
function deleteTyped(transaction: LearningTransaction, bdcId: BdcId, type: LearningBdc['type'], message: string, resources: LearningCommandResourceServices): void {
  if (transaction.bdc(bdcId).type !== type) fail(`${message} : ${bdcId}`)
  deleteBdcUnits(transaction, bdcId, resources)
}

/** Moves a BDC while the Section that anchors it keeps owning where it stands. */
function moveBdc(
  transaction: LearningTransaction,
  resources: LearningCommandResourceServices,
  bdcId: BdcId,
  placement: Parameters<typeof placeBdcUnits>[2],
): void {
  const bdc = transaction.bdc(bdcId)
  if (isAnchoredBdc(transaction, bdc, resources)) {
    switch (placement.kind) {
      case BDC_LOCATION.CATALOG:
        fail(`Le retour au catalogue du bdc ancré ${bdc.id} exige le retrait de son ancre.`)
      case BDC_LOCATION.PAGE:
        if (placement.pageId !== bdc.pageId) fail(`Déplacer le bdc ancré ${bdc.id} exige de déplacer aussi son ancre.`)
        break
      case BDC_LOCATION.PARENT:
        fail(`Le bdc ancré ${bdc.id} ne peut pas être placé dans un autre BDC.`)
    }
  }
  placeBdcUnits(transaction, bdc, placement)
}

/** Builds the handlers of BDC creation, placement and deletion. */
export function createBdcHandlers(resources: LearningCommandResourceServices) {
  return {
    'bdc.create': (transaction, command) => {
      createBdcUnits(transaction, command, resources)
    },
    'bdc.move': (transaction, command) => {
      moveBdc(transaction, resources, command.bdcId, command.placement)
    },
    'bdc.remove': (transaction, command) => {
      moveBdc(transaction, resources, command.bdcId, { kind: BDC_LOCATION.CATALOG })
    },
    'bdc.avatar.delete': (transaction, command) => {
      deleteBdcUnits(transaction, command.bdcId, resources)
    },
    'bdc.delete': (transaction, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc.pageId !== null) fail(`Le bdc ${command.bdcId} est utilisé par une page et ne peut pas être supprimé du catalogue.`)
      if (!transaction.catalog().bdcIds.includes(bdc.id)) fail(`Le bdc ${command.bdcId} n’est pas disponible dans le catalogue.`)
      deleteBdcUnits(transaction, bdc.id, resources)
    },
    'bdc.question.delete': (transaction, command) => {
      deleteTyped(transaction, command.bdcId, BDC_TYPE.QUESTION, 'Seul un bdc Question peut être supprimé par cette commande', resources)
    },
    'bdc.evaluation-result.delete': (transaction, command) => {
      deleteTyped(transaction, command.bdcId, BDC_TYPE.EVALUATION_RESULT, 'Seul un bdc Résultat peut être supprimé par cette commande', resources)
    },
    'bdc.carousel.delete': (transaction, command) => {
      deleteTyped(transaction, command.bdcId, BDC_TYPE.CAROUSEL, 'Seul un bdc Carousel peut être supprimé par cette commande', resources)
    },
    'bdc.summary.delete': (transaction, command) => {
      deleteTyped(transaction, command.bdcId, BDC_TYPE.SUMMARY, 'Seul un BDC Sommaire peut être supprimé par cette commande', resources)
    },
    'bdc.card.delete': (transaction, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc.type !== BDC_TYPE.CARD) fail(`Seul un BDC Carte peut être retiré par cette commande : ${command.bdcId}`)
      if (bdc.parentBdcId !== null) {
        const parent = transaction.bdc(bdc.parentBdcId)
        if (parent.type === BDC_TYPE.SECTION) fail('Une Carte ancrée doit être retirée par son ancre.')
        if (parent.type !== BDC_TYPE.CAROUSEL) fail(`Le parent de la Carte ${bdc.id} ne permet pas sa suppression.`)
        if (parent.carousel == null || parent.carousel.cards.length <= 1) fail('Un Carousel doit conserver au moins une carte.')
      }
      deleteBdcUnits(transaction, bdc.id, resources)
    },
    'bdc.statistical-graph.delete': (transaction, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc.type !== BDC_TYPE.STATISTICAL_GRAPH) fail(`Seul un BDC Graphe peut être supprimé par cette commande : ${command.bdcId}`)
      if (bdc.parentBdcId !== null) {
        const parent = transaction.bdc(bdc.parentBdcId)
        if (parent.type === BDC_TYPE.SECTION) fail('Un Graphe ancré doit être retiré par son ancre.')
        if (parent.type === BDC_TYPE.CAROUSEL && (parent.carousel?.cards.length ?? 0) <= 1) fail('Un Carousel doit conserver au moins une vue.')
        if (parent.type !== BDC_TYPE.CAROUSEL) fail(`Le parent du Graphe ${bdc.id} ne permet pas sa suppression.`)
      }
      deleteBdcUnits(transaction, bdc.id, resources)
    },
  } satisfies LearningCommandHandlers
}

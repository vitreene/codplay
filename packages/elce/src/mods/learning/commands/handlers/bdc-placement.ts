import { insertAt } from '../../../../core/document/collection-operations'
import { BDC_LOCATION } from '../../../../core/document/content-location'
import type { BdcPlacement } from '../../../../core/document/content-location'
import { clearAvatarWordAssociations } from '../../../../resources/bdcs/avatar/domain/avatar-carousel-associations'
import type { LearningBdc } from '../../document/learning-document-types'
import { BDC_TYPE } from '../../learning-definition'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import { fail } from '../operations/command-helpers'

/** Takes a BDC out of the page, the catalog or the Carousel that holds it, writing only that one unit. */
function detachBdc(transaction: LearningTransaction, bdc: LearningBdc): void {
  if (bdc.pageId !== null) {
    const page = transaction.page(bdc.pageId)
    if (page.bdcIds.includes(bdc.id)) transaction.writePage({ ...page, bdcIds: page.bdcIds.filter((id) => id !== bdc.id) })
    return
  }
  if (bdc.parentBdcId === null) {
    const catalog = transaction.catalog()
    if (catalog.bdcIds.includes(bdc.id)) transaction.writeCatalog({ ...catalog, bdcIds: catalog.bdcIds.filter((id) => id !== bdc.id) })
    return
  }
  const parent = transaction.bdc(bdc.parentBdcId)
  if (parent.type === BDC_TYPE.CAROUSEL && parent.carousel != null && parent.carousel.cards.some((entry) => entry.bdcId === bdc.id)) {
    transaction.writeBdc({ ...parent, carousel: { ...parent.carousel, cards: parent.carousel.cards.filter((entry) => entry.bdcId !== bdc.id) } })
  }
}

/**
 * Removes a BDC from where it stands and installs it at its new placement. A BDC
 * that leaves its page loses the Avatar word cues of its Carousel and, for an
 * Avatar, the cues the Carousels of that page held. Only the old holder, the new
 * holder and the BDC itself are written.
 */
export function placeBdcUnits(transaction: LearningTransaction, bdc: LearningBdc, placement: BdcPlacement): void {
  const changesPage = bdc.pageId !== null && (placement.kind !== BDC_LOCATION.PAGE || placement.pageId !== bdc.pageId)
  if (changesPage && bdc.type === BDC_TYPE.AVATAR) {
    for (const siblingId of transaction.page(bdc.pageId as string).bdcIds) {
      const sibling = transaction.bdc(siblingId)
      const [cleared] = clearAvatarWordAssociations([sibling], bdc.id)
      if (cleared !== undefined && cleared !== sibling) transaction.writeBdc(cleared)
    }
  }
  const placed = changesPage && bdc.carousel != null
    ? { ...bdc, carousel: { ...bdc.carousel, cards: bdc.carousel.cards.map(({ cue: _cue, ...entry }) => entry) } }
    : bdc
  /** Writes the BDC at its new holder, unless it already says so. */
  const writePlaced = (pageId: LearningBdc['pageId'], parentBdcId: LearningBdc['parentBdcId']): void => {
    if (placed === bdc && bdc.pageId === pageId && bdc.parentBdcId === parentBdcId) return
    transaction.writeBdc({ ...placed, pageId, parentBdcId })
  }
  detachBdc(transaction, bdc)
  switch (placement.kind) {
    case BDC_LOCATION.CATALOG: {
      const catalog = transaction.catalog()
      transaction.writeCatalog({ ...catalog, bdcIds: [...catalog.bdcIds, bdc.id] })
      writePlaced(null, null)
      return
    }
    case BDC_LOCATION.PAGE: {
      const page = transaction.page(placement.pageId)
      transaction.writePage({ ...page, bdcIds: insertAt(page.bdcIds, bdc.id, placement.index) })
      writePlaced(page.id, null)
      return
    }
    case BDC_LOCATION.PARENT: {
      const parent = transaction.bdc(placement.parentBdcId)
      if ((bdc.type !== BDC_TYPE.CARD && bdc.type !== BDC_TYPE.STATISTICAL_GRAPH)
        || parent.type !== BDC_TYPE.CAROUSEL || parent.carousel == null) {
        fail('Un BDC Carousel accepte des Cartes et des Graphes statistiques comme enfants.')
      }
      const entry = { bdcId: bdc.id, durationMs: null, introTransitionRef: null, outroTransitionRef: null }
      transaction.writeBdc({ ...parent, carousel: { ...parent.carousel, cards: insertAt(parent.carousel.cards, entry, placement.index) } })
      writePlaced(null, parent.id)
      return
    }
  }
}

/** Tells whether a Section's text anchors the BDC, in which case the Section owns where it stands. */
export function isAnchoredBdc(transaction: LearningTransaction, bdc: LearningBdc, resources: LearningCommandResourceServices): boolean {
  if (bdc.parentBdcId === null) return false
  const parent = transaction.bdc(bdc.parentBdcId)
  return parent.section != null && resources.anchorReferenceService.bdcIdsIn(parent.section.content).includes(bdc.id)
}

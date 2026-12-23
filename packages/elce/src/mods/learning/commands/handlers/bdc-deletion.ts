import type { BdcId } from '../../../../core/document/content-document-types'
import { clearAvatarWordAssociations } from '../../../../resources/bdcs/avatar/domain/avatar-carousel-associations'
import { BDC_TYPE } from '../../learning-definition'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import { childBdcIdsOf } from '../rules/bdc-relation-checks'

/**
 * Deletes a BDC and the BDCs it owns by removing their units, and edits only the
 * units that held them: the page or the catalog, the parent Carousel, and the
 * Carousels of the page that associated words of a deleted Avatar. Media records stay.
 */
export function deleteBdcUnits(transaction: LearningTransaction, bdcId: BdcId, resources: LearningCommandResourceServices): void {
  const bdc = transaction.bdc(bdcId)
  for (const childId of childBdcIdsOf(bdc, resources)) {
    if (transaction.hasBdc(childId)) deleteBdcUnits(transaction, childId, resources)
  }
  if (bdc.pageId !== null && transaction.hasPage(bdc.pageId)) {
    const page = transaction.page(bdc.pageId)
    transaction.writePage({ ...page, bdcIds: page.bdcIds.filter((id) => id !== bdc.id) })
    if (bdc.type === BDC_TYPE.AVATAR) {
      for (const siblingId of page.bdcIds) {
        const sibling = transaction.bdc(siblingId)
        const [cleared] = clearAvatarWordAssociations([sibling], bdc.id)
        if (cleared !== undefined && cleared !== sibling) transaction.writeBdc(cleared)
      }
    }
  }
  if (bdc.pageId === null && bdc.parentBdcId === null) {
    const catalog = transaction.catalog()
    if (catalog.bdcIds.includes(bdc.id)) transaction.writeCatalog({ ...catalog, bdcIds: catalog.bdcIds.filter((id) => id !== bdc.id) })
  }
  if (bdc.parentBdcId !== null && transaction.hasBdc(bdc.parentBdcId)) {
    const parent = transaction.bdc(bdc.parentBdcId)
    if (parent.type === BDC_TYPE.CAROUSEL && parent.carousel != null) {
      transaction.writeBdc({ ...parent, carousel: { ...parent.carousel, cards: parent.carousel.cards.filter((entry) => entry.bdcId !== bdc.id) } })
    }
  }
  transaction.removeBdc(bdc.id)
}

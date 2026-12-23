import type { BdcId } from '../../../../core/document/content-document-types'
import type { LearningBdc } from '../../document/learning-document-types'
import { BDC_TYPE } from '../../learning-definition'
import { CARD_PRESET_ID } from '../../../../resources/bdcs/card/card-config'
import { ListReferenceService } from '../../../../resources/list/domain/list-reference-service'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import { fail } from '../operations/command-helpers'
import type { BdcCheckLookup } from './bdc-checks'

const listReferenceService: ListReferenceService = new ListReferenceService()

/** Tells whether the BDC belongs to the page or the catalog that, by its fields, should hold it. */
export interface BdcPlacementLookup extends BdcCheckLookup {
  /** Tells whether the catalog lists the BDC. */
  isInCatalog(bdcId: BdcId): boolean
}

/** Lists the BDCs a BDC owns, as its own content names them: Carousel views, Result cards, Section anchors, List references. */
export function childBdcIdsOf(bdc: LearningBdc, resources: LearningCommandResourceServices): readonly BdcId[] {
  const listIds = listReferenceService.referencesIn([bdc]).map((reference) => reference.bdcId)
  switch (bdc.type) {
    case BDC_TYPE.CAROUSEL:
      return bdc.carousel?.cards.map((entry) => entry.bdcId) ?? []
    case BDC_TYPE.EVALUATION_RESULT:
      return bdc.evaluationResult == null ? [] : [bdc.evaluationResult.success.cardBdcId, bdc.evaluationResult.failure.cardBdcId]
    case BDC_TYPE.SECTION:
      return bdc.section == null ? listIds : [...resources.anchorReferenceService.bdcIdsIn(bdc.section.content), ...listIds]
    default:
      return listIds
  }
}

/** Checks the BDCs a parent owns: each exists, has the expected type, and points back to the parent. */
export function assertBdcChildren(bdc: LearningBdc, lookup: BdcCheckLookup, resources: LearningCommandResourceServices): void {
  switch (bdc.type) {
    case BDC_TYPE.CAROUSEL:
      for (const entry of bdc.carousel?.cards ?? []) {
        const child = lookup.bdc(entry.bdcId)
        if (child === undefined) fail(`Bdc Carte inconnue dans le Carousel ${bdc.id} : ${entry.bdcId}`)
        if ((child.type !== BDC_TYPE.CARD && child.type !== BDC_TYPE.STATISTICAL_GRAPH)
          || child.parentBdcId !== bdc.id || child.pageId !== null) {
          fail(`Affectation de vue Carousel incohérente : ${child.id}`)
        }
      }
      break
    case BDC_TYPE.SECTION: {
      if (bdc.section == null) break
      const anchorBdcIds = resources.anchorReferenceService.bdcIdsIn(bdc.section.content)
      if (new Set(anchorBdcIds).size !== anchorBdcIds.length) fail(`Une ancre est dupliquée dans la Section ${bdc.id}.`)
      for (const anchorBdcId of anchorBdcIds) {
        const child = lookup.bdc(anchorBdcId)
        if (child === undefined) fail(`Ancre sans BDC Carte associé : ${anchorBdcId}`)
        if ((child.type !== BDC_TYPE.CARD && child.type !== BDC_TYPE.STATISTICAL_GRAPH)
          || child.parentBdcId !== bdc.id || child.pageId !== null) {
          fail(`Affectation de BDC illustratif inline incohérente : ${child.id}`)
        }
      }
      break
    }
    case BDC_TYPE.EVALUATION_RESULT:
      if (bdc.evaluationResult == null) break
      for (const branch of ['success', 'failure'] as const) {
        const cardBdcId = bdc.evaluationResult[branch].cardBdcId
        const child = lookup.bdc(cardBdcId)
        if (child === undefined) fail(`Carte ${branch} inconnue dans le BDC Résultat ${bdc.id} : ${cardBdcId}`)
        if (child.type !== BDC_TYPE.CARD || child.parentBdcId !== bdc.id || child.pageId !== null
          || child.presetId !== CARD_PRESET_ID.TEXT_SHORT) {
          fail(`La branche ${branch} du BDC Résultat ${bdc.id} doit référencer une Carte Texte court enfant.`)
        }
      }
      break
    default:
      break
  }
  const references = listReferenceService.referencesIn([bdc])
  if (new Set(references.map((reference) => reference.bdcId)).size !== references.length) {
    fail('Une Liste ne peut être référencée qu’une fois dans un champ texte compatible.')
  }
  for (const reference of references) {
    const listBdc = lookup.bdc(reference.bdcId)
    const ownerMatchesField = reference.field === 'card-message'
      ? bdc.type === BDC_TYPE.CARD && bdc.card != null
        && (bdc.presetId === CARD_PRESET_ID.TEXT_SHORT || bdc.presetId === CARD_PRESET_ID.TEXT_IMAGE)
      : bdc.type === BDC_TYPE.SECTION && bdc.section != null
    if (listBdc === undefined || listBdc.type !== BDC_TYPE.LIST || listBdc.parentBdcId !== bdc.id
      || listBdc.pageId !== null || !ownerMatchesField) {
      fail(`Référence de Liste incohérente dans le champ texte ${bdc.id} : ${reference.bdcId}`)
    }
  }
}

/** Checks that exactly one place holds the BDC: its page, the catalog, or the parent that owns it. */
export function assertBdcPlacement(bdc: LearningBdc, lookup: BdcPlacementLookup, resources: LearningCommandResourceServices): void {
  if (bdc.pageId !== null) {
    const page = lookup.page(bdc.pageId)
    if (page === undefined || !page.bdcIds.includes(bdc.id) || bdc.parentBdcId !== null) fail(`Affectation de bdc incohérente : ${bdc.id}`)
    return
  }
  if (bdc.parentBdcId === null) {
    if (!lookup.isInCatalog(bdc.id)) fail(`Affectation de bdc incohérente : ${bdc.id}`)
    return
  }
  const parent = lookup.bdc(bdc.parentBdcId)
  if (parent === undefined || !childBdcIdsOf(parent, resources).includes(bdc.id)) fail(`Affectation de bdc incohérente : ${bdc.id}`)
}

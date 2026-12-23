import { CARD_PRESET_ID } from '../../../../resources/bdcs/card/card-config'
import { BDC_TYPE } from '../../learning-definition'
import { CHAPTER_TYPE, MAX_SCENARIO_CHAPTER_DEPTH, SCENARIO_ENTRY_KIND } from '../../organization/learning-organization-config'
import { LearningDocument } from '../../document/learning-document'
import type { BdcId } from '../../../../core/document/content-document-types'
import { assertContentPlacementInvariants } from '../../../../core/document/content-placement-service'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import { fail, requireSectionData } from './command-helpers'
import { learningProfileService } from '../../profile/domain/learning-profile-service'
import { assertBdcInvariants } from '../rules/bdc-checks'
import { assertPageContentInvariants } from '../rules/page-checks'
import type { BdcCheckLookup } from '../rules/bdc-checks'
import { assertAppearanceSettings, assertCustomAppearanceColors } from '../rules/appearance-checks'
import { ListReferenceService } from '../../../../resources/list/domain/list-reference-service'

const listReferenceService: ListReferenceService = new ListReferenceService()

/** Checks placement and anchor-reference invariants for a document value. */
export function assertDocumentInvariants(document: LearningDocument, resources: LearningCommandResourceServices): void {
  assertCustomAppearanceColors(document.data.customAppearanceColors)
  assertAppearanceSettings(document.data.appearance, true, false)
  for (const page of document.pages) assertAppearanceSettings(page.appearance, false, false)
  for (const bdc of document.bdcs) {
    assertAppearanceSettings(bdc.appearance, false, bdc.type === BDC_TYPE.CARD)
  }

  const bdcIds = assertContentPlacementInvariants({
    pages: document.pages,
    bdcs: document.bdcs,
    catalogPageIds: document.data.catalogPageIds,
    catalogBdcIds: document.data.catalogBdcIds,
    scenarioPageIds: document.scenarioPageIds,
  })
  const bdcById = new Map(document.bdcs.map((bdc) => [bdc.id, bdc]))
  for (const parent of document.bdcs) {
    if (parent.type !== BDC_TYPE.CAROUSEL || parent.carousel == null) continue
    for (const entry of parent.carousel.cards) {
      const child = bdcById.get(entry.bdcId)
      if (child === undefined) fail(`Bdc Carte inconnue dans le Carousel ${parent.id} : ${entry.bdcId}`)
      if (bdcIds.has(child.id)) fail(`Bdc placé deux fois : ${child.id}`)
      bdcIds.add(child.id)
      if ((child.type !== BDC_TYPE.CARD && child.type !== BDC_TYPE.STATISTICAL_GRAPH)
        || child.parentBdcId !== parent.id || child.pageId !== null) {
        fail(`Affectation de vue Carousel incohérente : ${child.id}`)
      }
    }
  }
  for (const section of document.bdcs) {
    if (section.type !== BDC_TYPE.SECTION || section.section == null) continue
    const anchorBdcIds = resources.anchorReferenceService.bdcIdsIn(section.section.content)
    if (new Set(anchorBdcIds).size !== anchorBdcIds.length) fail(`Une ancre est dupliquée dans la Section ${section.id}.`)
    for (const anchorBdcId of anchorBdcIds) {
      const child = bdcById.get(anchorBdcId)
      if (child === undefined) fail(`Ancre sans BDC Carte associé : ${anchorBdcId}`)
      if (bdcIds.has(child.id)) fail(`BDC placé deux fois : ${child.id}`)
      bdcIds.add(child.id)
      if ((child.type !== BDC_TYPE.CARD && child.type !== BDC_TYPE.STATISTICAL_GRAPH)
        || child.parentBdcId !== section.id || child.pageId !== null) {
        fail(`Affectation de BDC illustratif inline incohérente : ${child.id}`)
      }
    }
  }
  for (const result of document.bdcs) {
    if (result.type !== BDC_TYPE.EVALUATION_RESULT || result.evaluationResult == null) continue
    for (const branch of ['success', 'failure'] as const) {
      const cardBdcId = result.evaluationResult[branch].cardBdcId
      const child = bdcById.get(cardBdcId)
      if (child === undefined) fail(`Carte ${branch} inconnue dans le BDC Résultat ${result.id} : ${cardBdcId}`)
      if (bdcIds.has(child.id)) fail(`Bdc placé deux fois : ${child.id}`)
      bdcIds.add(child.id)
      if (child.type !== BDC_TYPE.CARD || child.parentBdcId !== result.id || child.pageId !== null
        || child.presetId !== CARD_PRESET_ID.TEXT_SHORT) {
        fail(`La branche ${branch} du BDC Résultat ${result.id} doit référencer une Carte Texte court enfant.`)
      }
    }
  }
  const listReferences = listReferenceService.referencesIn(document.bdcs)
  if (new Set(listReferences.map((reference) => reference.bdcId)).size !== listReferences.length) {
    fail('Une Liste ne peut être référencée qu’une fois dans un champ texte compatible.')
  }
  for (const reference of listReferences) {
    const listBdc = bdcById.get(reference.bdcId)
    const owner = bdcById.get(reference.ownerBdcId)
    const ownerMatchesField = reference.field === 'card-message'
      ? owner?.type === BDC_TYPE.CARD && owner.card != null
        && (owner.presetId === CARD_PRESET_ID.TEXT_SHORT || owner.presetId === CARD_PRESET_ID.TEXT_IMAGE)
      : owner?.type === BDC_TYPE.SECTION && owner.section != null
    if (listBdc === undefined || listBdc.type !== BDC_TYPE.LIST || listBdc.parentBdcId !== reference.ownerBdcId
      || listBdc.pageId !== null || bdcIds.has(listBdc.id) || !ownerMatchesField) {
      fail(`Référence de Liste incohérente dans le champ texte ${reference.ownerBdcId} : ${reference.bdcId}`)
    }
    bdcIds.add(listBdc.id)
  }
  if (bdcIds.size !== document.bdcs.length) fail('Chaque bdc doit avoir un emplacement unique')
  const chaptersById = new Map(document.chapters.map((chapter) => [chapter.id, chapter]))
  const pagesById = new Map(document.pages.map((page) => [page.id, page]))
  const scenarioChapterIds = new Set<string>()
  const scenarioPageIds = new Set<string>()
  const visitScenarioEntries = (entries: LearningDocument['data']['scenarioEntries'], parentChapterId: string | null, parentDepth: number): void => {
    for (const entry of entries) {
      switch (entry.kind) {
        case SCENARIO_ENTRY_KIND.PAGE: {
          const page = pagesById.get(entry.pageId)
          if (page === undefined) fail(`Page de scénario inconnue : ${entry.pageId}`)
          if (page.chapterId !== parentChapterId) fail(`Affectation de chapitre incohérente : ${entry.pageId}`)
          if (scenarioPageIds.has(entry.pageId)) fail(`Page présente plusieurs fois dans le scénario : ${entry.pageId}`)
          scenarioPageIds.add(entry.pageId)
          break
        }
        case SCENARIO_ENTRY_KIND.CHAPTER: {
          const chapter = chaptersById.get(entry.chapterId)
          if (chapter === undefined) fail(`Entrée de chapitre inconnue : ${entry.chapterId}`)
          if (scenarioChapterIds.has(entry.chapterId)) fail(`Chapitre présent plusieurs fois dans le scénario : ${entry.chapterId}`)
          if (parentDepth >= MAX_SCENARIO_CHAPTER_DEPTH) fail(`La profondeur maximale est de ${MAX_SCENARIO_CHAPTER_DEPTH} niveaux.`)
          const parentChapter = parentChapterId === null ? undefined : chaptersById.get(parentChapterId)
          if (parentChapter?.type === CHAPTER_TYPE.EVALUATION) fail('Un chapitre Évaluation ne peut pas contenir de sous-chapitre.')
          if (parentChapterId !== null && chapter.type === CHAPTER_TYPE.EVALUATION) fail('Un chapitre Évaluation ne peut pas être imbriqué.')
          scenarioChapterIds.add(entry.chapterId)
          const directPageIds = chapter.entries.flatMap((child) => child.kind === SCENARIO_ENTRY_KIND.PAGE ? [child.pageId] : [])
          if (directPageIds.length !== chapter.pageIds.length || directPageIds.some((pageId, index) => chapter.pageIds[index] !== pageId)) {
            fail(`L’index des pages directes du chapitre est incohérent : ${chapter.id}`)
          }
          visitScenarioEntries(chapter.entries, chapter.id, parentDepth + 1)
          break
        }
      }
    }
  }
  visitScenarioEntries(document.data.scenarioEntries, null, 0)
  if (scenarioChapterIds.size !== document.chapters.length) fail('Chaque chapitre doit avoir une entrée unique dans l’arborescence du scénario.')
  for (const page of document.pages) {
    const isCatalogPage = document.data.catalogPageIds.includes(page.id)
    if (isCatalogPage && scenarioPageIds.has(page.id)) fail(`Une page du catalogue ne peut pas être dans le scénario : ${page.id}`)
    if (isCatalogPage && page.chapterId !== null) fail(`Une page du catalogue ne peut pas rester affectée à un chapitre : ${page.id}`)
    if (!isCatalogPage && !scenarioPageIds.has(page.id)) fail(`Page absente du scénario et du catalogue : ${page.id}`)
  }

  const lookup: BdcCheckLookup = {
    page: (pageId) => pagesById.get(pageId),
    bdc: (bdcId) => bdcById.get(bdcId),
    media: (mediaId) => document.media(mediaId),
    pageBelongsToEvaluationChapter: (page) => document.chapters.find((chapter) => chapter.id === page.chapterId)?.type === CHAPTER_TYPE.EVALUATION,
  }
  for (const page of document.pages) assertPageContentInvariants(page, lookup, resources)
  for (const bdc of document.bdcs) assertBdcInvariants(bdc, lookup, resources)

  const referencedAnchorBdcIds = new Set<BdcId>()
  for (const sectionBdc of document.bdcs) {
    switch (sectionBdc.type) {
      case BDC_TYPE.SECTION: {
        const section = requireSectionData(sectionBdc)
        const anchorBdcIds = resources.anchorReferenceService.bdcIdsIn(section.content)
        if (new Set(anchorBdcIds).size !== anchorBdcIds.length) fail(`Une ancre est dupliquée dans la Section ${sectionBdc.id}.`)
        for (const anchorBdcId of anchorBdcIds) {
          if (referencedAnchorBdcIds.has(anchorBdcId)) fail(`Le bdc ancré ${anchorBdcId} est référencé plusieurs fois.`)
          const anchorBdc = document.bdcs.find((bdc) => bdc.id === anchorBdcId)
          switch (anchorBdc) {
            case undefined:
              fail(`Ancre sans bdc associé : ${anchorBdcId}`)
            default:
              switch (anchorBdc.type) {
                case BDC_TYPE.CARD:
                case BDC_TYPE.STATISTICAL_GRAPH:
                  switch (anchorBdc.parentBdcId) {
                    case sectionBdc.id:
                      break
                    default:
                      fail(`Le BDC illustratif ancré ${anchorBdcId} doit rester enfant de sa Section.`)
                  }
                  if (anchorBdc.pageId !== null) fail(`Le BDC illustratif ancré ${anchorBdcId} ne peut pas être placé directement dans une page.`)
                  break
                default:
                  fail(`Seules les Cartes et les Graphes statistiques peuvent être ancrés : ${anchorBdcId}`)
              }
          }
          referencedAnchorBdcIds.add(anchorBdcId)
        }
        break
      }
      default:
        break
    }
  }
  learningProfileService.assertSummaryProfileInvariants(document)
}

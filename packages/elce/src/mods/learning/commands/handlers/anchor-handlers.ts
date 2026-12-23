import type { BdcId, PageId } from '../../../../core/document/content-document-types'
import { CAROUSEL_CONFIG } from '../../../../resources/bdcs/carousel/carousel-config'
import { MEDIA_TYPE } from '../../../../core/media/media-config'
import { BDC_LOCATION } from '../../../../core/document/content-location'
import { mediaTypeFromMimeType } from '../../../../domain/media/media-resource-service'
import type { LearningBdc } from '../../document/learning-document-types'
import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../../learning-definition'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import type { LearningCommandHandlers } from '../processing/learning-command-handlers'
import { fail, requireSectionData } from '../operations/command-helpers'
import { placeBdcUnits } from './bdc-placement'
import { updateSectionUnits } from './section-handlers'

/** Reads a Flux page, which is the only page type that can own anchored text. */
function readFluxPage(transaction: LearningTransaction, pageId: PageId): void {
  if (transaction.page(pageId).type !== PAGE_TYPE.FLUX) fail(`La page ${pageId} ne peut pas accueillir une ancre de texte.`)
}

/** Reads the Section that owns an anchor edit and checks its page boundary. */
function readAnchorSection(transaction: LearningTransaction, sectionBdcId: BdcId, pageId: PageId): LearningBdc {
  const section = transaction.bdc(sectionBdcId)
  if (section.type !== BDC_TYPE.SECTION || section.pageId !== pageId || section.section === null) {
    fail(`La Section ${sectionBdcId} ne porte pas la page ${pageId}.`)
  }
  return section
}

/** Checks that an illustration is anchored in a Section and returns the page of that Section. */
function anchorSectionPageId(transaction: LearningTransaction, bdc: LearningBdc, sectionBdcId: BdcId): PageId {
  if ((bdc.type !== BDC_TYPE.CARD && bdc.type !== BDC_TYPE.STATISTICAL_GRAPH) || bdc.parentBdcId !== sectionBdcId || bdc.pageId !== null) {
    fail(`Le BDC illustratif ${bdc.id} n’est pas ancré dans la Section ${sectionBdcId}.`)
  }
  const section = transaction.bdc(sectionBdcId)
  if (section.type !== BDC_TYPE.SECTION || section.pageId === null || section.section === null) {
    fail(`La Section ${sectionBdcId} ne peut pas porter d’ancre.`)
  }
  return section.pageId
}

/** Verifies the media category before a drop is attached to a Card. */
function assertSupportedAnchorMediaType(mediaType: ReturnType<typeof mediaTypeFromMimeType>): void {
  if (mediaType !== MEDIA_TYPE.IMAGE && mediaType !== MEDIA_TYPE.VIDEO) fail('Une Carte média doit référencer une image ou une vidéo.')
}

/** Builds the handlers of the anchor commands: the Section text, the illustration it anchors, and the one holder it leaves or joins. */
export function createAnchorHandlers(resources: LearningCommandResourceServices) {
  const anchorIdsIn = (content: Parameters<typeof resources.anchorReferenceService.bdcIdsIn>[0]) => resources.anchorReferenceService.bdcIdsIn(content)
  return {
    'bdc.anchor.create': (transaction, command) => {
      readFluxPage(transaction, command.pageId)
      readAnchorSection(transaction, command.sectionBdcId, command.pageId)
      if (transaction.hasBdc(command.bdcId)) fail(`Bdc déjà présent : ${command.bdcId}`)
      if (!anchorIdsIn(command.content).includes(command.bdcId)) fail(`L’ancre du bdc ${command.bdcId} manque dans la Section.`)
      const existingMedia = command.media === null ? undefined : transaction.media(command.media.id)
      const media = existingMedia ?? command.media
      if (media !== null) assertSupportedAnchorMediaType(mediaTypeFromMimeType(media.mimeType))
      if (command.presetId !== DEFAULT_PRESET_ID.PHOTO) fail('La création d’une Carte ancrée utilise Photo ou vidéo plein cadre.')
      if (media !== null && existingMedia === undefined) transaction.writeMedia(media)
      transaction.writeBdc({
        id: command.bdcId,
        type: BDC_TYPE.CARD,
        presetId: command.presetId,
        pageId: null,
        parentBdcId: command.sectionBdcId,
        section: null,
        question: null,
        evaluationResult: null,
        carousel: null,
        card: { ...resources.cardService.createDefault(CAROUSEL_CONFIG.defaultImagePosition), mediaId: media?.id ?? null },
      })
      updateSectionUnits(transaction, resources, command.sectionBdcId, undefined, command.markup, command.content, [])
    },
    'bdc.anchor.attach': (transaction, command) => {
      readFluxPage(transaction, command.pageId)
      const section = readAnchorSection(transaction, command.sectionBdcId, command.pageId)
      const bdc = transaction.bdc(command.bdcId)
      if (bdc.pageId !== null) fail(`Le bdc ${bdc.id} n’est plus disponible dans le catalogue.`)
      const catalog = transaction.catalog()
      if (!catalog.bdcIds.includes(bdc.id)) fail(`Le bdc ${bdc.id} n’est pas dans le catalogue.`)
      switch (bdc.type) {
        case BDC_TYPE.CARD:
          if (bdc.card == null) fail(`La Carte ${bdc.id} est incomplète.`)
          if (bdc.presetId === DEFAULT_PRESET_ID.PHOTO) {
            if (bdc.card.mediaId === null) fail(`La Carte Photo ${bdc.id} ne référence aucun média.`)
            const media = transaction.media(bdc.card.mediaId)
            if (media === undefined) fail(`Le média de la Carte ${bdc.id} est introuvable.`)
            assertSupportedAnchorMediaType(mediaTypeFromMimeType(media.mimeType))
          }
          break
        case BDC_TYPE.STATISTICAL_GRAPH:
          if (bdc.statisticalGraph == null) fail(`Le Graphe ${bdc.id} est incomplet.`)
          break
        default:
          fail(`Seules les Cartes et les Graphes statistiques peuvent être insérés dans le texte : ${bdc.id}`)
      }
      if (!anchorIdsIn(command.content).includes(bdc.id)) fail(`L’ancre du bdc ${bdc.id} manque dans la Section.`)
      if (anchorIdsIn(requireSectionData(section).content).includes(bdc.id)) fail(`Le bdc ${bdc.id} est déjà ancré dans cette Section.`)
      transaction.writeCatalog({ ...catalog, bdcIds: catalog.bdcIds.filter((id) => id !== bdc.id) })
      transaction.writeBdc({ ...bdc, pageId: null, parentBdcId: section.id })
      updateSectionUnits(transaction, resources, command.sectionBdcId, undefined, command.markup, command.content, [])
    },
    'bdc.anchor.move': (transaction, command) => {
      const pageId = anchorSectionPageId(transaction, transaction.bdc(command.anchorBdcId), command.sectionBdcId)
      readAnchorSection(transaction, command.sectionBdcId, pageId)
      if (!anchorIdsIn(command.content).includes(command.anchorBdcId)) fail(`Le déplacement a perdu l’ancre ${command.anchorBdcId}.`)
      updateSectionUnits(transaction, resources, command.sectionBdcId, undefined, command.markup, command.content, [])
    },
    'bdc.anchor.remove': (transaction, command) => {
      const pageId = anchorSectionPageId(transaction, transaction.bdc(command.anchorBdcId), command.sectionBdcId)
      const section = readAnchorSection(transaction, command.sectionBdcId, pageId)
      if (!anchorIdsIn(requireSectionData(section).content).includes(command.anchorBdcId)) fail(`L’ancre ${command.anchorBdcId} est introuvable dans sa Section.`)
      if (anchorIdsIn(command.content).includes(command.anchorBdcId)) fail(`La nouvelle Section conserve l’ancre ${command.anchorBdcId}.`)
      updateSectionUnits(transaction, resources, command.sectionBdcId, undefined, command.markup, command.content, [])
    },
    'bdc.anchor.return': (transaction, command) => {
      const anchorBdc = transaction.bdc(command.anchorBdcId)
      const pageId = anchorSectionPageId(transaction, anchorBdc, command.sectionBdcId)
      const section = readAnchorSection(transaction, command.sectionBdcId, pageId)
      if (!anchorIdsIn(requireSectionData(section).content).includes(anchorBdc.id)) fail(`L’ancre ${anchorBdc.id} est introuvable dans sa Section.`)
      if (anchorIdsIn(command.content).includes(anchorBdc.id)) fail(`La nouvelle Section conserve l’ancre ${anchorBdc.id}.`)
      updateSectionUnits(transaction, resources, command.sectionBdcId, undefined, command.markup, command.content, [anchorBdc.id])
      placeBdcUnits(transaction, transaction.bdc(anchorBdc.id), { kind: BDC_LOCATION.CATALOG })
    },
  } satisfies LearningCommandHandlers
}

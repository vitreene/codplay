import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../../learning-definition'
import { CAROUSEL_CONFIG } from '../../../../resources/bdcs/carousel/carousel-config'
import { MEDIA_TYPE } from '../../../../core/media/media-config'
import { BDC_LOCATION } from '../../../../core/document/content-location'
import { LearningDocument } from '../../document/learning-document'
import { findBdc, findPage } from '../../../../core/document/content-placement-service'
import { mediaTypeFromMimeType } from '../../../../domain/media/media-resource-service'
import type { LearningBdc } from '../../document/learning-document-types'
import type { LearningDocumentCommand } from '../learning-document-command-types'
import { fail, placeIllustrationInSection, requireSectionData, placeBdc } from './command-helpers'
import { findAnchorSection, updateSectionContent, findAnchorSectionForIllustration } from './section-commands'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'

/** Finds a Flux page, which is the only page type that can own anchored text. */
function findFluxPage(document: LearningDocument, pageId: string) {
  const page = findPage(document.pages, pageId)
  if (page.type !== PAGE_TYPE.FLUX) fail(`La page ${pageId} ne peut pas accueillir une ancre de texte.`)
  return page
}

/** Verifies the Card type and media category before a drop is attached. */
function assertSupportedAnchorMediaType(mediaType: ReturnType<typeof mediaTypeFromMimeType>): void {
  switch (mediaType) {
    case MEDIA_TYPE.IMAGE:
    case MEDIA_TYPE.VIDEO:
      return
    default:
      fail('Une Carte média doit référencer une image ou une vidéo.')
  }
}

/** Creates a Photo Card and its Section anchor atomically, with an optional media. */
export function createAnchoredBdc(
  document: LearningDocument,
  command: Extract<LearningDocumentCommand, { type: 'bdc.anchor.create' }>,
  resources: LearningCommandResourceServices,
): LearningDocument {
  findFluxPage(document, command.pageId)
  findAnchorSection(document, command.sectionBdcId, command.pageId)
  if (document.bdcs.some((bdc) => bdc.id === command.bdcId)) fail(`Bdc déjà présent : ${command.bdcId}`)
  if (!resources.anchorReferenceService.bdcIdsIn(command.content).includes(command.bdcId)) fail(`L’ancre du bdc ${command.bdcId} manque dans la Section.`)

  const existingMedia = document.medias.find((media) => media.id === command.media?.id)
  const media = existingMedia ?? command.media
  if (media !== null) assertSupportedAnchorMediaType(mediaTypeFromMimeType(media.mimeType))
  switch (command.presetId) {
    case DEFAULT_PRESET_ID.PHOTO:
      break
    default:
      fail('La création d’une Carte ancrée utilise Photo ou vidéo plein cadre.')
  }
  const withMedia = media !== null && existingMedia === undefined
    ? new LearningDocument({ ...document.data, medias: [...document.medias, media] })
    : document
  const bdc: LearningBdc = {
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
  }
  const withEntities = new LearningDocument({ ...withMedia.data, bdcs: [...withMedia.bdcs, bdc] })
  const withPlacement = placeIllustrationInSection(withEntities, bdc, command.sectionBdcId)
  return updateSectionContent(withPlacement, command.sectionBdcId, undefined, command.markup, command.content, [], resources)
}

/** Moves one unused unique media bdc from the catalogue into a Flux anchor. */
export function attachCatalogBdc(
  document: LearningDocument,
  command: Extract<LearningDocumentCommand, { type: 'bdc.anchor.attach' }>,
  resources: LearningCommandResourceServices,
): LearningDocument {
  const page = findFluxPage(document, command.pageId)
  const section = findAnchorSection(document, command.sectionBdcId, page.id)
  const bdc = findBdc(document.bdcs, command.bdcId)
  switch (bdc.pageId) {
    case null:
      break
    default:
      fail(`Le bdc ${bdc.id} n’est plus disponible dans le catalogue.`)
  }
  switch (document.data.catalogBdcIds.includes(bdc.id)) {
    case true:
      break
    default:
      fail(`Le bdc ${bdc.id} n’est pas dans le catalogue.`)
  }
  switch (bdc.type) {
    case BDC_TYPE.CARD:
      if (bdc.card === null || bdc.card === undefined) fail(`La Carte ${bdc.id} est incomplète.`)
      if (bdc.presetId === DEFAULT_PRESET_ID.PHOTO) {
        if (bdc.card.mediaId === null) fail(`La Carte Photo ${bdc.id} ne référence aucun média.`)
        const media = document.medias.find((candidate) => candidate.id === bdc.card?.mediaId)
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
  switch (resources.anchorReferenceService.bdcIdsIn(command.content).includes(bdc.id)) {
    case true:
      break
    default:
      fail(`L’ancre du bdc ${bdc.id} manque dans la Section.`)
  }
  switch (resources.anchorReferenceService.bdcIdsIn(requireSectionData(section).content).includes(bdc.id)) {
    case false:
      break
    default:
      fail(`Le bdc ${bdc.id} est déjà ancré dans cette Section.`)
  }
  const placed = placeIllustrationInSection(document, bdc, section.id)
  return updateSectionContent(placed, command.sectionBdcId, undefined, command.markup, command.content, [], resources)
}

/** Applies an anchor repositioning while keeping its bdc assignment unchanged. */
export function moveAnchoredBdc(
  document: LearningDocument,
  command: Extract<LearningDocumentCommand, { type: 'bdc.anchor.move' }>,
  resources: LearningCommandResourceServices,
): LearningDocument {
  const anchorBdc = findBdc(document.bdcs, command.anchorBdcId)
  const pageId = findAnchorSectionForIllustration(document, anchorBdc, command.sectionBdcId)
  findAnchorSection(document, command.sectionBdcId, pageId)
  if (!resources.anchorReferenceService.bdcIdsIn(command.content).includes(command.anchorBdcId)) fail(`Le déplacement a perdu l’ancre ${command.anchorBdcId}.`)
  return updateSectionContent(document, command.sectionBdcId, undefined, command.markup, command.content, [], resources)
}

/** Removes an anchor and deletes its unique bdc while preserving its media. */
export function removeAnchoredBdc(
  document: LearningDocument,
  command: Extract<LearningDocumentCommand, { type: 'bdc.anchor.remove' }>,
  resources: LearningCommandResourceServices,
): LearningDocument {
  const anchorBdc = findBdc(document.bdcs, command.anchorBdcId)
  const pageId = findAnchorSectionForIllustration(document, anchorBdc, command.sectionBdcId)
  const section = findAnchorSection(document, command.sectionBdcId, pageId)
  if (!resources.anchorReferenceService.bdcIdsIn(requireSectionData(section).content).includes(command.anchorBdcId)) {
    fail(`L’ancre ${command.anchorBdcId} est introuvable dans sa Section.`)
  }
  if (resources.anchorReferenceService.bdcIdsIn(command.content).includes(command.anchorBdcId)) fail(`La nouvelle Section conserve l’ancre ${command.anchorBdcId}.`)
  return updateSectionContent(document, command.sectionBdcId, undefined, command.markup, command.content, [], resources)
}

/** Returns an anchored bdc to the catalogue while removing its unique anchor. */
export function returnAnchoredBdc(
  document: LearningDocument,
  command: Extract<LearningDocumentCommand, { type: 'bdc.anchor.return' }>,
  resources: LearningCommandResourceServices,
): LearningDocument {
  const anchorBdc = findBdc(document.bdcs, command.anchorBdcId)
  const pageId = findAnchorSectionForIllustration(document, anchorBdc, command.sectionBdcId)
  const section = findAnchorSection(document, command.sectionBdcId, pageId)
  if (!resources.anchorReferenceService.bdcIdsIn(requireSectionData(section).content).includes(anchorBdc.id)) {
    fail(`L’ancre ${anchorBdc.id} est introuvable dans sa Section.`)
  }
  if (resources.anchorReferenceService.bdcIdsIn(command.content).includes(anchorBdc.id)) {
    fail(`La nouvelle Section conserve l’ancre ${anchorBdc.id}.`)
  }

  const withoutAnchor = updateSectionContent(
    document,
    command.sectionBdcId,
    undefined,
    command.markup,
    command.content,
    [anchorBdc.id],
    resources,
  )
  return placeBdc(withoutAnchor, findBdc(withoutAnchor.bdcs, anchorBdc.id), { kind: BDC_LOCATION.CATALOG })
}

/** Moves a BDC while preserving the ownership rules of an anchored Card. */
export function moveBdc(
  document: LearningDocument,
  command: Extract<LearningDocumentCommand, { type: 'bdc.move' }>,
  resources: LearningCommandResourceServices,
): LearningDocument {
  const bdc = findBdc(document.bdcs, command.bdcId)
  if (resources.anchorReferenceService.isReferenced(document.data, bdc.id)) {
    switch (command.placement.kind) {
      case BDC_LOCATION.CATALOG:
        fail(`Le retour au catalogue du bdc ancré ${bdc.id} exige le retrait de son ancre.`)
      case BDC_LOCATION.PAGE:
        switch (command.placement.pageId) {
          case bdc.pageId:
            break
          default:
            fail(`Déplacer le bdc ancré ${bdc.id} exige de déplacer aussi son ancre.`)
        }
        break
      case BDC_LOCATION.PARENT:
        fail(`Le bdc ancré ${bdc.id} ne peut pas être placé dans un autre BDC.`)
    }
  }
  return placeBdc(document, bdc, command.placement)
}

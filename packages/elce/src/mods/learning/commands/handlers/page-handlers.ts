import type { PageId } from '../../../../core/document/content-document-types'
import { insertAt, removeValue } from '../../../../core/document/collection-operations'
import { authoredTextToPlainText } from '../../../../core/document/rich-text-utils'
import { BDC_LOCATION } from '../../../../core/document/content-location'
import type { LearningDocumentService } from '../../document/learning-document-service'
import type { LearningPage } from '../../document/learning-document-types'
import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../../learning-definition'
import { CHAPTER_TYPE, CHAPTER_TYPE_CONFIG, SCENARIO_ENTRY_KIND } from '../../organization/learning-organization-config'
import { PAGE_LOCATION } from '../../organization/learning-page-placement'
import type { PagePlacement } from '../../organization/learning-page-placement'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import type { LearningCommandHandlers, LearningCommandOf } from '../processing/learning-command-handlers'
import { fail } from '../operations/command-helpers'
import { createBdcUnits } from './bdc-creation'
import { deleteBdcUnits } from './bdc-deletion'
import { readEntries, writeEntries } from './scenario-entries'

/** Tells whether an entry is the one of a page. */
const isPageEntry = (pageId: PageId) => (entry: { readonly kind: string; readonly pageId?: PageId }): boolean =>
  entry.kind === SCENARIO_ENTRY_KIND.PAGE && entry.pageId === pageId

/** Takes a page out of the collection that holds it: the catalog, the root scenario or its chapter; a page held nowhere writes nothing. */
function detachPage(transaction: LearningTransaction, page: LearningPage): void {
  const catalog = transaction.catalog()
  if (catalog.pageIds.includes(page.id)) {
    transaction.writeCatalog({ ...catalog, pageIds: removeValue(catalog.pageIds, page.id) })
    return
  }
  const entries = readEntries(transaction, page.chapterId)
  const remaining = entries.filter((entry) => !isPageEntry(page.id)(entry))
  if (remaining.length !== entries.length) writeEntries(transaction, page.chapterId, remaining)
}

/** Installs a page at its new placement, whose index counts the collection without the page. */
function placePage(transaction: LearningTransaction, page: LearningPage, placement: PagePlacement): void {
  const destinationChapterId = placement.kind === PAGE_LOCATION.CHAPTER ? placement.chapterId : null
  const requestedIndex = placement.kind === PAGE_LOCATION.CATALOG ? undefined : placement.index
  const destinationEntries = placement.kind === PAGE_LOCATION.CATALOG ? [] : readEntries(transaction, destinationChapterId)
  const sourceIndex = destinationEntries.findIndex(isPageEntry(page.id))
  const insertionIndex = requestedIndex !== undefined && sourceIndex >= 0 && sourceIndex < requestedIndex ? requestedIndex - 1 : requestedIndex
  detachPage(transaction, page)
  if (placement.kind === PAGE_LOCATION.CATALOG) {
    const catalog = transaction.catalog()
    transaction.writeCatalog({ ...catalog, pageIds: [...catalog.pageIds, page.id] })
  } else {
    writeEntries(
      transaction,
      destinationChapterId,
      insertAt(readEntries(transaction, destinationChapterId), { kind: SCENARIO_ENTRY_KIND.PAGE, pageId: page.id }, insertionIndex),
    )
  }
  if (page.chapterId !== destinationChapterId) transaction.writePage({ ...page, chapterId: destinationChapterId })
}

/** Creates a page at its placement with its first BDC: a Carousel and its first Card in a Diapo, a Section or a Question in a Flux page. */
function createPage(
  transaction: LearningTransaction,
  command: LearningCommandOf<'page.create'>,
  resources: LearningCommandResourceServices,
  documentService: LearningDocumentService,
): void {
  if (transaction.hasPage(command.pageId)) fail(`Page déjà présente : ${command.pageId}`)
  if (transaction.hasBdc(command.bdcId)) fail(`Bdc déjà présent : ${command.bdcId}`)
  const page: LearningPage = {
    id: command.pageId,
    name: command.name?.trim() || documentService.nextPageNameAmong(transaction.pages()),
    type: command.pageType ?? PAGE_TYPE.FLUX,
    chapterId: null,
    bdcIds: [],
  }
  transaction.writePage(page)
  placePage(transaction, page, command.placement)
  const placement = { kind: BDC_LOCATION.PAGE, pageId: page.id } as const
  switch (page.type) {
    case PAGE_TYPE.DIAPO:
      if (command.defaultBdcType !== undefined || command.initialCardBdcId === undefined) {
        fail('Une page Diapo reçoit un BDC Carousel initial et sa première carte identifiée.')
      }
      createBdcUnits(transaction, {
        type: 'bdc.create',
        bdcId: command.bdcId,
        bdcType: BDC_TYPE.CAROUSEL,
        presetId: DEFAULT_PRESET_ID.CAROUSEL,
        initialCardBdcId: command.initialCardBdcId,
        placement,
      }, resources)
      return
    case PAGE_TYPE.FLUX: {
      if (command.initialCardBdcId !== undefined) fail('Une page Flux ne reçoit pas de carte Carousel initiale.')
      const initialBdcType = command.defaultBdcType ?? CHAPTER_TYPE_CONFIG[CHAPTER_TYPE.STANDARD].defaultBdcType
      switch (initialBdcType) {
        case BDC_TYPE.SECTION:
          createBdcUnits(transaction, { type: 'bdc.create', bdcId: command.bdcId, bdcType: BDC_TYPE.SECTION, presetId: DEFAULT_PRESET_ID.SECTION, placement }, resources)
          return
        case BDC_TYPE.QUESTION:
          createBdcUnits(transaction, { type: 'bdc.create', bdcId: command.bdcId, bdcType: BDC_TYPE.QUESTION, presetId: DEFAULT_PRESET_ID.QUESTION, placement }, resources)
          return
      }
    }
    default:
      fail(`Type de page non pris en charge : ${page.type}`)
  }
}

/** Builds the handlers of the page commands, which touch the page unit and the one collection that lists it. */
export function createPageHandlers(resources: LearningCommandResourceServices, documentService: LearningDocumentService) {
  return {
    'page.create': (transaction, command) => {
      createPage(transaction, command, resources, documentService)
    },
    'page.rename': (transaction, command) => {
      const page = transaction.page(command.pageId)
      if (authoredTextToPlainText(command.name).trim().length === 0) fail(`Le nom de la page ne peut pas être vide : ${command.pageId}`)
      transaction.writePage({ ...page, name: command.name })
    },
    'page.early-exit.set': (transaction, command) => {
      const page = transaction.page(command.pageId)
      const { allowEarlyExit: _previous, ...pageWithoutOverride } = page
      transaction.writePage(command.allowEarlyExit === null ? pageWithoutOverride : { ...pageWithoutOverride, allowEarlyExit: command.allowEarlyExit })
    },
    'page.move': (transaction, command) => {
      placePage(transaction, transaction.page(command.pageId), command.placement)
    },
    'page.remove': (transaction, command) => {
      placePage(transaction, transaction.page(command.pageId), { kind: PAGE_LOCATION.CATALOG })
    },
    'page.delete': (transaction, command) => {
      const page = transaction.page(command.pageId)
      detachPage(transaction, page)
      for (const bdcId of page.bdcIds) deleteBdcUnits(transaction, bdcId, resources)
      transaction.removePage(page.id)
    },
  } satisfies LearningCommandHandlers
}

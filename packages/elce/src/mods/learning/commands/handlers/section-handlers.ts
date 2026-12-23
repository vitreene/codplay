import type { BdcId } from '../../../../core/document/content-document-types'
import type { RichTextDocument } from '../../../../resources/bdcs/section/domain/section-types'
import type { ElceTextValue } from '../../../../resources/document/rich-text-types'
import { ListReferenceService } from '../../../../resources/list/domain/list-reference-service'
import { BDC_TYPE } from '../../learning-definition'
import type { LearningBdc } from '../../document/learning-document-types'
import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import type { LearningCommandHandlers } from '../processing/learning-command-handlers'
import { fail, requireSectionData } from '../operations/command-helpers'
import { assertTransitionOverride } from '../operations/revelation-commands'
import { deleteBdcUnits } from './bdc-deletion'

const listReferenceService = new ListReferenceService()

/** Reads a Section and fails when the BDC is not a complete Section. */
function readSection(transaction: LearningTransaction, bdcId: BdcId): LearningBdc {
  const section = transaction.bdc(bdcId)
  requireSectionData(section)
  return section
}

/** Checks that a BDC may be anchored in a Section: an illustration the Section owns, outside any page. */
function assertAnchorable(transaction: LearningTransaction, sectionBdcId: BdcId, anchorBdcId: BdcId): void {
  const anchorBdc = transaction.bdc(anchorBdcId)
  if (anchorBdc.type !== BDC_TYPE.CARD && anchorBdc.type !== BDC_TYPE.STATISTICAL_GRAPH) {
    fail(`Seules les Cartes et les Graphes statistiques peuvent être ancrés : ${anchorBdcId}`)
  }
  if (anchorBdc.parentBdcId !== sectionBdcId) fail(`Le BDC illustratif ancré ${anchorBdcId} doit appartenir à la Section ${sectionBdcId}.`)
  if (anchorBdc.pageId !== null) fail(`Le BDC illustratif ancré ${anchorBdcId} ne peut pas être placé directement dans une page.`)
}

/**
 * Replaces the content of a Section and deletes each BDC whose anchor or List
 * reference leaves its text, except the ones to keep. It reads and writes the
 * Section, the BDCs it owns and the units that held them.
 */
export function updateSectionUnits(
  transaction: LearningTransaction,
  resources: LearningCommandResourceServices,
  sectionBdcId: BdcId,
  title: ElceTextValue | undefined,
  markup: string,
  content: RichTextDocument,
  keepUnreferencedBdcIds: readonly BdcId[],
): void {
  const section = readSection(transaction, sectionBdcId)
  const previous = requireSectionData(section)
  const nextAnchorIds = resources.anchorReferenceService.bdcIdsIn(content)
  if (new Set(nextAnchorIds).size !== nextAnchorIds.length) fail('Un même bdc ne peut apparaître qu’une fois dans une Section.')
  for (const anchorBdcId of nextAnchorIds) {
    if (section.pageId === null) fail(`Une Section hors page ne peut pas porter l’ancre ${anchorBdcId}.`)
    assertAnchorable(transaction, sectionBdcId, anchorBdcId)
  }
  const retained = new Set(keepUnreferencedBdcIds)
  for (const removedBdcId of resources.anchorReferenceService.removedBdcIds(previous.content, content)) {
    if (retained.has(removedBdcId)) continue
    if (transaction.bdc(removedBdcId).parentBdcId !== sectionBdcId) fail(`Le bdc retiré de l’ancre ${removedBdcId} n’est pas enfant de sa Section.`)
    deleteBdcUnits(transaction, removedBdcId, resources)
  }
  const nextListIds = new Set(listReferenceService.referencesIn([{ ...section, section: { ...previous, content } }]).map((reference) => reference.bdcId))
  for (const reference of listReferenceService.referencesIn([section])) {
    if (!nextListIds.has(reference.bdcId) && transaction.hasBdc(reference.bdcId)) deleteBdcUnits(transaction, reference.bdcId, resources)
  }
  const updated = readSection(transaction, sectionBdcId)
  const updatedData = requireSectionData(updated)
  transaction.writeBdc({ ...updated, section: { ...updatedData, title: title ?? updatedData.title, markup, content } })
}

/** Builds the handlers of the Section commands. */
export function createSectionHandlers(resources: LearningCommandResourceServices) {
  return {
    'bdc.section.update': (transaction, command) => {
      updateSectionUnits(transaction, resources, command.bdcId, command.title, command.markup, command.content, [])
    },
    'bdc.section.revelation.update': (transaction, command) => {
      const bdc = transaction.bdc(command.bdcId)
      const section = requireSectionData(bdc)
      assertTransitionOverride(command.revelation.intro)
      assertTransitionOverride(command.revelation.outro)
      transaction.writeBdc({ ...bdc, section: { ...section, revelation: command.revelation } })
    },
    'bdc.section.delete': (transaction, command) => {
      const section = transaction.bdc(command.bdcId)
      if (section.type !== BDC_TYPE.SECTION) fail(`Seul un bdc texte peut être supprimé par cette commande : ${command.bdcId}`)
      const data = requireSectionData(section)
      if (section.pageId === null) fail(`La Section ${command.bdcId} n’est pas affectée à une page.`)
      for (const anchorBdcId of new Set(resources.anchorReferenceService.bdcIdsIn(data.content))) {
        const anchorBdc = transaction.bdc(anchorBdcId)
        if (anchorBdc.type !== BDC_TYPE.CARD && anchorBdc.type !== BDC_TYPE.STATISTICAL_GRAPH) {
          fail(`Seules les Cartes et les Graphes statistiques peuvent être ancrés : ${anchorBdcId}`)
        }
        if (anchorBdc.parentBdcId !== section.id) fail(`Le BDC illustratif ancré ${anchorBdcId} doit rester enfant de sa Section.`)
      }
      deleteBdcUnits(transaction, section.id, resources)
    },
  } satisfies LearningCommandHandlers
}

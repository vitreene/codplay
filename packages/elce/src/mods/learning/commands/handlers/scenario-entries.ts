import type { ChapterId, PageId } from '../../../../core/document/content-document-types'
import { SCENARIO_ENTRY_KIND } from '../../organization/learning-organization-config'
import type { ScenarioEntry } from '../../organization/learning-scenario-entry-types'
import type { LearningTransaction } from '../../units/learning-transaction'

/** Lists, in order, the pages an entry list holds directly. */
export function pageIdsOfEntries(entries: readonly ScenarioEntry[]): readonly PageId[] {
  return entries.flatMap((entry) => entry.kind === SCENARIO_ENTRY_KIND.PAGE ? [entry.pageId] : [])
}

/** Reads the ordered entries of the root (`null`) or of one chapter, from its single unit. */
export function readEntries(transaction: LearningTransaction, parentChapterId: ChapterId | null): readonly ScenarioEntry[] {
  return parentChapterId === null ? transaction.rootEntries() : transaction.chapter(parentChapterId).entries
}

/**
 * Replaces the ordered entries of the root or of one chapter. A chapter keeps its
 * direct page index in step with its entries, and only the units that changed are written.
 */
export function writeEntries(transaction: LearningTransaction, parentChapterId: ChapterId | null, entries: readonly ScenarioEntry[]): void {
  if (parentChapterId === null) {
    transaction.writeRootEntries(entries)
    return
  }
  const parent = transaction.chapter(parentChapterId)
  transaction.writeChapter({ ...parent, entries, pageIds: pageIdsOfEntries(entries) }, parent)
}

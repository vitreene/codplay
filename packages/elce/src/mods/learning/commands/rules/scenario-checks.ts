import type { ChapterId, PageId } from '../../../../core/document/content-document-types'
import type { LearningChapter, LearningDocumentData, LearningPage } from '../../document/learning-document-types'
import { CHAPTER_TYPE, MAX_SCENARIO_CHAPTER_DEPTH, SCENARIO_ENTRY_KIND } from '../../organization/learning-organization-config'
import type { ScenarioEntry } from '../../organization/learning-scenario-entry-types'
import { scenarioChapterDepth } from '../../organization/learning-scenario-tree'
import { fail } from '../operations/command-helpers'
import type { BdcCheckLookup } from './bdc-checks'

/** What the scenario checks read: the chapters with their entries, and the root entries. */
export type ScenarioTree = Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'>

/** Lets the scenario checks read pages, chapters and the catalog without a whole document. */
export interface ScenarioLookup extends BdcCheckLookup {
  /** Tells whether the catalog lists the page. */
  isPageInCatalog(pageId: PageId): boolean
  /** Reads the ordered entries of the root (`null`) or of one chapter. */
  entriesOf(parentChapterId: ChapterId | null): readonly ScenarioEntry[] | undefined
}

/** Lists the direct page identifiers of an entry list, in order. */
function directPageIds(entries: readonly ScenarioEntry[]): readonly PageId[] {
  return entries.flatMap((entry) => entry.kind === SCENARIO_ENTRY_KIND.PAGE ? [entry.pageId] : [])
}

/** Finds the number of chapter levels a chapter contains, itself included. */
export function chapterSubtreeHeight(chapters: readonly LearningChapter[], chapterId: ChapterId): number {
  const chapter = chapters.find((candidate) => candidate.id === chapterId)
  if (chapter === undefined) return 0
  const childHeights = chapter.entries.flatMap((entry) => entry.kind === SCENARIO_ENTRY_KIND.CHAPTER
    ? [chapterSubtreeHeight(chapters, entry.chapterId)]
    : [])
  return 1 + Math.max(0, ...childHeights)
}

/** Builds a key that tells two entries of a list apart. */
function entryIdentity(entry: ScenarioEntry): string {
  return entry.kind === SCENARIO_ENTRY_KIND.PAGE ? `page:${entry.pageId}` : `chapter:${entry.chapterId}`
}

/**
 * Checks one ordered entry list of the root or of a chapter. Nothing appears twice;
 * each entry that was not in `previousEntries` names an existing scenario page that
 * points back to its parent and is not in the catalog, or an existing chapter whose
 * subtree respects the depth and Evaluation nesting limits. Entries already there are
 * not read again, so reordering a long list costs no more than reordering a short one.
 */
export function assertScenarioEntries(
  tree: ScenarioTree,
  lookup: ScenarioLookup,
  parentChapterId: ChapterId | null,
  entries: readonly ScenarioEntry[],
  previousEntries: readonly ScenarioEntry[],
): void {
  const parentDepth = parentChapterId === null ? 0 : scenarioChapterDepth(tree, parentChapterId)
  const parent = parentChapterId === null ? undefined : tree.chapters.find((chapter) => chapter.id === parentChapterId)
  const seen = new Set<string>()
  const known = new Set(previousEntries.map(entryIdentity))
  for (const entry of entries) {
    const identity = entryIdentity(entry)
    if (seen.has(identity)) {
      fail(entry.kind === SCENARIO_ENTRY_KIND.PAGE
        ? `Page présente plusieurs fois dans le scénario : ${entry.pageId}`
        : `Chapitre présent plusieurs fois dans le scénario : ${entry.chapterId}`)
    }
    seen.add(identity)
    if (known.has(identity)) continue
    switch (entry.kind) {
      case SCENARIO_ENTRY_KIND.PAGE: {
        const page = lookup.page(entry.pageId)
        if (page === undefined) fail(`Page de scénario inconnue : ${entry.pageId}`)
        if (page.chapterId !== parentChapterId) fail(`Affectation de chapitre incohérente : ${entry.pageId}`)
        if (lookup.isPageInCatalog(entry.pageId)) fail(`Une page du catalogue ne peut pas être dans le scénario : ${entry.pageId}`)
        break
      }
      case SCENARIO_ENTRY_KIND.CHAPTER: {
        const chapter = tree.chapters.find((candidate) => candidate.id === entry.chapterId)
        if (chapter === undefined) fail(`Entrée de chapitre inconnue : ${entry.chapterId}`)
        if (parentDepth + chapterSubtreeHeight(tree.chapters, chapter.id) > MAX_SCENARIO_CHAPTER_DEPTH) {
          fail(`La profondeur maximale est de ${MAX_SCENARIO_CHAPTER_DEPTH} niveaux.`)
        }
        if (parent?.type === CHAPTER_TYPE.EVALUATION) fail('Un chapitre Évaluation ne peut pas contenir de sous-chapitre.')
        if (parentChapterId !== null && chapter.type === CHAPTER_TYPE.EVALUATION) fail('Un chapitre Évaluation ne peut pas être imbriqué.')
        break
      }
    }
  }
}

/** Checks a chapter's direct page index against its own entries. */
export function assertChapterPageIndex(chapter: LearningChapter): void {
  const expected = directPageIds(chapter.entries)
  if (expected.length !== chapter.pageIds.length || expected.some((pageId, index) => chapter.pageIds[index] !== pageId)) {
    fail(`L’index des pages directes du chapitre est incohérent : ${chapter.id}`)
  }
}

/** Checks that every chapter has one entry in the scenario tree, and only one. */
export function assertEveryChapterIsInTheTree(tree: ScenarioTree): void {
  const entered = [...tree.scenarioEntries, ...tree.chapters.flatMap((chapter) => chapter.entries)]
    .flatMap((entry) => entry.kind === SCENARIO_ENTRY_KIND.CHAPTER ? [entry.chapterId] : [])
  if (new Set(entered).size !== tree.chapters.length || entered.length !== tree.chapters.length) {
    fail('Chaque chapitre doit avoir une entrée unique dans l’arborescence du scénario.')
  }
}

/**
 * Checks where one page stands: in the catalog without a chapter, or listed once by
 * the entries of its parent. A page that was removed must not stay listed anywhere.
 */
export function assertPagePlacement(pageId: PageId, page: LearningPage | undefined, previous: LearningPage | undefined, lookup: ScenarioLookup): void {
  const inCatalog = lookup.isPageInCatalog(pageId)
  const parentChapterId = (page ?? previous)?.chapterId ?? null
  const listed = lookup.entriesOf(parentChapterId)?.some((entry) => entry.kind === SCENARIO_ENTRY_KIND.PAGE && entry.pageId === pageId) === true
  if (page === undefined) {
    if (inCatalog || listed) fail(`Page supprimée encore placée : ${pageId}`)
    return
  }
  if (inCatalog && listed) fail(`Une page du catalogue ne peut pas être dans le scénario : ${pageId}`)
  if (inCatalog && page.chapterId !== null) fail(`Une page du catalogue ne peut pas rester affectée à un chapitre : ${pageId}`)
  if (!inCatalog && !listed) fail(`Page absente du scénario et du catalogue : ${pageId}`)
}

/** Checks what a page lists: each BDC exists once, belongs to the page and has no parent BDC. */
export function assertPageBdcs(page: LearningPage, lookup: BdcCheckLookup): void {
  if (new Set(page.bdcIds).size !== page.bdcIds.length) fail(`Bdc placé deux fois dans la page ${page.id}`)
  for (const bdcId of page.bdcIds) {
    const bdc = lookup.bdc(bdcId)
    if (bdc === undefined) fail(`Bdc inconnu dans la page ${page.id} : ${bdcId}`)
    if (bdc.pageId !== page.id || bdc.parentBdcId !== null) fail(`Affectation de bdc incohérente : ${bdcId}`)
  }
}

import type { MediaMetadata } from '../../../core/document/content-document-types'
import type { UnitTransaction } from '../../../core/units/unit-store'
import type { QuizHuntDocument, QuizHuntPage, QuizHuntRootEntry } from '../document/quiz-hunt-document-types'
import type { QuizHuntCatalogUnit, QuizHuntChapterUnit, QuizHuntDocumentUnit } from '../units/quiz-hunt-unit-types'
import {
  CATALOG_UNIT_KEY,
  DOCUMENT_UNIT_KEY,
  bdcUnitKey,
  chapterScenarioUnitKey,
  chapterUnitKey,
  mediaUnitKey,
  pageUnitKey,
  ROOT_SCENARIO_KEY,
} from '../units/quiz-hunt-unit-types'

/** Gives a Quiz Hunt command typed access to the units it owns. */
export class QuizHuntUnitTransaction {
  /** Underlying atomic unit transaction. */
  private readonly transaction: UnitTransaction

  /** Wraps the core transaction with Quiz Hunt unit types and keys. */
  public constructor(transaction: UnitTransaction) {
    this.transaction = transaction
  }

  /** Reads the document unit. */
  public document(): QuizHuntDocumentUnit {
    return this.transaction.read(DOCUMENT_UNIT_KEY) as QuizHuntDocumentUnit
  }

  /** Replaces the document unit. */
  public writeDocument(document: QuizHuntDocumentUnit): void {
    this.transaction.write(DOCUMENT_UNIT_KEY, document)
  }

  /** Reads one chapter's ordered page ids or the root scenario entries. */
  public scenario(chapterId: string | null): readonly string[] | readonly QuizHuntRootEntry[] {
    return chapterId === null
      ? this.transaction.read(ROOT_SCENARIO_KEY) as readonly QuizHuntRootEntry[]
      : this.transaction.read(chapterScenarioUnitKey(chapterId)) as readonly string[]
  }

  /** Replaces one chapter page list or the root scenario entries. */
  public writeScenario(chapterId: string | null, entries: readonly string[] | readonly QuizHuntRootEntry[]): void {
    this.transaction.write(chapterId === null ? ROOT_SCENARIO_KEY : chapterScenarioUnitKey(chapterId), entries)
  }

  /** Reads one chapter unit. */
  public chapter(chapterId: string): QuizHuntChapterUnit | undefined {
    return this.transaction.read(chapterUnitKey(chapterId)) as QuizHuntChapterUnit | undefined
  }

  /** Tells whether one chapter unit exists. */
  public hasChapter(chapterId: string): boolean {
    return this.transaction.has(chapterUnitKey(chapterId))
  }

  /** Adds or replaces one chapter unit. */
  public writeChapter(chapter: QuizHuntChapterUnit): void {
    this.transaction.write(chapterUnitKey(chapter.id), chapter)
  }

  /** Removes one chapter unit and its ordered page list. */
  public removeChapter(chapterId: string): void {
    this.transaction.remove(chapterUnitKey(chapterId))
    this.transaction.remove(chapterScenarioUnitKey(chapterId))
  }

  /** Reads one page unit. */
  public page(pageId: string): QuizHuntPage | undefined {
    return this.transaction.read(pageUnitKey(pageId)) as QuizHuntPage | undefined
  }

  /** Tells whether one page unit exists. */
  public hasPage(pageId: string): boolean {
    return this.transaction.has(pageUnitKey(pageId))
  }

  /** Adds or replaces one page unit. */
  public writePage(page: QuizHuntPage): void {
    this.transaction.write(pageUnitKey(page.id), page)
  }

  /** Removes one page unit. */
  public removePage(pageId: string): void {
    this.transaction.remove(pageUnitKey(pageId))
  }

  /** Reads one BDC unit. */
  public bdc(bdcId: string): QuizHuntDocument['bdcs'][number] | undefined {
    return this.transaction.read(bdcUnitKey(bdcId)) as QuizHuntDocument['bdcs'][number] | undefined
  }

  /** Tells whether one BDC unit exists. */
  public hasBdc(bdcId: string): boolean {
    return this.transaction.has(bdcUnitKey(bdcId))
  }

  /** Adds or replaces one BDC unit. */
  public writeBdc(bdc: QuizHuntDocument['bdcs'][number]): void {
    this.transaction.write(bdcUnitKey(bdc.id), bdc)
  }

  /** Removes one BDC unit. */
  public removeBdc(bdcId: string): void {
    this.transaction.remove(bdcUnitKey(bdcId))
  }

  /** Reads one media unit. */
  public media(mediaId: string): MediaMetadata | undefined {
    return this.transaction.read(mediaUnitKey(mediaId)) as MediaMetadata | undefined
  }

  /** Tells whether one media unit exists. */
  public hasMedia(mediaId: string): boolean {
    return this.transaction.has(mediaUnitKey(mediaId))
  }

  /** Adds or replaces one media unit. */
  public writeMedia(media: MediaMetadata): void {
    this.transaction.write(mediaUnitKey(media.id), media)
  }

  /** Reads the detached page and BDC lists. */
  public catalog(): QuizHuntCatalogUnit {
    return this.transaction.read(CATALOG_UNIT_KEY) as QuizHuntCatalogUnit
  }

  /** Replaces the detached page and BDC lists. */
  public writeCatalog(catalog: QuizHuntCatalogUnit): void {
    this.transaction.write(CATALOG_UNIT_KEY, catalog)
  }

  /** Reads an index of units by kind without assembling the document. */
  public keysOfKind(kind: string): readonly string[] {
    return this.transaction.keysOfKind(kind)
  }
}

import type { UnitTransaction } from '../../../core/units/unit-store'
import type { BdcId, ChapterId, MediaId, MediaMetadata, PageId } from '../../../core/document/content-document-types'
import { LearningDocument } from '../document/learning-document'
import type { LearningBdc, LearningChapter, LearningDocumentData, LearningPage } from '../document/learning-document-types'
import type { ScenarioEntry } from '../organization/learning-scenario-entry-types'
import type { LearningUnitProjection } from './learning-unit-projection'
import {
  CATALOG_UNIT_KEY,
  DOCUMENT_UNIT_KEY,
  LEARNING_UNIT_KIND,
  ROOT_SCENARIO_KEY,
  bdcUnitKey,
  chapterScenarioUnitKey,
  chapterUnitKey,
  mediaUnitKey,
  pageUnitKey,
} from './learning-unit-types'
import type { LearningCatalogUnit, LearningDocumentUnit } from './learning-unit-types'

/** Gives a command typed access to the Learning units it reads and writes. */
export class LearningTransaction {
  /** The unit transaction the command writes through. */
  private readonly transaction: UnitTransaction
  /** Assembles chapters and documents from units. */
  private readonly projection: LearningUnitProjection

  /** Wraps a unit transaction; the projection assembles chapters and, for commands that need it, the whole document. */
  public constructor(transaction: UnitTransaction, projection: LearningUnitProjection) {
    this.transaction = transaction
    this.projection = projection
  }

  /** Reads the `document` unit. */
  public document(): LearningDocumentUnit {
    return this.transaction.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
  }

  /** Replaces the `document` unit. */
  public writeDocument(unit: LearningDocumentUnit): void {
    this.transaction.write(DOCUMENT_UNIT_KEY, unit)
  }

  /** Tells whether a page exists. */
  public hasPage(pageId: PageId): boolean {
    return this.transaction.has(pageUnitKey(pageId))
  }

  /** Reads one page, or fails when it does not exist. */
  public page(pageId: PageId): LearningPage {
    const page = this.transaction.read(pageUnitKey(pageId)) as LearningPage | undefined
    if (page === undefined) throw new Error(`Page inconnue : ${pageId}`)
    return page
  }

  /** Reads every page; only a command that needs all page names, such as automatic naming, calls it. */
  public pages(): readonly LearningPage[] {
    return this.transaction.keysOfKind(LEARNING_UNIT_KIND.PAGE).map((key) => this.transaction.read(key) as LearningPage)
  }

  /** Replaces one page unit. */
  public writePage(page: LearningPage): void {
    this.transaction.write(pageUnitKey(page.id), page)
  }

  /** Reads the `catalog` unit. */
  public catalog(): LearningCatalogUnit {
    return this.transaction.read(CATALOG_UNIT_KEY) as LearningCatalogUnit
  }

  /** Replaces the `catalog` unit. */
  public writeCatalog(unit: LearningCatalogUnit): void {
    this.transaction.write(CATALOG_UNIT_KEY, unit)
  }

  /** Tells whether a BDC exists. */
  public hasBdc(bdcId: BdcId): boolean {
    return this.transaction.has(bdcUnitKey(bdcId))
  }

  /** Removes one BDC unit. */
  public removeBdc(bdcId: BdcId): void {
    this.transaction.remove(bdcUnitKey(bdcId))
  }

  /** Reads one BDC, or fails when it does not exist. */
  public bdc(bdcId: BdcId): LearningBdc {
    const bdc = this.transaction.read(bdcUnitKey(bdcId)) as LearningBdc | undefined
    if (bdc === undefined) throw new Error(`Bdc inconnu : ${bdcId}`)
    return bdc
  }

  /** Replaces one BDC unit. */
  public writeBdc(bdc: LearningBdc): void {
    this.transaction.write(bdcUnitKey(bdc.id), bdc)
  }

  /** Reads one media record, or `undefined` when there is none. */
  public media(mediaId: MediaId): MediaMetadata | undefined {
    return this.transaction.read(mediaUnitKey(mediaId)) as MediaMetadata | undefined
  }

  /** Tells whether a media record exists. */
  public hasMedia(mediaId: MediaId): boolean {
    return this.transaction.has(mediaUnitKey(mediaId))
  }

  /** Replaces one media unit. */
  public writeMedia(media: MediaMetadata): void {
    this.transaction.write(mediaUnitKey(media.id), media)
  }

  /** Removes one media unit. */
  public removeMedia(mediaId: MediaId): void {
    this.transaction.remove(mediaUnitKey(mediaId))
  }

  /** Reads every BDC; only a command that must find the BDCs referring to something, such as a media merge, calls it. */
  public bdcs(): readonly LearningBdc[] {
    return this.transaction.keysOfKind(LEARNING_UNIT_KIND.BDC).map((key) => this.transaction.read(key) as LearningBdc)
  }

  /** Reads the root scenario entries. */
  public rootEntries(): readonly ScenarioEntry[] {
    return this.transaction.read(ROOT_SCENARIO_KEY) as readonly ScenarioEntry[]
  }

  /** Replaces the root scenario entries. */
  public writeRootEntries(entries: readonly ScenarioEntry[]): void {
    this.transaction.write(ROOT_SCENARIO_KEY, entries)
  }

  /** Tells whether a chapter exists. */
  public hasChapter(chapterId: ChapterId): boolean {
    return this.transaction.has(chapterUnitKey(chapterId))
  }

  /** Reads one chapter with its entries, or fails when it does not exist. */
  public chapter(chapterId: ChapterId): LearningChapter {
    if (!this.hasChapter(chapterId)) throw new Error(`Chapitre inconnu : ${chapterId}`)
    return this.projection.assembleChapter(this.transaction, chapterUnitKey(chapterId))
  }

  /** Writes a chapter's two units, leaving untouched the one that did not change. */
  public writeChapter(chapter: LearningChapter, previous?: LearningChapter): void {
    this.projection.writeChapter(this.transaction, chapter, previous)
  }

  /** Removes a chapter and its entries. */
  public removeChapter(chapterId: ChapterId): void {
    this.transaction.remove(chapterUnitKey(chapterId))
    this.transaction.remove(chapterScenarioUnitKey(chapterId))
  }

  /** Removes one page unit. */
  public removePage(pageId: PageId): void {
    this.transaction.remove(pageUnitKey(pageId))
  }

  /** Reads the chapters and the root entries, which the scenario helpers need; pages and BDCs stay unread. */
  public scenarioTree(): Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'> {
    return this.projection.readScenarioTree(this.transaction)
  }

  /** Assembles the whole document as it stands inside the transaction; costs a pass over the unit lists. */
  public view(): LearningDocument {
    return new LearningDocument(this.projection.readData(this.transaction))
  }
}

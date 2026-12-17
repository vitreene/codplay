import type { UnitReader } from '../../../core/units/unit-types'
import type { UnitTransaction } from '../../../core/units/unit-store'
import type { LearningChapter, LearningDocumentData } from '../document/learning-document-types'
import { unitIdOf } from '../../../core/units/unit-key'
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
import type { LearningCatalogUnit, LearningChapterUnit, LearningDocumentUnit } from './learning-unit-types'

/** Tells whether two records hold the same value, field by field and by reference. */
function sameFields(first: object, second: object): boolean {
  const firstEntries = Object.entries(first)
  return firstEntries.length === Object.keys(second).length
    && firstEntries.every(([name, value]) => (second as Record<string, unknown>)[name] === value)
}

/** Splits the document value into its `document` unit, keeping every field that is not a list. */
function documentUnitOf(data: LearningDocumentData): LearningDocumentUnit {
  const { chapters, pages, scenarioEntries, bdcs, medias, catalogPageIds, catalogBdcIds, ...unit } = data
  void [chapters, pages, scenarioEntries, bdcs, medias, catalogPageIds, catalogBdcIds]
  return unit
}

/** Splits a chapter into its `chapter` unit and its ordered entries. */
function chapterUnitOf(chapter: LearningChapter): LearningChapterUnit {
  const { entries, ...unit } = chapter
  void entries
  return unit
}

/**
 * Converts between the Learning document value and its units. It owns the one
 * rule that says which unit holds which part of the document.
 */
export class LearningUnitProjection {
  /** The chapters last assembled, so an unchanged chapter keeps its identity. */
  private readonly assembledChapters = new Map<string, { unit: LearningChapterUnit; entries: LearningChapter['entries']; chapter: LearningChapter }>()

  /** Writes every unit of a document, which is how a store is first filled. */
  public writeAll(transaction: UnitTransaction, data: LearningDocumentData): void {
    transaction.write(DOCUMENT_UNIT_KEY, documentUnitOf(data))
    transaction.write(ROOT_SCENARIO_KEY, data.scenarioEntries)
    transaction.write(CATALOG_UNIT_KEY, { pageIds: data.catalogPageIds, bdcIds: data.catalogBdcIds })
    for (const chapter of data.chapters) this.writeChapter(transaction, chapter)
    for (const page of data.pages) transaction.write(pageUnitKey(page.id), page)
    for (const bdc of data.bdcs) transaction.write(bdcUnitKey(bdc.id), bdc)
    for (const media of data.medias) transaction.write(mediaUnitKey(media.id), media)
  }

  /** Assembles the chapters and the root entries, which is all the scenario helpers read; pages and BDCs stay unread. */
  public readScenarioTree(reader: UnitReader): Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'> {
    return {
      scenarioEntries: reader.read(ROOT_SCENARIO_KEY) as LearningDocumentData['scenarioEntries'],
      chapters: reader.keysOfKind(LEARNING_UNIT_KIND.CHAPTER).map((key) => this.assembleChapter(reader, key)),
    }
  }

  /** Assembles the document value from the units; unchanged chapters keep their identity. */
  public readData(reader: UnitReader): LearningDocumentData {
    const catalog = reader.read(CATALOG_UNIT_KEY) as LearningCatalogUnit
    const readAll = <T>(kind: string): T[] => reader.keysOfKind(kind).map((key) => reader.read(key) as T)
    return {
      ...(reader.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit),
      scenarioEntries: reader.read(ROOT_SCENARIO_KEY) as LearningDocumentData['scenarioEntries'],
      catalogPageIds: catalog.pageIds,
      catalogBdcIds: catalog.bdcIds,
      chapters: reader.keysOfKind(LEARNING_UNIT_KIND.CHAPTER).map((key) => this.assembleChapter(reader, key)),
      pages: readAll(LEARNING_UNIT_KIND.PAGE),
      bdcs: readAll(LEARNING_UNIT_KIND.BDC),
      medias: readAll(LEARNING_UNIT_KIND.MEDIA),
    }
  }

  /**
   * Writes the two units a chapter is made of; `previous` lets an unchanged part
   * stay untouched. A chapter written whole is remembered so the view hands back
   * that same object.
   */
  public writeChapter(transaction: UnitTransaction, chapter: LearningChapter, previous?: LearningChapter): void {
    const unit = chapterUnitOf(chapter)
    const unitChanged = previous === undefined || !sameFields(chapterUnitOf(previous), unit)
    const entriesChanged = previous === undefined || previous.entries !== chapter.entries
    if (unitChanged) transaction.write(chapterUnitKey(chapter.id), unit)
    if (entriesChanged) transaction.write(chapterScenarioUnitKey(chapter.id), chapter.entries)
    if (unitChanged) this.assembledChapters.set(chapter.id, { unit, entries: chapter.entries, chapter })
  }

  /** Builds a chapter from its two units, reusing the previous object when both are unchanged. */
  public assembleChapter(reader: UnitReader, key: string): LearningChapter {
    const id = unitIdOf(key) as string
    const unit = reader.read(key) as LearningChapterUnit
    const entries = reader.read(chapterScenarioUnitKey(id)) as LearningChapter['entries']
    const known = this.assembledChapters.get(id)
    if (known !== undefined && known.unit === unit && known.entries === entries) return known.chapter
    const chapter: LearningChapter = { ...unit, entries }
    this.assembledChapters.set(id, { unit, entries, chapter })
    return chapter
  }
}

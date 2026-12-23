import type { UnitReader } from '../../../core/units/unit-types'
import type { UnitTransaction } from '../../../core/units/unit-store'
import { unitIdOf } from '../../../core/units/unit-key'
import type { QuizHuntChapter, QuizHuntDocument } from '../document/quiz-hunt-document-types'
import {
  CATALOG_UNIT_KEY,
  DOCUMENT_UNIT_KEY,
  QUIZ_HUNT_UNIT_KIND,
  ROOT_SCENARIO_KEY,
  chapterScenarioUnitKey,
  chapterUnitKey,
} from './quiz-hunt-unit-types'
import type { QuizHuntCatalogUnit, QuizHuntChapterUnit, QuizHuntDocumentUnit } from './quiz-hunt-unit-types'

/** Removes the chapter's ordered pages from its chapter unit. */
function chapterUnitOf(chapter: QuizHuntChapter): QuizHuntChapterUnit {
  const { pageIds, ...unit } = chapter
  void pageIds
  return unit
}

/** Writes every Quiz Hunt unit into a fresh store. */
export class QuizHuntUnitProjection {
  /** Writes the non-list fields into the document unit. */
  public writeAll(transaction: UnitTransaction, document: QuizHuntDocument): void {
    const {
      chapters, pages, scenarioEntries, bdcs, medias, catalogPageIds, catalogBdcIds, ...documentUnit
    } = document
    void [chapters, pages, bdcs, medias]
    transaction.write(DOCUMENT_UNIT_KEY, documentUnit)
    transaction.write(ROOT_SCENARIO_KEY, scenarioEntries)
    transaction.write(CATALOG_UNIT_KEY, { pageIds: catalogPageIds, bdcIds: catalogBdcIds })
    for (const chapter of document.chapters) {
      transaction.write(chapterUnitKey(chapter.id), chapterUnitOf(chapter))
      transaction.write(chapterScenarioUnitKey(chapter.id), chapter.pageIds)
    }
    for (const page of document.pages) transaction.write(`${QUIZ_HUNT_UNIT_KIND.PAGE}:${page.id}`, page)
    for (const bdc of document.bdcs) transaction.write(`${QUIZ_HUNT_UNIT_KIND.BDC}:${bdc.id}`, bdc)
    for (const media of document.medias) transaction.write(`${QUIZ_HUNT_UNIT_KIND.MEDIA}:${media.id}`, media)
  }

  /** Assembles a complete document from the values held by its unit store. */
  public read(reader: UnitReader): QuizHuntDocument {
    const catalog = reader.read(CATALOG_UNIT_KEY) as QuizHuntCatalogUnit
    const readAll = <T>(kind: string): T[] => reader.keysOfKind(kind).map((key) => reader.read(key) as T)
    return {
      ...(reader.read(DOCUMENT_UNIT_KEY) as QuizHuntDocumentUnit),
      scenarioEntries: reader.read(ROOT_SCENARIO_KEY) as QuizHuntDocument['scenarioEntries'],
      catalogPageIds: catalog.pageIds,
      catalogBdcIds: catalog.bdcIds,
      chapters: reader.keysOfKind(QUIZ_HUNT_UNIT_KIND.CHAPTER).map((key) => this.readChapter(reader, key)),
      pages: readAll(QUIZ_HUNT_UNIT_KIND.PAGE),
      bdcs: readAll(QUIZ_HUNT_UNIT_KIND.BDC),
      medias: readAll(QUIZ_HUNT_UNIT_KIND.MEDIA),
    }
  }

  /** Assembles one chapter from its metadata and ordered page ids. */
  private readChapter(reader: UnitReader, key: string): QuizHuntChapter {
    const id = unitIdOf(key) as string
    const chapter = reader.read(key) as QuizHuntChapterUnit
    const pageIds = reader.read(chapterScenarioUnitKey(id)) as QuizHuntChapter['pageIds']
    return { ...chapter, pageIds }
  }
}


import { decodeSqliteText } from '../../../../../resources/document/persistence/sqlite/sqlite-text-values'
import {
  contentBlockFromSqliteRows,
} from '../../../../../resources/document/persistence/sqlite/content-block-queries'
import { carouselContentFromSqliteRows } from '../../../../../resources/bdcs/carousel/persistence/sqlite/carousel-queries'
import { cardContentFromSqliteRow } from '../../../../../resources/bdcs/card/persistence/sqlite/card-queries'
import { questionContentFromSqliteRows } from '../../../../../resources/bdcs/question/persistence/sqlite/question-queries'
import { sectionContentFromSqliteRow } from '../../../../../resources/bdcs/section/persistence/sqlite/section-queries'
import { statisticalGraphContentFromSqliteRow } from '../../../../../resources/bdcs/statistical-graph/persistence/sqlite/statistical-graph-queries'
import { sqliteNullableText, sqliteNumberValue, sqliteStringValue } from '../../../../../core/persistence/sqlite/sqlite-query-types'
import type { SqlRow } from '../../../../../core/persistence/sqlite/sqlite-statements'
import type { MediaMetadata } from '../../../../../core/document/content-document-types'
import type { QuizHuntDocument } from '../../../document/quiz-hunt-document-types'

/** Reconstructs a shared BDC from its identity, placement and resource detail rows. */
export function resourceBdcFromRows(
  row: SqlRow,
  placement: SqlRow | undefined,
  section: SqlRow | undefined,
  question: SqlRow | undefined,
  answerRows: readonly SqlRow[],
  carousel: SqlRow | undefined,
  card: SqlRow | undefined,
  graph: SqlRow | undefined,
  allPlacementRows: readonly SqlRow[],
): QuizHuntDocument['bdcs'][number] {
  return {
    ...contentBlockFromSqliteRows(row, placement),
    type: sqliteStringValue(row, 'content_block_type'),
    section: section === undefined ? null : sectionContentFromSqliteRow(section),
    question: question === undefined ? null : questionContentFromSqliteRows(question, answerRows),
    carousel: carousel === undefined ? null : carouselContentFromSqliteRows(carousel, allPlacementRows),
    card: card === undefined ? null : cardContentFromSqliteRow(card),
    ...(graph === undefined ? {} : { statisticalGraph: statisticalGraphContentFromSqliteRow(graph) }),
  }
}

/** Converts a root scenario row to its page or chapter reference. */
export function scenarioEntryFromRow(row: SqlRow): QuizHuntDocument['scenarioEntries'][number] {
  if (row.chapter_id === null) return { kind: 'page', pageId: sqliteStringValue(row, 'page_id') }
  return { kind: 'chapter', chapterId: sqliteStringValue(row, 'chapter_id') }
}

/** Converts a shared media row to Quiz Hunt media metadata. */
export function mediaFromRow(row: SqlRow): MediaMetadata {
  return {
    id: sqliteStringValue(row, 'media_id'),
    name: sqliteStringValue(row, 'name'),
    mimeType: sqliteStringValue(row, 'mime_type'),
    size: sqliteNumberValue(row, 'size_bytes'),
    caption: sqliteNullableText(row, 'media_caption') ?? '',
  }
}

/** Converts a chapter row to Quiz Hunt chapter metadata and its ordered pages. */
export function chapterFromRow(row: SqlRow, pageIds: readonly string[]): QuizHuntDocument['chapters'][number] {
  return {
    id: sqliteStringValue(row, 'chapter_id'),
    name: decodeSqliteText(sqliteStringValue(row, 'name')) as string,
    type: sqliteStringValue(row, 'chapter_type') as QuizHuntDocument['chapters'][number]['type'],
    pageIds,
  }
}

import { unitIdOf, unitKindOf } from '../../../../../core/units/unit-key'
import type { UnitKey } from '../../../../../core/units/unit-types'
import type { MediaMetadata } from '../../../../../core/document/content-document-types'
import { CARD_BDC_TYPE } from '../../../../../resources/bdcs/card/card-config'
import { prepareCardInsert } from '../../../../../resources/bdcs/card/persistence/sqlite/card-queries'
import { CAROUSEL_BDC_TYPE } from '../../../../../resources/bdcs/carousel/carousel-config'
import { prepareCarouselInsert } from '../../../../../resources/bdcs/carousel/persistence/sqlite/carousel-queries'
import { QUESTION_BDC_TYPE } from '../../../../../resources/bdcs/question/question-config'
import { prepareQuestionInsert } from '../../../../../resources/bdcs/question/persistence/sqlite/question-queries'
import { SECTION_BDC_TYPE } from '../../../../../resources/bdcs/section/section-config'
import { prepareSectionInsert } from '../../../../../resources/bdcs/section/persistence/sqlite/section-queries'
import { STATISTICAL_GRAPH_BDC_TYPE } from '../../../../../resources/bdcs/statistical-graph/statistical-graph-config'
import { prepareStatisticalGraphInsert } from '../../../../../resources/bdcs/statistical-graph/persistence/sqlite/statistical-graph-queries'
import { prepareContentBlockInsert, prepareContentBlockPlacementInsert } from '../../../../../resources/document/persistence/sqlite/content-block-queries'
import { encodeNullableSqliteText } from '../../../../../resources/document/persistence/sqlite/sqlite-text-values'
import { executePreparedQuery, executePreparedQueries, queryRows, serializeOptionalJson } from '../../../../../core/persistence/sqlite/sqlite-statements'
import type { ProjectDatabase } from '../../../../../core/persistence/sqlite/sqlite-statements'
import type { QuizHuntDocument, QuizHuntPage, QuizHuntRootEntry } from '../../../document/quiz-hunt-document-types'
import {
  QUIZ_HUNT_UNIT_KIND,
  ROOT_SCENARIO_KEY,
} from '../../../units/quiz-hunt-unit-types'
import type { QuizHuntCatalogUnit, QuizHuntChapterUnit, QuizHuntDocumentUnit } from '../../../units/quiz-hunt-unit-types'
import { writeQuizHuntSettingsRows } from './quiz-hunt-settings-row-writer'

/** One Quiz Hunt unit value, or undefined when its rows should be removed. */
export interface QuizHuntUnitWrite {
  readonly key: UnitKey
  readonly value: unknown
}

const UPSERT_ORDER = [
  QUIZ_HUNT_UNIT_KIND.DOCUMENT,
  QUIZ_HUNT_UNIT_KIND.MEDIA,
  QUIZ_HUNT_UNIT_KIND.CHAPTER,
  QUIZ_HUNT_UNIT_KIND.PAGE,
] as const

/** Writes only the relational rows owned by each Quiz Hunt unit in a patch. */
export class QuizHuntUnitRowWriter {
  /** Project database used to write unit-owned rows. */
  private readonly database: ProjectDatabase
  /** Project id that scopes all row changes. */
  private readonly projectId: string

  /** Builds a writer scoped to one Quiz Hunt project. */
  public constructor(database: ProjectDatabase, projectId: string) {
    this.database = database
    this.projectId = projectId
  }

  /** Applies a batch by releasing old order/detail rows, then writing its final values. */
  public async write(writes: readonly QuizHuntUnitWrite[]): Promise<void> {
    for (const { key } of writes) await this.release(key)
    for (const { key, value } of writes) if (value === undefined) await this.remove(key)
    const present = writes.filter((write) => write.value !== undefined)
    for (const kind of UPSERT_ORDER) {
      for (const { key, value } of present) if (unitKindOf(key) === kind) await this.upsert(key, value)
    }
    const bdcs = present.filter(({ key }) => unitKindOf(key) === QUIZ_HUNT_UNIT_KIND.BDC)
    for (const { value } of bdcs) await this.upsertBdcIdentity(value as QuizHuntDocument['bdcs'][number])
    for (const { value } of bdcs) await this.writeBdcDetails(value as QuizHuntDocument['bdcs'][number])
    for (const { key, value } of present) await this.writeOrderRows(key, value)
  }

  /** Clears only order and detail rows owned by one unit. */
  private async release(key: UnitKey): Promise<void> {
    const id = unitIdOf(key)
    switch (unitKindOf(key)) {
      case QUIZ_HUNT_UNIT_KIND.SCENARIO:
        if (key === ROOT_SCENARIO_KEY) {
          await queryRows(this.database, 'DELETE FROM scenario_entries WHERE project_id = ? AND parent_chapter_id IS NULL', [this.projectId])
        } else {
          await queryRows(this.database, 'DELETE FROM scenario_entries WHERE project_id = ? AND parent_chapter_id = ?', [this.projectId, id])
        }
        return
      case QUIZ_HUNT_UNIT_KIND.CATALOG:
        await queryRows(this.database, 'DELETE FROM catalog_pages WHERE project_id = ?', [this.projectId])
        await queryRows(this.database,
          'DELETE FROM content_block_placements WHERE project_id = ? AND page_id IS NULL AND parent_content_block_id IS NULL', [this.projectId])
        return
      case QUIZ_HUNT_UNIT_KIND.PAGE:
        await queryRows(this.database, 'DELETE FROM content_block_placements WHERE project_id = ? AND page_id = ?', [this.projectId, id])
        return
      case QUIZ_HUNT_UNIT_KIND.BDC:
        await this.releaseBdcDetails(id as string)
        await queryRows(this.database,
          'DELETE FROM content_block_placements WHERE project_id = ? AND parent_content_block_id = ? AND position IS NOT NULL', [this.projectId, id])
        await queryRows(this.database,
          'DELETE FROM content_block_placements WHERE project_id = ? AND content_block_id = ? AND parent_content_block_id IS NOT NULL AND position IS NULL',
          [this.projectId, id])
    }
  }

  /** Removes one unit's owning rows after dependent placement/detail rows were released. */
  private async remove(key: UnitKey): Promise<void> {
    const id = unitIdOf(key)
    switch (unitKindOf(key)) {
      case QUIZ_HUNT_UNIT_KIND.BDC:
        await queryRows(this.database, 'DELETE FROM content_blocks WHERE project_id = ? AND content_block_id = ?', [this.projectId, id])
        return
      case QUIZ_HUNT_UNIT_KIND.PAGE:
        await queryRows(this.database, 'DELETE FROM quiz_hunt_page_options WHERE project_id = ? AND page_id = ?', [this.projectId, id])
        await queryRows(this.database, 'DELETE FROM pages WHERE project_id = ? AND page_id = ?', [this.projectId, id])
        return
      case QUIZ_HUNT_UNIT_KIND.CHAPTER:
        await queryRows(this.database, 'DELETE FROM chapters WHERE project_id = ? AND chapter_id = ?', [this.projectId, id])
        return
      case QUIZ_HUNT_UNIT_KIND.MEDIA:
        await queryRows(this.database, 'DELETE FROM media_resources WHERE project_id = ? AND media_id = ?', [this.projectId, id])
    }
  }

  /** Upserts simple unit rows before BDC details and order rows. */
  private async upsert(key: UnitKey, value: unknown): Promise<void> {
    switch (unitKindOf(key)) {
      case QUIZ_HUNT_UNIT_KIND.DOCUMENT:
        await this.upsertDocument(value as QuizHuntDocumentUnit)
        return
      case QUIZ_HUNT_UNIT_KIND.MEDIA:
        await this.upsertMedia(value as MediaMetadata)
        return
      case QUIZ_HUNT_UNIT_KIND.CHAPTER:
        await this.upsertChapter(value as QuizHuntChapterUnit)
        return
      case QUIZ_HUNT_UNIT_KIND.PAGE:
        await this.upsertPage(value as QuizHuntPage)
    }
  }

  /** Updates only the project and settings rows owned by the document unit. */
  private async upsertDocument(unit: QuizHuntDocumentUnit): Promise<void> {
    await queryRows(this.database, 'UPDATE projects SET name = ?, appearance_json = ? WHERE project_id = ?',
      [unit.name, serializeOptionalJson(unit.appearance), this.projectId])
    await writeQuizHuntSettingsRows(this.database, unit)
  }

  /** Inserts or updates one chapter's metadata. */
  private async upsertChapter(chapter: QuizHuntChapterUnit): Promise<void> {
    await queryRows(this.database, `
      INSERT INTO chapters (project_id, chapter_id, name, chapter_type)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, chapter_id) DO UPDATE SET name = excluded.name, chapter_type = excluded.chapter_type
    `, [this.projectId, chapter.id, encodeNullableSqliteText(chapter.name), chapter.type])
  }

  /** Inserts or updates one page and its Quiz Hunt options. */
  private async upsertPage(page: QuizHuntPage): Promise<void> {
    await queryRows(this.database, `
      INSERT INTO pages (project_id, page_id, name, page_type, appearance_json, allow_early_exit)
      VALUES (?, ?, ?, ?, ?, NULL)
      ON CONFLICT(project_id, page_id) DO UPDATE SET
        name = excluded.name, page_type = excluded.page_type, appearance_json = excluded.appearance_json
    `, [this.projectId, page.id, encodeNullableSqliteText(page.name), page.type, serializeOptionalJson(page.appearance)])
    await queryRows(this.database, `
      INSERT INTO quiz_hunt_page_options (project_id, page_id, color_id, mandatory)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, page_id) DO UPDATE SET color_id = excluded.color_id, mandatory = excluded.mandatory
    `, [this.projectId, page.id, page.colorId, Number(page.mandatory)])
  }

  /** Inserts or updates media metadata while preserving server-owned file identity. */
  private async upsertMedia(media: MediaMetadata): Promise<void> {
    await queryRows(this.database, `
      INSERT INTO media_resources (project_id, media_id, name, mime_type, size_bytes, media_caption, position)
      VALUES (?, ?, ?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM media_resources WHERE project_id = ?))
      ON CONFLICT(project_id, media_id) DO UPDATE SET
        name = excluded.name, mime_type = excluded.mime_type, size_bytes = excluded.size_bytes,
        media_caption = excluded.media_caption, position = media_resources.position
    `, [this.projectId, media.id, media.name, media.mimeType, media.size, encodeNullableSqliteText(media.caption), this.projectId])
  }

  /** Creates or updates a BDC identity row. */
  private async upsertBdcIdentity(bdc: QuizHuntDocument['bdcs'][number]): Promise<void> {
    await executePreparedQuery(this.database, prepareContentBlockInsert(this.projectId, bdc))
  }

  /** Rewrites the typed detail rows for one BDC and any non-Carousel child placement. */
  private async writeBdcDetails(bdc: QuizHuntDocument['bdcs'][number]): Promise<void> {
    switch (bdc.type) {
      case SECTION_BDC_TYPE:
        if (bdc.section === null) throw new Error(`Section manquante : ${bdc.id}`)
        await executePreparedQuery(this.database, prepareSectionInsert(this.projectId, bdc.id, bdc.section))
        break
      case QUESTION_BDC_TYPE:
        if (bdc.question === null) throw new Error(`Question manquante : ${bdc.id}`)
        await executePreparedQueries(this.database, prepareQuestionInsert(this.projectId, bdc.id, bdc.question))
        break
      case CAROUSEL_BDC_TYPE:
        if (bdc.carousel == null) throw new Error(`Carousel manquant : ${bdc.id}`)
        await executePreparedQuery(this.database, prepareCarouselInsert(this.projectId, bdc.id, bdc.carousel))
        break
      case CARD_BDC_TYPE:
        if (bdc.card == null) throw new Error(`Carte manquante : ${bdc.id}`)
        await executePreparedQuery(this.database, prepareCardInsert(this.projectId, bdc.id, bdc.card))
        break
      case STATISTICAL_GRAPH_BDC_TYPE:
        if (bdc.statisticalGraph == null) throw new Error(`Graphe manquant : ${bdc.id}`)
        await executePreparedQuery(this.database, prepareStatisticalGraphInsert(this.projectId, bdc.id, bdc.statisticalGraph))
        break
      default:
        throw new Error(`Type de BDC Quiz Hunt non pris en charge : ${bdc.type}`)
    }
    if (bdc.parentBdcId === null) return
    const [parent] = await queryRows(this.database,
      'SELECT content_block_type FROM content_blocks WHERE project_id = ? AND content_block_id = ?', [this.projectId, bdc.parentBdcId])
    if (parent?.content_block_type === CAROUSEL_BDC_TYPE) return
    await executePreparedQuery(this.database, prepareContentBlockPlacementInsert(this.projectId, bdc.id, {
      pageId: null,
      parentBdcId: bdc.parentBdcId,
      position: null,
      durationMs: null,
      introTransitionRef: null,
      outroTransitionRef: null,
    }))
  }

  /** Writes scenario, catalog, page and Carousel order rows owned by a unit. */
  private async writeOrderRows(key: UnitKey, value: unknown): Promise<void> {
    switch (unitKindOf(key)) {
      case QUIZ_HUNT_UNIT_KIND.SCENARIO: {
        const chapterId = key === ROOT_SCENARIO_KEY ? null : unitIdOf(key) as string
        const entries = chapterId === null
          ? (value as readonly QuizHuntRootEntry[]).map((entry) => ({
            parentChapterId: null,
            pageId: entry.kind === 'page' ? entry.pageId : null,
            nestedChapterId: entry.kind === 'chapter' ? entry.chapterId : null,
          }))
          : (value as readonly string[]).map((pageId) => ({ parentChapterId: chapterId, pageId, nestedChapterId: null }))
        for (const [position, entry] of entries.entries()) {
          await queryRows(this.database, `
            INSERT INTO scenario_entries (project_id, parent_chapter_id, page_id, chapter_id, position)
            VALUES (?, ?, ?, ?, ?)
          `, [this.projectId, entry.parentChapterId, entry.pageId, entry.nestedChapterId, position])
        }
        return
      }
      case QUIZ_HUNT_UNIT_KIND.CATALOG: {
        const catalog = value as QuizHuntCatalogUnit
        for (const [position, pageId] of catalog.pageIds.entries()) {
          await queryRows(this.database, 'INSERT INTO catalog_pages (project_id, page_id, position) VALUES (?, ?, ?)',
            [this.projectId, pageId, position])
        }
        for (const [position, bdcId] of catalog.bdcIds.entries()) {
          await this.insertPlacement(bdcId, { pageId: null, parentBdcId: null, position, durationMs: null, introTransitionRef: null, outroTransitionRef: null })
        }
        return
      }
      case QUIZ_HUNT_UNIT_KIND.PAGE: {
        for (const [position, bdcId] of (value as QuizHuntPage).bdcIds.entries()) {
          await this.insertPlacement(bdcId, {
            pageId: unitIdOf(key) as string,
            parentBdcId: null,
            position,
            durationMs: null,
            introTransitionRef: null,
            outroTransitionRef: null,
          })
        }
        return
      }
      case QUIZ_HUNT_UNIT_KIND.BDC: {
        const bdc = value as QuizHuntDocument['bdcs'][number]
        for (const [position, entry] of (bdc.carousel?.cards ?? []).entries()) {
          await this.insertPlacement(entry.bdcId, {
            pageId: null,
            parentBdcId: bdc.id,
            position,
            durationMs: entry.durationMs,
            introTransitionRef: entry.introTransitionRef,
            outroTransitionRef: entry.outroTransitionRef,
          })
        }
      }
    }
  }

  /** Deletes one BDC's typed payload rows so the final value can be reinserted. */
  private async releaseBdcDetails(bdcId: string): Promise<void> {
    for (const [table, column] of [
      ['sections', 'content_block_id'],
      ['questions', 'content_block_id'],
      ['carousels', 'content_block_id'],
      ['cards', 'content_block_id'],
      ['statistical_graphs', 'content_block_id'],
    ] as const) {
      await queryRows(this.database, `DELETE FROM ${table} WHERE project_id = ? AND ${column} = ?`, [this.projectId, bdcId])
    }
  }

  /** Inserts one common BDC placement row. */
  private async insertPlacement(
    bdcId: string,
    placement: Readonly<{
      pageId: string | null
      parentBdcId: string | null
      position: number | null
      durationMs: number | null
      introTransitionRef: string | null
      outroTransitionRef: string | null
    }>,
  ): Promise<void> {
    await executePreparedQuery(this.database, prepareContentBlockPlacementInsert(this.projectId, bdcId, placement))
  }
}

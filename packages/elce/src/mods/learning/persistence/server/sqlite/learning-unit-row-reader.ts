import { unitIdOf, unitKindOf } from '../../../../../core/units/unit-key'
import type { UnitKey } from '../../../../../core/units/unit-types'
import type { UnitSource } from '../../../../../core/units/lazy-unit-reader'
import { sqliteStringValue as stringValue } from '../../../../../core/persistence/sqlite/sqlite-query-types'
import { CONTENT_BLOCKS_SQLITE_SELECT, CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT } from '../../../../../resources/document/persistence/sqlite/content-block-queries'
import { CARD_SQLITE_SELECT } from '../../../../../resources/bdcs/card/persistence/sqlite/card-queries'
import { CAROUSEL_SQLITE_SELECT } from '../../../../../resources/bdcs/carousel/persistence/sqlite/carousel-queries'
import { QUESTION_ANSWERS_SQLITE_SELECT, QUESTION_SQLITE_SELECT } from '../../../../../resources/bdcs/question/persistence/sqlite/question-queries'
import { SECTION_SQLITE_SELECT } from '../../../../../resources/bdcs/section/persistence/sqlite/section-queries'
import { STATISTICAL_GRAPH_SQLITE_SELECT } from '../../../../../resources/bdcs/statistical-graph/persistence/sqlite/statistical-graph-queries'
import { CATALOG_UNIT_KEY, DOCUMENT_UNIT_KEY, LEARNING_UNIT_KIND, ROOT_SCENARIO_KEY, chapterScenarioUnitKey } from '../../../units/learning-unit-types'
import type { LearningCatalogUnit, LearningChapterUnit } from '../../../units/learning-unit-types'
import { bdcFromRows, chapterFromRow, documentUnitFromRow, mediaFromRow, pageFromRow, scenarioEntryFromRow } from './learning-row-mappers'
import { byPosition, queryRows } from '../../../../../core/persistence/sqlite/sqlite-statements'
import type { ProjectDatabase, SqlRow } from '../../../../../core/persistence/sqlite/sqlite-statements'

/**
 * Reads the value of a unit from the rows it owns, and only those: the inverse
 * of `LearningUnitRowWriter`. Reading a BDC queries that BDC's rows, never the
 * rest of the document.
 */
export class LearningUnitRowReader implements UnitSource {
  /** The transaction or database the rows are read from. */
  private readonly database: ProjectDatabase
  /** The project the rows belong to. */
  private readonly projectId: string

  /** Builds the reader for one project. */
  public constructor(database: ProjectDatabase, projectId: string) {
    this.database = database
    this.projectId = projectId
  }

  /** Loads the given units; a unit that does not exist is absent from the result. */
  public async load(keys: readonly UnitKey[]): Promise<ReadonlyMap<UnitKey, unknown>> {
    const values = new Map<UnitKey, unknown>()
    for (const key of keys) {
      const value = await this.readUnit(key)
      if (value !== undefined) values.set(key, value)
    }
    return values
  }

  /** Lists the keys of one kind, in the order the units were created. */
  public async keysOfKind(kind: string): Promise<readonly UnitKey[]> {
    const column = (table: string, idColumn: string, order = 'rowid') => this.rows(`SELECT ${idColumn} FROM ${table} WHERE project_id = ? ORDER BY ${order}`)
    const ids = async (table: string, idColumn: string, order?: string) => (await column(table, idColumn, order)).map((row) => stringValue(row, idColumn))
    switch (kind) {
      case LEARNING_UNIT_KIND.DOCUMENT: return [DOCUMENT_UNIT_KEY]
      case LEARNING_UNIT_KIND.CATALOG: return [CATALOG_UNIT_KEY]
      case LEARNING_UNIT_KIND.SCENARIO: return [ROOT_SCENARIO_KEY, ...(await ids('chapters', 'chapter_id')).map(chapterScenarioUnitKey)]
      case LEARNING_UNIT_KIND.CHAPTER: return (await ids('chapters', 'chapter_id')).map((id) => `${kind}:${id}`)
      case LEARNING_UNIT_KIND.PAGE: return (await ids('pages', 'page_id')).map((id) => `${kind}:${id}`)
      case LEARNING_UNIT_KIND.BDC: return (await ids('content_blocks', 'content_block_id')).map((id) => `${kind}:${id}`)
      case LEARNING_UNIT_KIND.MEDIA: return (await ids('media_resources', 'media_id', 'position')).map((id) => `${kind}:${id}`)
      default: throw new Error(`Type d’unité inconnu : ${kind}`)
    }
  }

  /** Reads one unit, or returns `undefined` when its owning row is absent. */
  private async readUnit(key: UnitKey): Promise<unknown> {
    const id = unitIdOf(key)
    switch (unitKindOf(key)) {
      case LEARNING_UNIT_KIND.DOCUMENT: return this.readDocument()
      case LEARNING_UNIT_KIND.SCENARIO: return this.readScenario(key === ROOT_SCENARIO_KEY ? null : id as string)
      case LEARNING_UNIT_KIND.CATALOG: return this.readCatalog()
      case LEARNING_UNIT_KIND.CHAPTER: return this.readChapter(id as string)
      case LEARNING_UNIT_KIND.PAGE: return this.readPage(id as string)
      case LEARNING_UNIT_KIND.BDC: return this.readBdc(id as string)
      case LEARNING_UNIT_KIND.MEDIA: return this.readMedia(id as string)
      default: throw new Error(`Type d’unité inconnu : ${key}`)
    }
  }

  /** Runs one query scoped to the project, with the extra values after the project id. */
  private rows(text: string, ...values: unknown[]): Promise<SqlRow[]> {
    return queryRows(this.database, text, [this.projectId, ...values])
  }

  /** Reads the `document` unit from the project row. */
  private async readDocument(): Promise<unknown> {
    const [row] = await queryRows(this.database, `
      SELECT project_id, name, format_version, default_intro_transition_ref, default_outro_transition_ref,
             summary_json, profile_json, appearance_json, custom_appearance_colors_json
      FROM projects WHERE project_id = ? AND mod_key = 'learning'
    `, [this.projectId])
    return row === undefined ? undefined : documentUnitFromRow(row)
  }

  /** Reads the ordered entries of the root (`null`) or of one chapter. */
  private async readScenario(chapterId: string | null): Promise<unknown> {
    if (chapterId !== null && (await this.rows('SELECT 1 FROM chapters WHERE project_id = ? AND chapter_id = ?', chapterId)).length === 0) return undefined
    const entries = chapterId === null
      ? await this.rows('SELECT * FROM scenario_entries WHERE project_id = ? AND parent_chapter_id IS NULL')
      : await this.rows('SELECT * FROM scenario_entries WHERE project_id = ? AND parent_chapter_id = ?', chapterId)
    return entries.sort(byPosition).map(scenarioEntryFromRow)
  }

  /** Reads the catalog's pages and root BDCs, in order. */
  private async readCatalog(): Promise<LearningCatalogUnit> {
    const [pages, placements] = await Promise.all([
      this.rows('SELECT * FROM catalog_pages WHERE project_id = ? ORDER BY position'),
      this.rows(`${CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT} AND page_id IS NULL AND parent_content_block_id IS NULL ORDER BY position`),
    ])
    return {
      pageIds: pages.map((row) => stringValue(row, 'page_id')),
      bdcIds: placements.map((row) => stringValue(row, 'content_block_id')),
    }
  }

  /** Reads a chapter without its entries, which live in its scenario unit. */
  private async readChapter(chapterId: string): Promise<LearningChapterUnit | undefined> {
    const [row] = await this.rows('SELECT * FROM chapters WHERE project_id = ? AND chapter_id = ?', chapterId)
    if (row === undefined) return undefined
    const scenario = await this.rows('SELECT * FROM scenario_entries WHERE project_id = ? AND parent_chapter_id = ?', chapterId)
    const { entries, ...unit } = chapterFromRow(row, scenario)
    void entries
    return unit
  }

  /** Reads a page with its parent chapter and its ordered direct BDCs. */
  private async readPage(pageId: string): Promise<unknown> {
    const [row] = await this.rows('SELECT * FROM pages WHERE project_id = ? AND page_id = ?', pageId)
    if (row === undefined) return undefined
    const [scenario, placements] = await Promise.all([
      this.rows('SELECT * FROM scenario_entries WHERE project_id = ? AND page_id = ?', pageId),
      this.rows(`${CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT} AND page_id = ?`, pageId),
    ])
    return pageFromRow(row, scenario, placements)
  }

  /** Reads a BDC from its common row, its detail rows and the placements of its children. */
  private async readBdc(bdcId: string): Promise<unknown> {
    const [row] = await this.rows(`${CONTENT_BLOCKS_SQLITE_SELECT} AND content_block_id = ?`, bdcId)
    if (row === undefined) return undefined
    const [own, children, avatar, list, section, question, answers, results, carousel, card, graph] = await Promise.all([
      this.rows(`${CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT} AND parent_content_block_id = ?`, bdcId),
      this.rows('SELECT content_block_id, content_json FROM avatars WHERE project_id = ? AND content_block_id = ?', bdcId),
      this.rows('SELECT content_block_id, content_json FROM list_bdcs WHERE project_id = ? AND content_block_id = ?', bdcId),
      this.rows(`${SECTION_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${QUESTION_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${QUESTION_ANSWERS_SQLITE_SELECT} AND question_content_block_id = ?`, bdcId),
      this.rows('SELECT * FROM evaluation_result_branches WHERE project_id = ? AND result_content_block_id = ?', bdcId),
      this.rows(`${CAROUSEL_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${CARD_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${STATISTICAL_GRAPH_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
    ])
    const byBlock = (rows: readonly SqlRow[]) => new Map(rows.map((detail) => [bdcId, detail]))
    return bdcFromRows(
      row, byBlock(own), byBlock(avatar), byBlock(list), byBlock(section), byBlock(question),
      answers, results, byBlock(carousel), byBlock(card), byBlock(graph), [...own, ...children],
    )
  }

  /** Reads a media record. */
  private async readMedia(mediaId: string): Promise<unknown> {
    const [row] = await this.rows('SELECT * FROM media_resources WHERE project_id = ? AND media_id = ?', mediaId)
    return row === undefined ? undefined : mediaFromRow(row)
  }
}

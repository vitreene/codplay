import { unitIdOf, unitKindOf } from '../../../../../core/units/unit-key'
import type { UnitKey } from '../../../../../core/units/unit-types'
import type { UnitSource } from '../../../../../core/units/lazy-unit-reader'
import { decodeSqliteText } from '../../../../../resources/document/persistence/sqlite/sqlite-text-values'
import { sqliteNullableText, sqliteNumberValue, sqliteStringValue } from '../../../../../core/persistence/sqlite/sqlite-query-types'
import {
  CONTENT_BLOCKS_SQLITE_SELECT,
  CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT,
} from '../../../../../resources/document/persistence/sqlite/content-block-queries'
import { CARD_SQLITE_SELECT } from '../../../../../resources/bdcs/card/persistence/sqlite/card-queries'
import { CAROUSEL_SQLITE_SELECT } from '../../../../../resources/bdcs/carousel/persistence/sqlite/carousel-queries'
import { QUESTION_ANSWERS_SQLITE_SELECT, QUESTION_SQLITE_SELECT } from '../../../../../resources/bdcs/question/persistence/sqlite/question-queries'
import { SECTION_SQLITE_SELECT } from '../../../../../resources/bdcs/section/persistence/sqlite/section-queries'
import { STATISTICAL_GRAPH_SQLITE_SELECT } from '../../../../../resources/bdcs/statistical-graph/persistence/sqlite/statistical-graph-queries'
import {
  CATALOG_UNIT_KEY,
  DOCUMENT_UNIT_KEY,
  QUIZ_HUNT_UNIT_KIND,
  ROOT_SCENARIO_KEY,
  chapterScenarioUnitKey,
} from '../../../units/quiz-hunt-unit-types'
import type { QuizHuntCatalogUnit, QuizHuntChapterUnit, QuizHuntDocumentUnit } from '../../../units/quiz-hunt-unit-types'
import { byPosition, queryRows } from '../../../../../core/persistence/sqlite/sqlite-statements'
import type { ProjectDatabase, SqlRow } from '../../../../../core/persistence/sqlite/sqlite-statements'
import { mediaFromRow, resourceBdcFromRows, scenarioEntryFromRow } from './quiz-hunt-sqlite-row-mappers'

/** Reads requested Quiz Hunt units from the rows each unit owns. */
export class QuizHuntUnitRowReader implements UnitSource {
  /** Project database used to load unit-owned rows. */
  private readonly database: ProjectDatabase
  /** Project id that scopes all row queries. */
  private readonly projectId: string

  /** Builds a reader scoped to one Quiz Hunt project. */
  public constructor(database: ProjectDatabase, projectId: string) {
    this.database = database
    this.projectId = projectId
  }

  /** Loads only the requested unit keys and omits keys without an owning row. */
  public async load(keys: readonly UnitKey[]): Promise<ReadonlyMap<UnitKey, unknown>> {
    const units = new Map<UnitKey, unknown>()
    for (const key of keys) {
      const value = await this.readUnit(key)
      if (value !== undefined) units.set(key, value)
    }
    return units
  }

  /** Lists existing keys of one unit kind in their persisted order. */
  public async keysOfKind(kind: string): Promise<readonly UnitKey[]> {
    const ids = async (table: string, column: string, order = 'rowid') => (await this.rows(
      `SELECT ${column} FROM ${table} WHERE project_id = ? ORDER BY ${order}`,
    )).map((row) => sqliteStringValue(row, column))
    switch (kind) {
      case QUIZ_HUNT_UNIT_KIND.DOCUMENT: return [DOCUMENT_UNIT_KEY]
      case QUIZ_HUNT_UNIT_KIND.CATALOG: return [CATALOG_UNIT_KEY]
      case QUIZ_HUNT_UNIT_KIND.SCENARIO:
        return [ROOT_SCENARIO_KEY, ...(await ids('chapters', 'chapter_id')).map(chapterScenarioUnitKey)]
      case QUIZ_HUNT_UNIT_KIND.CHAPTER: return (await ids('chapters', 'chapter_id')).map((id) => `${kind}:${id}`)
      case QUIZ_HUNT_UNIT_KIND.PAGE: return (await ids('pages', 'page_id')).map((id) => `${kind}:${id}`)
      case QUIZ_HUNT_UNIT_KIND.BDC: return (await ids('content_blocks', 'content_block_id')).map((id) => `${kind}:${id}`)
      case QUIZ_HUNT_UNIT_KIND.MEDIA: return (await ids('media_resources', 'media_id', 'position')).map((id) => `${kind}:${id}`)
      default: throw new Error(`Type d’unité inconnu : ${kind}`)
    }
  }

  /** Reads one unit by its key without loading unrelated document rows. */
  private readUnit(key: UnitKey): Promise<unknown> {
    const id = unitIdOf(key)
    switch (unitKindOf(key)) {
      case QUIZ_HUNT_UNIT_KIND.DOCUMENT: return this.readDocument()
      case QUIZ_HUNT_UNIT_KIND.SCENARIO: return this.readScenario(key === ROOT_SCENARIO_KEY ? null : id as string)
      case QUIZ_HUNT_UNIT_KIND.CATALOG: return this.readCatalog()
      case QUIZ_HUNT_UNIT_KIND.CHAPTER: return this.readChapter(id as string)
      case QUIZ_HUNT_UNIT_KIND.PAGE: return this.readPage(id as string)
      case QUIZ_HUNT_UNIT_KIND.BDC: return this.readBdc(id as string)
      case QUIZ_HUNT_UNIT_KIND.MEDIA: return this.readMedia(id as string)
      default: throw new Error(`Type d’unité inconnu : ${key}`)
    }
  }

  /** Runs a project-scoped query with any extra values after its project id. */
  private rows(sql: string, ...values: unknown[]): Promise<SqlRow[]> {
    return queryRows(this.database, sql, [this.projectId, ...values])
  }

  /** Reads project identity, appearance and Quiz Hunt settings as one document unit. */
  private async readDocument(): Promise<QuizHuntDocumentUnit | undefined> {
    const [project, setting] = await Promise.all([
      queryRows(this.database, "SELECT project_id, name, appearance_json FROM projects WHERE project_id = ? AND mod_key = 'quiz-hunt'", [this.projectId]),
      this.rows('SELECT * FROM quiz_hunt_settings WHERE project_id = ?'),
    ])
    if (project[0] === undefined || setting[0] === undefined) return undefined
    const groups = await this.rows('SELECT group_id, name, color FROM quiz_hunt_groups WHERE project_id = ? ORDER BY position')
    const appearanceJson = sqliteNullableText(project[0], 'appearance_json')
    return {
      id: sqliteStringValue(project[0], 'project_id'),
      name: sqliteStringValue(project[0], 'name'),
      ...(appearanceJson === null ? {} : { appearance: JSON.parse(appearanceJson) }),
      settings: {
        groups: groups.map((row) => ({
          id: sqliteStringValue(row, 'group_id'),
          name: sqliteStringValue(row, 'name'),
          color: sqliteStringValue(row, 'color'),
        })),
        successCardBdcId: sqliteStringValue(setting[0]!, 'success_card_bdc_id'),
        failureCardBdcId: sqliteStringValue(setting[0]!, 'failure_card_bdc_id'),
        seed: sqliteNumberValue(setting[0]!, 'seed'),
        random: sqliteNumberValue(setting[0]!, 'random') !== 0,
        timeBudgetMs: sqliteNumberValue(setting[0]!, 'time_budget_ms'),
        clueDelayMs: sqliteNumberValue(setting[0]!, 'clue_delay_ms'),
        feedbackDelayMs: sqliteNumberValue(setting[0]!, 'feedback_delay_ms'),
        extraEnabled: sqliteNumberValue(setting[0]!, 'extra_enabled') !== 0,
        extraTriggerPageId: sqliteNullableText(setting[0]!, 'extra_trigger_page_id'),
        authoringGridDebug: sqliteNumberValue(setting[0]!, 'authoring_grid_debug') !== 0,
      },
    }
  }

  /** Reads ordered root entries or page ids from one chapter scenario. */
  private async readScenario(chapterId: string | null): Promise<unknown> {
    if (chapterId !== null && (await this.rows('SELECT 1 FROM chapters WHERE project_id = ? AND chapter_id = ?', chapterId)).length === 0) {
      return undefined
    }
    const rows = chapterId === null
      ? await this.rows('SELECT * FROM scenario_entries WHERE project_id = ? AND parent_chapter_id IS NULL')
      : await this.rows('SELECT * FROM scenario_entries WHERE project_id = ? AND parent_chapter_id = ?', chapterId)
    return rows.sort(byPosition).map((row) => chapterId === null
      ? scenarioEntryFromRow(row)
      : sqliteStringValue(row, 'page_id'))
  }

  /** Reads detached page and BDC ordering from catalog tables. */
  private async readCatalog(): Promise<QuizHuntCatalogUnit> {
    const [pages, placements] = await Promise.all([
      this.rows('SELECT page_id FROM catalog_pages WHERE project_id = ? ORDER BY position'),
      this.rows(`${CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT} AND page_id IS NULL AND parent_content_block_id IS NULL ORDER BY position`),
    ])
    return {
      pageIds: pages.map((row) => sqliteStringValue(row, 'page_id')),
      bdcIds: placements.map((row) => sqliteStringValue(row, 'content_block_id')),
    }
  }

  /** Reads chapter metadata; its page order belongs to a scenario unit. */
  private async readChapter(chapterId: string): Promise<QuizHuntChapterUnit | undefined> {
    const [row] = await this.rows('SELECT * FROM chapters WHERE project_id = ? AND chapter_id = ?', chapterId)
    if (row === undefined) return undefined
    return {
      id: sqliteStringValue(row, 'chapter_id'),
      name: decodeSqliteText(sqliteStringValue(row, 'name')) as string,
      type: sqliteStringValue(row, 'chapter_type') as QuizHuntChapterUnit['type'],
    }
  }

  /** Reads one page's identity, chapter, BDC order and Quiz Hunt options. */
  private async readPage(pageId: string): Promise<unknown> {
    const [row, scenario, placements, options] = await Promise.all([
      this.rows('SELECT * FROM pages WHERE project_id = ? AND page_id = ?', pageId),
      this.rows('SELECT parent_chapter_id FROM scenario_entries WHERE project_id = ? AND page_id = ?', pageId),
      this.rows(`${CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT} AND page_id = ? ORDER BY position`, pageId),
      this.rows('SELECT color_id, mandatory FROM quiz_hunt_page_options WHERE project_id = ? AND page_id = ?', pageId),
    ])
    if (row[0] === undefined) return undefined
    const appearanceJson = sqliteNullableText(row[0], 'appearance_json')
    return {
      id: pageId,
      name: decodeSqliteText(sqliteStringValue(row[0], 'name')) as string,
      type: sqliteStringValue(row[0], 'page_type') as 'summary' | 'flux' | 'diapo',
      chapterId: scenario[0] === undefined ? null : sqliteNullableText(scenario[0], 'parent_chapter_id'),
      bdcIds: placements.map((placement) => sqliteStringValue(placement, 'content_block_id')),
      colorId: options[0] === undefined ? null : sqliteNullableText(options[0], 'color_id'),
      mandatory: options[0] !== undefined && sqliteNumberValue(options[0], 'mandatory') !== 0,
      ...(appearanceJson === null ? {} : { appearance: JSON.parse(appearanceJson) }),
    }
  }

  /** Reads one BDC and only its payload, own placement and Carousel children. */
  private async readBdc(bdcId: string): Promise<unknown> {
    const [row] = await this.rows(`${CONTENT_BLOCKS_SQLITE_SELECT} AND content_block_id = ?`, bdcId)
    if (row === undefined) return undefined
    const [placement, children, section, question, answers, carousel, card, graph] = await Promise.all([
      this.rows(`${CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT} AND parent_content_block_id = ?`, bdcId),
      this.rows(`${SECTION_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${QUESTION_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${QUESTION_ANSWERS_SQLITE_SELECT} AND question_content_block_id = ?`, bdcId),
      this.rows(`${CAROUSEL_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${CARD_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
      this.rows(`${STATISTICAL_GRAPH_SQLITE_SELECT} AND content_block_id = ?`, bdcId),
    ])
    const placementById = new Map(placement.map((item) => [bdcId, item]))
    const sectionById = new Map(section.map((item) => [bdcId, item]))
    const questionById = new Map(question.map((item) => [bdcId, item]))
    const carouselById = new Map(carousel.map((item) => [bdcId, item]))
    const cardById = new Map(card.map((item) => [bdcId, item]))
    const graphById = new Map(graph.map((item) => [bdcId, item]))
    return resourceBdcFromRows(
      row,
      placementById.get(bdcId),
      sectionById.get(bdcId),
      questionById.get(bdcId),
      answers,
      carouselById.get(bdcId),
      cardById.get(bdcId),
      graphById.get(bdcId),
      [...placement, ...children],
    )
  }

  /** Reads one media metadata row without loading other resources. */
  private async readMedia(mediaId: string): Promise<unknown> {
    const [row] = await this.rows('SELECT * FROM media_resources WHERE project_id = ? AND media_id = ?', mediaId)
    return row === undefined ? undefined : mediaFromRow(row)
  }
}

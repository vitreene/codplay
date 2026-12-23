import { unitIdOf, unitKindOf } from '../../../../../core/units/unit-key'
import type { UnitKey } from '../../../../../core/units/unit-types'
import type { LearningBdc, LearningPage } from '../../../document/learning-document-types'
import type { MediaMetadata } from '../../../../../core/document/content-document-types'
import { BDC_TYPE } from '../../../learning-definition'
import { CHAPTER_TYPE, SCENARIO_ENTRY_KIND } from '../../../organization/learning-organization-config'
import { DEFAULT_EVALUATION_SETTINGS } from '../../../evaluation/learning-evaluation-config'
import type { ScenarioEntry } from '../../../organization/learning-scenario-entry-types'
import { prepareContentBlockPlacementInsert } from '../../../../../resources/document/persistence/sqlite/content-block-queries'
import { encodeNullableSqliteText as nullableSerializedText } from '../../../../../resources/document/persistence/sqlite/sqlite-text-values'
import { LEARNING_UNIT_KIND, ROOT_SCENARIO_KEY } from '../../../units/learning-unit-types'
import type { LearningCatalogUnit, LearningChapterUnit, LearningDocumentUnit } from '../../../units/learning-unit-types'
import { LearningBdcRows } from './learning-bdc-rows'
import { executePreparedQuery, nullableTextValue, queryRows, serializeOptionalJson } from '../../../../../core/persistence/sqlite/sqlite-statements'
import type { ProjectDatabase } from '../../../../../core/persistence/sqlite/sqlite-statements'

/** One unit to write: its new value, or `undefined` to remove it. */
export interface UnitWrite {
  readonly key: UnitKey
  readonly value: unknown
}

/** The unit kinds whose rows other rows refer to, in the order their rows can be created. */
const UPSERT_ORDER = [
  LEARNING_UNIT_KIND.DOCUMENT,
  LEARNING_UNIT_KIND.MEDIA,
  LEARNING_UNIT_KIND.CHAPTER,
  LEARNING_UNIT_KIND.PAGE,
] as const

/**
 * Writes the rows each unit owns, and only those. A unit owns its content rows;
 * the order rows (scenario, catalog, page and Carousel placements) belong to
 * the unit that lists them. A write runs in four steps so no foreign key or
 * order index is ever violated half-way: release the order and detail rows of
 * every written unit, remove the units that are gone, write the content rows,
 * then write the order rows.
 */
export class LearningUnitRowWriter {
  /** The transaction the rows are written in. */
  private readonly database: ProjectDatabase
  /** The project the rows belong to. */
  private readonly projectId: string
  /** Writes the rows of BDC units. */
  private readonly bdcRows: LearningBdcRows

  /** Builds the writer for one project, inside the caller's transaction. */
  public constructor(database: ProjectDatabase, projectId: string) {
    this.database = database
    this.projectId = projectId
    this.bdcRows = new LearningBdcRows(database, projectId)
  }

  /** Writes a set of units; each unit is written once, in its final value. */
  public async write(writes: readonly UnitWrite[]): Promise<void> {
    for (const { key } of writes) await this.release(key)
    for (const { key, value } of writes) if (value === undefined) await this.remove(key)
    const present = writes.filter((write) => write.value !== undefined)
    for (const kind of UPSERT_ORDER) {
      for (const { key, value } of present) if (unitKindOf(key) === kind) await this.upsert(key, value)
    }
    const bdcs = present.filter(({ key }) => unitKindOf(key) === LEARNING_UNIT_KIND.BDC)
    for (const { value } of bdcs) await this.bdcRows.upsertIdentity(value as LearningBdc)
    for (const { value } of bdcs) await this.writeBdcDetails(value as LearningBdc)
    for (const { key, value } of present) await this.writeOrderRows(key, value)
  }

  /** Releases the order rows and detail rows a unit owns. */
  private async release(key: UnitKey): Promise<void> {
    const { database, projectId } = this
    const id = unitIdOf(key)
    switch (unitKindOf(key)) {
      case LEARNING_UNIT_KIND.SCENARIO:
        if (key === ROOT_SCENARIO_KEY) await queryRows(database, 'DELETE FROM scenario_entries WHERE project_id = ? AND parent_chapter_id IS NULL', [projectId])
        else await queryRows(database, 'DELETE FROM scenario_entries WHERE project_id = ? AND parent_chapter_id = ?', [projectId, id])
        return
      case LEARNING_UNIT_KIND.CATALOG:
        await queryRows(database, 'DELETE FROM catalog_pages WHERE project_id = ?', [projectId])
        await queryRows(database, 'DELETE FROM content_block_placements WHERE project_id = ? AND page_id IS NULL AND parent_content_block_id IS NULL', [projectId])
        return
      case LEARNING_UNIT_KIND.PAGE:
        await queryRows(database, 'DELETE FROM content_block_placements WHERE project_id = ? AND page_id = ?', [projectId, id])
        return
      case LEARNING_UNIT_KIND.BDC:
        await this.bdcRows.releaseDetails(id as string)
        await queryRows(database, 'DELETE FROM content_block_placements WHERE project_id = ? AND parent_content_block_id = ? AND position IS NOT NULL', [projectId, id])
        await queryRows(database, 'DELETE FROM content_block_placements WHERE project_id = ? AND content_block_id = ? AND parent_content_block_id IS NOT NULL AND position IS NULL', [projectId, id])
        return
    }
  }

  /** Deletes the content rows of a unit that no longer exists. */
  private async remove(key: UnitKey): Promise<void> {
    const { database, projectId } = this
    const id = unitIdOf(key)
    switch (unitKindOf(key)) {
      case LEARNING_UNIT_KIND.BDC:
        await queryRows(database, 'DELETE FROM content_blocks WHERE project_id = ? AND content_block_id = ?', [projectId, id])
        return
      case LEARNING_UNIT_KIND.PAGE:
        await queryRows(database, 'DELETE FROM pages WHERE project_id = ? AND page_id = ?', [projectId, id])
        return
      case LEARNING_UNIT_KIND.CHAPTER:
        await queryRows(database, 'DELETE FROM chapters WHERE project_id = ? AND chapter_id = ?', [projectId, id])
        return
      case LEARNING_UNIT_KIND.MEDIA:
        await queryRows(database, 'DELETE FROM media_resources WHERE project_id = ? AND media_id = ?', [projectId, id])
        return
    }
  }

  /** Creates or updates the content row of a unit. */
  private async upsert(key: UnitKey, value: unknown): Promise<void> {
    switch (unitKindOf(key)) {
      case LEARNING_UNIT_KIND.DOCUMENT:
        await this.updateProjectRow(value as LearningDocumentUnit)
        return
      case LEARNING_UNIT_KIND.MEDIA:
        await this.upsertMedia(value as MediaMetadata)
        return
      case LEARNING_UNIT_KIND.CHAPTER:
        await this.upsertChapter(value as LearningChapterUnit)
        return
      case LEARNING_UNIT_KIND.PAGE:
        await this.upsertPage(value as LearningPage)
        return
    }
  }

  /** Writes the project row columns the document unit owns; revision and edit lease belong to the save. */
  private async updateProjectRow(unit: LearningDocumentUnit): Promise<void> {
    await queryRows(this.database, `
      UPDATE projects
      SET name = ?, format_version = ?,
          default_intro_transition_ref = ?, default_outro_transition_ref = ?,
          summary_json = ?, profile_json = ?, appearance_json = ?, custom_appearance_colors_json = ?
      WHERE project_id = ?
    `, [
      unit.name,
      unit.version,
      unit.revelationDefaults.intro,
      unit.revelationDefaults.outro,
      JSON.stringify(unit.summary),
      JSON.stringify(unit.profile),
      serializeOptionalJson(unit.appearance),
      JSON.stringify(unit.customAppearanceColors),
      this.projectId,
    ])
  }

  /** Creates or updates a media row. Without a position a new row goes last and an existing one keeps its place; the file keys the server stored stay. */
  public async upsertMedia(media: MediaMetadata, position?: number): Promise<void> {
    const append = position === undefined
    await queryRows(this.database, `
      INSERT INTO media_resources (
        project_id, media_id, name, mime_type, size_bytes, media_caption, position
      ) VALUES (?, ?, ?, ?, ?, ?, ${append ? '(SELECT COALESCE(MAX(position), -1) + 1 FROM media_resources WHERE project_id = ?)' : '?'})
      ON CONFLICT(project_id, media_id) DO UPDATE SET
        name = excluded.name,
        mime_type = excluded.mime_type,
        size_bytes = excluded.size_bytes,
        media_caption = excluded.media_caption,
        position = ${append ? 'media_resources.position' : 'excluded.position'}
    `, [this.projectId, media.id, media.name, media.mimeType, media.size, nullableTextValue(media.caption), append ? this.projectId : position])
  }

  /** Creates or updates a chapter row, with the evaluation settings of an evaluation chapter. */
  private async upsertChapter(chapter: LearningChapterUnit): Promise<void> {
    const isEvaluation = chapter.type === CHAPTER_TYPE.EVALUATION
    await queryRows(this.database, `
      INSERT INTO chapters (
        project_id, chapter_id, name, chapter_type,
        evaluation_threshold, evaluation_attempt_limit, evaluation_retry_scope
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, chapter_id) DO UPDATE SET
        name = excluded.name,
        chapter_type = excluded.chapter_type,
        evaluation_threshold = excluded.evaluation_threshold,
        evaluation_attempt_limit = excluded.evaluation_attempt_limit,
        evaluation_retry_scope = excluded.evaluation_retry_scope
    `, [
      this.projectId,
      chapter.id,
      nullableSerializedText(chapter.name),
      chapter.type,
      isEvaluation ? chapter.evaluationThreshold ?? DEFAULT_EVALUATION_SETTINGS.threshold : null,
      isEvaluation ? chapter.evaluationAttemptLimit ?? null : null,
      isEvaluation ? chapter.evaluationRetryScope ?? DEFAULT_EVALUATION_SETTINGS.retryScope : null,
    ])
  }

  /** Creates or updates a page row; its scenario place and BDC order are other units' rows. */
  private async upsertPage(page: LearningPage): Promise<void> {
    await queryRows(this.database, `
      INSERT INTO pages (project_id, page_id, name, page_type, appearance_json, allow_early_exit)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, page_id) DO UPDATE SET
        name = excluded.name,
        page_type = excluded.page_type,
        appearance_json = excluded.appearance_json,
        allow_early_exit = excluded.allow_early_exit
    `, [this.projectId, page.id, nullableSerializedText(page.name), page.type, serializeOptionalJson(page.appearance),
      page.allowEarlyExit === undefined ? null : Number(page.allowEarlyExit)])
  }

  /** Writes the detail rows of a BDC and, for a child of a non-Carousel parent, its placement row. */
  private async writeBdcDetails(bdc: LearningBdc): Promise<void> {
    await this.bdcRows.insertDetails(bdc)
    if (bdc.parentBdcId === null) return
    const parents = await queryRows(this.database,
      'SELECT content_block_type FROM content_blocks WHERE project_id = ? AND content_block_id = ?', [this.projectId, bdc.parentBdcId])
    if (parents[0]?.content_block_type === BDC_TYPE.CAROUSEL) return
    await this.insertPlacement(bdc.id, { pageId: null, parentBdcId: bdc.parentBdcId, position: null })
  }

  /** Writes the order rows a unit lists: scenario entries, catalog, page placements, Carousel placements. */
  private async writeOrderRows(key: UnitKey, value: unknown): Promise<void> {
    const { database, projectId } = this
    switch (unitKindOf(key)) {
      case LEARNING_UNIT_KIND.SCENARIO:
        for (const [position, entry] of (value as readonly ScenarioEntry[]).entries()) {
          await queryRows(database, `
            INSERT INTO scenario_entries (project_id, parent_chapter_id, page_id, chapter_id, position)
            VALUES (?, ?, ?, ?, ?)
          `, [projectId, key === ROOT_SCENARIO_KEY ? null : unitIdOf(key),
            entry.kind === SCENARIO_ENTRY_KIND.PAGE ? entry.pageId : null,
            entry.kind === SCENARIO_ENTRY_KIND.CHAPTER ? entry.chapterId : null, position])
        }
        return
      case LEARNING_UNIT_KIND.CATALOG: {
        const catalog = value as LearningCatalogUnit
        for (const [position, pageId] of catalog.pageIds.entries()) {
          await queryRows(database, 'INSERT INTO catalog_pages (project_id, page_id, position) VALUES (?, ?, ?)', [projectId, pageId, position])
        }
        for (const [position, bdcId] of catalog.bdcIds.entries()) await this.insertPlacement(bdcId, { pageId: null, parentBdcId: null, position })
        return
      }
      case LEARNING_UNIT_KIND.PAGE:
        for (const [position, bdcId] of (value as LearningPage).bdcIds.entries()) {
          await this.insertPlacement(bdcId, { pageId: unitIdOf(key) as string, parentBdcId: null, position })
        }
        return
      case LEARNING_UNIT_KIND.BDC: {
        const bdc = value as LearningBdc
        for (const [position, entry] of (bdc.carousel?.cards ?? []).entries()) {
          await this.insertPlacement(entry.bdcId, {
            pageId: null,
            parentBdcId: bdc.id,
            position,
            durationMs: entry.durationMs,
            introTransitionRef: entry.introTransitionRef,
            outroTransitionRef: entry.outroTransitionRef,
          })
          if (entry.cue === undefined) continue
          await queryRows(database,
            'UPDATE content_block_placements SET cue_json = ? WHERE project_id = ? AND content_block_id = ?',
            [JSON.stringify(entry.cue), projectId, entry.bdcId])
        }
        return
      }
    }
  }

  /** Inserts the placement row of one BDC. */
  private async insertPlacement(
    bdcId: string,
    placement: { pageId: string | null; parentBdcId: string | null; position: number | null; durationMs?: number | null; introTransitionRef?: string | null; outroTransitionRef?: string | null },
  ): Promise<void> {
    await executePreparedQuery(this.database, prepareContentBlockPlacementInsert(this.projectId, bdcId, {
      pageId: placement.pageId,
      parentBdcId: placement.parentBdcId,
      position: placement.position,
      durationMs: placement.durationMs ?? null,
      introTransitionRef: placement.introTransitionRef ?? null,
      outroTransitionRef: placement.outroTransitionRef ?? null,
    }))
  }
}

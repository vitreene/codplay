import type { SqliteDatabase } from 'remix/data-table/sqlite'
import type { MediaMetadata } from '../../../../../core/document/content-document-types'
import { CONTENT_BLOCKS_SQLITE_SELECT, CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT } from '../../../../../resources/document/persistence/sqlite/content-block-queries'
import {
  sqliteNumberValue as numberValue,
  sqliteStringValue as stringValue,
} from '../../../../../core/persistence/sqlite/sqlite-query-types'
import { CARD_SQLITE_SELECT } from '../../../../../resources/bdcs/card/persistence/sqlite/card-queries'
import { CAROUSEL_SQLITE_SELECT } from '../../../../../resources/bdcs/carousel/persistence/sqlite/carousel-queries'
import { QUESTION_ANSWERS_SQLITE_SELECT, QUESTION_SQLITE_SELECT } from '../../../../../resources/bdcs/question/persistence/sqlite/question-queries'
import { SECTION_SQLITE_SELECT } from '../../../../../resources/bdcs/section/persistence/sqlite/section-queries'
import { STATISTICAL_GRAPH_SQLITE_SELECT } from '../../../../../resources/bdcs/statistical-graph/persistence/sqlite/statistical-graph-queries'
import { INITIAL_PROJECT_TEST_STATE, type ProjectTestState, type VersionedProjectTestState } from '../../../reading/learning-test-state-types'
import { LearningUnitCodec } from '../../../units/learning-unit-codec'
import { LEARNING_UNIT_KIND } from '../../../units/learning-unit-types'
import { unitKindOf } from '../../../../../core/units/unit-key'
import { LearningUnitRowReader } from './learning-unit-row-reader'
import { LearningUnitRowWriter } from './learning-unit-row-writer'
import { LazyUnitReader } from '../../../../../core/units/lazy-unit-reader'
import { InvalidUnitPatchError, type UnitPatch } from '../../../../../core/units/unit-patch'
import { assertLearningUnit } from '../../../units/learning-unit-definitions'
import { bdcFromRows, chapterFromRow, documentUnitFromRow, mediaFromRow, pageFromRow, parseJsonColumn, scenarioEntryFromRow } from './learning-row-mappers'
import { byPosition, queryRows } from '../../../../../core/persistence/sqlite/sqlite-statements'
import { SqliteProjectCatalog, projectSummaryFromRow } from '../../../../../core/server/projects/sqlite-project-catalog'
import type { ProjectDatabase, SqlRow } from '../../../../../core/persistence/sqlite/sqlite-statements'
import { learningDocumentCommandService } from '../../../commands/learning-command-composition'
import { ELCE_DOCUMENT_VERSION, LearningDocument } from '../../../document/learning-document'
import type { AcquireProjectEditResult, DeleteProjectResult, EditProjectResult, ProjectEditGrant, ProjectPersistence, ProjectSummary, StoredProject } from '../../../../../core/server/projects/project-persistence'
import type {
  CreateProjectResult,
  SaveProjectDocumentResult,
} from '../../../../../core/server/projects/project-persistence'
import type { SaveLearningTestStateResult, LearningTestStatePersistence } from '../learning-test-state-persistence'
import type { MediaPersistence, StoreMediaFileResult, StoredMediaResource } from '../../../../../core/server/media/media-persistence'

/** Persists structured Elcé documents in the relational SQLite schema. */
export class LearningSqliteProjectPersistence implements ProjectPersistence<LearningDocument>, LearningTestStatePersistence, MediaPersistence {
  private readonly database: SqliteDatabase
  /** What every mod's persistence shares: grants, revisions, summaries and media files. */
  private readonly catalog: SqliteProjectCatalog

  /** Creates the repository around an already migrated Remix SQLite database. */
  public constructor(database: SqliteDatabase) {
    this.database = database
    this.catalog = new SqliteProjectCatalog(database, 'learning')
  }

  /** Reserves one project atomically and reuses a live grant for the same page. */
  public acquireEditAccess(projectId: string, pageId: string, force = false): Promise<AcquireProjectEditResult> {
    return this.catalog.acquireEditAccess(projectId, pageId, force)
  }

  /** Reports whether the exact page grant still owns a project. */
  public hasEditAccess(projectId: string, grant: ProjectEditGrant): Promise<boolean> {
    return this.catalog.hasEditAccess(projectId, grant)
  }

  /** Renews the exact current grant, including an expired grant not yet replaced. */
  public renewEditAccess(projectId: string, grant: ProjectEditGrant): Promise<boolean> {
    return this.catalog.renewEditAccess(projectId, grant)
  }

  /** Releases only the exact current grant, preserving a later owner's right. */
  public releaseEditAccess(projectId: string, grant: ProjectEditGrant): Promise<boolean> {
    return this.catalog.releaseEditAccess(projectId, grant)
  }

  /** Lists project summaries without loading their content tables. */
  public listProjects(): Promise<readonly ProjectSummary[]> {
    return this.catalog.listProjects()
  }

  /** Loads and reconstructs one project and its complete document in a read transaction. */
  public async findProject(projectId: string): Promise<StoredProject<LearningDocument> | null> {
    return this.database.transaction(async (transaction) => readStoredProject(transaction, projectId))
  }

  /** Reads the given units of a project from their rows, with its summary. */
  public async readUnits(projectId: string, keys: readonly string[]): Promise<Readonly<{ project: ProjectSummary; units: Readonly<Record<string, unknown>> }> | null> {
    return this.database.transaction(async (transaction) => {
      const [row] = await queryRows(transaction, "SELECT project_id, name, revision FROM projects WHERE project_id = ? AND mod_key = 'learning'", [projectId])
      if (row === undefined) return null
      const units = await new LearningUnitRowReader(transaction, projectId).load(keys)
      return { project: projectSummaryFromRow(row), units: Object.fromEntries(units) }
    })
  }

  /** Loads one media row for its upload or file-read route. */
  public findMediaFile(projectId: string, mediaId: string): Promise<StoredMediaResource | null> {
    return this.catalog.findMediaFile(projectId, mediaId)
  }

  /** Lists media file keys that remain referenced by the relational document. */
  public listMediaStorageKeys(): Promise<readonly string[]> {
    return this.catalog.listMediaStorageKeys()
  }

  /** Stores the file reference only after checking the target row and content identity. */
  public storeMediaFile(
    projectId: string,
    mediaId: string,
    expectedSize: number,
    storageKey: string,
    contentSha256: string,
    grant: ProjectEditGrant,
  ): Promise<StoreMediaFileResult> {
    return this.catalog.storeMediaFile(projectId, mediaId, expectedSize, storageKey, contentSha256, grant)
  }

  /** Creates a project from its browser-owned Learning document unless its id already exists. */
  public async createProject(document: LearningDocument): Promise<CreateProjectResult> {
    return this.database.transaction(async (transaction) => {
      const now = new Date().toISOString()
      const inserted = await queryRows(transaction, `
        INSERT INTO projects (
          project_id, name, format_version, mod_key, revision, created_at, updated_at,
          default_intro_transition_ref, default_outro_transition_ref
        ) VALUES (?, ?, ?, 'learning', 0, ?, ?, ?, ?)
        ON CONFLICT(project_id) DO NOTHING
        RETURNING project_id
      `, [
        document.id,
        document.data.name,
        document.data.version,
        now,
        now,
        document.data.revelationDefaults.intro,
        document.data.revelationDefaults.outro,
      ])

      switch (inserted.length) {
        case 0:
          return { kind: 'already-exists' }
        default:
          await writeDocumentRows(transaction, document)
          return {
            kind: 'created',
            project: { id: document.id, name: document.data.name, revision: 0 },
          }
      }
    })
  }

  /** Renames a document through its existing domain command and increments its revision. */
  public async renameProject(projectId: string, name: string, grant: ProjectEditGrant): Promise<EditProjectResult> {
    const written = await this.catalog.writeWithGrant(projectId, grant, async (transaction) => {
      const stored = await readStoredProject(transaction, projectId)
      if (stored === null) return 'not-found'
      const document = learningDocumentCommandService.applyCommand(stored.document, { type: 'document.rename', name })
      return this.catalog.advanceRevision(transaction, projectId, { name: document.data.name })
    })
    return typeof written === 'string' ? { kind: written as 'not-found' | 'edit-access-lost' } : { kind: 'updated', project: written }
  }

  /** Deletes one project and its relational document rows. */
  public async deleteProject(projectId: string, grant: ProjectEditGrant): Promise<DeleteProjectResult> {
    const written = await this.catalog.writeWithGrant(projectId, grant, async (transaction) => {
      await clearDocumentRows(transaction, projectId)
      await queryRows(transaction, 'DELETE FROM media_resources WHERE project_id = ?', [projectId])
      await this.catalog.deleteProjectRow(transaction, projectId)
      return 'deleted' as const
    })
    return written
  }

  /** Replaces the current relational document only when the expected revision is current. */
  public async saveDocument(
    projectId: string,
    expectedRevision: number,
    document: LearningDocument,
    grant: ProjectEditGrant,
  ): Promise<SaveProjectDocumentResult> {
    const written = await this.catalog.writeWithGrant(projectId, grant, async (transaction) => {
      const advanced = await this.catalog.advanceRevision(
        transaction, projectId, { name: document.data.name, format_version: document.data.version }, expectedRevision,
      )
      if (typeof advanced === 'string') return advanced
      await clearDocumentRows(transaction, projectId)
      await writeDocumentRows(transaction, document)
      return advanced
    })
    return typeof written === 'string' ? { kind: written } : { kind: 'saved', project: written }
  }

  /** Writes the units of a patch when the expected revision is current: validated by their definitions and rules, then written row by row. */
  public async patchDocument(
    projectId: string,
    expectedRevision: number,
    patch: UnitPatch,
    grant: ProjectEditGrant,
  ): Promise<SaveProjectDocumentResult> {
    const written = await this.catalog.writeWithGrant(projectId, grant, async (transaction) => {
      if (await this.catalog.readRevision(transaction, projectId) !== expectedRevision) return 'revision-mismatch' as const
      const source = new LearningUnitRowReader(transaction, projectId)
      const before = await source.load(patch.units.map((unit) => unit.key))
      const batch = {
        changes: patch.units.map((unit) => ({ key: unit.key, before: before.get(unit.key), after: unit.removed === true ? undefined : unit.value })),
      }
      try {
        for (const { key, after } of batch.changes) if (after !== undefined) assertLearningUnit(key, after)
        await new LazyUnitReader(source, batch).run((reader) => learningDocumentCommandService.checkBatch(reader, batch))
      } catch (error) {
        throw new InvalidUnitPatchError(error instanceof Error ? error.message : 'Unité refusée.')
      }
      await new LearningUnitRowWriter(transaction, projectId).write(batch.changes.map((change) => ({ key: change.key, value: change.after })))
      return this.catalog.advanceRevision(transaction, projectId, {})
    })
    return typeof written === 'string' ? { kind: written } : { kind: 'saved', project: written }
  }

  /** Reads the separate author-preview state with its own revision. */
  public async readTestState(projectId: string): Promise<VersionedProjectTestState | null> {
    const projects = await queryRows(this.database, "SELECT project_id FROM projects WHERE project_id = ? AND mod_key = 'learning'", [projectId])
    if (projects.length === 0) return null
    const rows = await queryRows(this.database,
      'SELECT revision, state_json FROM project_test_states WHERE project_id = ?', [projectId])
    const row = rows[0]
    if (row === undefined) return { state: INITIAL_PROJECT_TEST_STATE, revision: 0 }
    return {
      state: parseJsonColumn<ProjectTestState>(row, 'state_json'),
      revision: numberValue(row, 'revision'),
    }
  }

  /** Saves author-preview state with an atomic compare-and-swap revision check. */
  public async saveTestState(
    projectId: string,
    expectedRevision: number,
    state: ProjectTestState,
  ): Promise<SaveLearningTestStateResult> {
    return this.database.transaction(async (transaction) => {
      const projects = await queryRows(transaction, "SELECT project_id FROM projects WHERE project_id = ? AND mod_key = 'learning'", [projectId])
      if (projects.length === 0) return { kind: 'not-found' }
      const rows = await queryRows(transaction,
        'SELECT revision FROM project_test_states WHERE project_id = ?', [projectId])
      const currentRevision = rows[0] === undefined ? 0 : numberValue(rows[0], 'revision')
      if (currentRevision !== expectedRevision) return { kind: 'revision-mismatch' }

      const revision = currentRevision + 1
      const updatedAt = new Date().toISOString()
      if (rows[0] === undefined) {
        await queryRows(transaction, `
          INSERT INTO project_test_states (project_id, revision, state_json, updated_at)
          VALUES (?, ?, ?, ?)
        `, [projectId, revision, JSON.stringify(state), updatedAt])
      } else {
        await queryRows(transaction, `
          UPDATE project_test_states SET revision = ?, state_json = ?, updated_at = ?
          WHERE project_id = ? AND revision = ?
        `, [revision, JSON.stringify(state), updatedAt, projectId, expectedRevision])
      }
      return { kind: 'saved', value: { state, revision } }
    })
  }
}

/** Reconstructs the project summary and the current document from normalized rows. */
async function readStoredProject(database: ProjectDatabase, projectId: string): Promise<StoredProject<LearningDocument> | null> {
  const projectRows = await queryRows(database, `
    SELECT project_id, name, format_version, revision,
           default_intro_transition_ref, default_outro_transition_ref, summary_json, profile_json,
           appearance_json, custom_appearance_colors_json
    FROM projects WHERE project_id = ?
      AND mod_key = 'learning'
  `, [projectId])
  if (projectRows.length === 0) return null

  const projectRow = projectRows[0]!
  const version = numberValue(projectRow, 'format_version')
  if (version < 7 || version > ELCE_DOCUMENT_VERSION) {
    throw new Error(`Version documentaire SQLite non prise en charge : ${String(projectRow.format_version)}`)
  }
  const document = await readDocument(database, projectRow)
  return {
    project: projectSummaryFromRow(projectRow),
    document,
  }
}

/** Reads relational records and assembles the persisted document value. */
async function readDocument(database: ProjectDatabase, projectRow: SqlRow): Promise<LearningDocument> {
  const projectId = stringValue(projectRow, 'project_id')
  const [chapterRows, pageRows, scenarioRows, catalogPageRows, mediaRows, blockRows, placementRows,
    avatarRows, listRows, sectionRows, questionRows, answerRows, resultRows, carouselRows, cardRows,
    statisticalGraphRows] = await Promise.all([
    queryRows(database, 'SELECT * FROM chapters WHERE project_id = ?', [projectId]),
    queryRows(database, 'SELECT * FROM pages WHERE project_id = ?', [projectId]),
    queryRows(database, 'SELECT * FROM scenario_entries WHERE project_id = ?', [projectId]),
    queryRows(database, 'SELECT * FROM catalog_pages WHERE project_id = ? ORDER BY position', [projectId]),
    queryRows(database, 'SELECT * FROM media_resources WHERE project_id = ? ORDER BY position', [projectId]),
    queryRows(database, CONTENT_BLOCKS_SQLITE_SELECT, [projectId]),
    queryRows(database, CONTENT_BLOCK_PLACEMENTS_SQLITE_SELECT, [projectId]),
    queryRows(database, 'SELECT content_block_id, content_json FROM avatars WHERE project_id = ?', [projectId]),
    queryRows(database, 'SELECT content_block_id, content_json FROM list_bdcs WHERE project_id = ?', [projectId]),
    queryRows(database, SECTION_SQLITE_SELECT, [projectId]),
    queryRows(database, QUESTION_SQLITE_SELECT, [projectId]),
    queryRows(database, QUESTION_ANSWERS_SQLITE_SELECT, [projectId]),
    queryRows(database, 'SELECT * FROM evaluation_result_branches WHERE project_id = ?', [projectId]),
    queryRows(database, CAROUSEL_SQLITE_SELECT, [projectId]),
    queryRows(database, CARD_SQLITE_SELECT, [projectId]),
    queryRows(database, STATISTICAL_GRAPH_SQLITE_SELECT, [projectId]),
  ])

  const placementsByBlock = new Map(placementRows.map((row) => [stringValue(row, 'content_block_id'), row]))
  const avatarsByBlock = new Map(avatarRows.map((row) => [stringValue(row, 'content_block_id'), row]))
  const listsByBlock = new Map(listRows.map((row) => [stringValue(row, 'content_block_id'), row]))
  const sectionsByBlock = new Map(sectionRows.map((row) => [stringValue(row, 'content_block_id'), row]))
  const questionsByBlock = new Map(questionRows.map((row) => [stringValue(row, 'content_block_id'), row]))
  const carouselsByBlock = new Map(carouselRows.map((row) => [stringValue(row, 'content_block_id'), row]))
  const cardsByBlock = new Map(cardRows.map((row) => [stringValue(row, 'content_block_id'), row]))
  const statisticalGraphsByBlock = new Map(statisticalGraphRows.map((row) => [stringValue(row, 'content_block_id'), row]))

  const chapters = chapterRows.map((row) => chapterFromRow(row, scenarioRows))
  const pages = pageRows.map((row) => pageFromRow(row, scenarioRows, placementRows))
  const bdcs = blockRows.map((row) => bdcFromRows(
    row,
    placementsByBlock,
    avatarsByBlock,
    listsByBlock,
    sectionsByBlock,
    questionsByBlock,
    answerRows,
    resultRows,
    carouselsByBlock,
    cardsByBlock,
    statisticalGraphsByBlock,
    placementRows,
  ))
  const data = {
    ...documentUnitFromRow(projectRow),
    chapters,
    pages,
    scenarioEntries: scenarioRows
      .filter((row) => row.parent_chapter_id === null)
      .sort(byPosition)
      .map(scenarioEntryFromRow),
    catalogPageIds: catalogPageRows.map((row) => stringValue(row, 'page_id')),
    bdcs,
    catalogBdcIds: placementRows
      .filter((row) => row.page_id === null && row.parent_content_block_id === null)
      .sort(byPosition)
      .map((row) => stringValue(row, 'content_block_id')),
    medias: mediaRows.map(mediaFromRow),
  }

  const document = LearningDocument.fromJSON(data)
  learningDocumentCommandService.assertDocumentInvariants(document)
  return document
}

/** Writes every unit of a document: the full replacement is the write of all its units. */
async function writeDocumentRows(database: ProjectDatabase, document: LearningDocument): Promise<void> {
  const writer = new LearningUnitRowWriter(database, document.id)
  await synchronizeMediaRows(database, writer, document.id, document.medias)
  const units = LearningUnitCodec.createStore(document).units.snapshot()
  await writer.write(units.filter(([key]) => unitKindOf(key) !== LEARNING_UNIT_KIND.MEDIA).map(([key, value]) => ({ key, value })))
}

/** Removes media rows the document no longer has, then writes the others in the document's order, keeping upload-owned keys and hashes. */
async function synchronizeMediaRows(
  database: ProjectDatabase,
  writer: LearningUnitRowWriter,
  projectId: string,
  medias: readonly MediaMetadata[],
): Promise<void> {
  const incomingIds = new Set(medias.map((media) => media.id))
  const existingRows = await queryRows(database, 'SELECT media_id FROM media_resources WHERE project_id = ?', [projectId])
  for (const row of existingRows) {
    const mediaId = stringValue(row, 'media_id')
    if (!incomingIds.has(mediaId)) await queryRows(database, 'DELETE FROM media_resources WHERE project_id = ? AND media_id = ?', [projectId, mediaId])
  }
  await queryRows(database, 'UPDATE media_resources SET position = -position - 1 WHERE project_id = ?', [projectId])
  for (const [position, media] of medias.entries()) await writer.upsertMedia(media, position)
}

/** Removes document rows in foreign-key order while retaining project/media identities. */
async function clearDocumentRows(database: ProjectDatabase, projectId: string): Promise<void> {
  await queryRows(database, 'DELETE FROM content_block_placements WHERE project_id = ?', [projectId])
  await queryRows(database, 'DELETE FROM content_blocks WHERE project_id = ?', [projectId])
  await queryRows(database, 'DELETE FROM scenario_entries WHERE project_id = ?', [projectId])
  await queryRows(database, 'DELETE FROM catalog_pages WHERE project_id = ?', [projectId])
  await queryRows(database, 'DELETE FROM pages WHERE project_id = ?', [projectId])
  await queryRows(database, 'DELETE FROM chapters WHERE project_id = ?', [projectId])
}

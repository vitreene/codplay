import type { SqliteDatabase } from 'remix/data-table/sqlite'
import { PROJECT_EDIT_LEASE_MS } from '../../persistence/project-api/project-api-config'
import { sqliteNumberValue, sqliteStringValue } from '../../persistence/sqlite/sqlite-query-types'
import { queryRows, requireRow, type ProjectDatabase, type SqlRow } from '../../persistence/sqlite/sqlite-statements'
import type { MediaPersistence, StoreMediaFileResult, StoredMediaResource } from '../media/media-persistence'
import { findSqliteMediaFile, listSqliteMediaStorageKeys } from '../media/sqlite-media-queries'
import { publishSqliteMediaFile } from '../media/sqlite-media-publication'
import type { AcquireProjectEditResult, ProjectEditGrant, ProjectModKey, ProjectSummary } from './project-persistence'
import {
  acquireSqliteProjectEditAccess,
  getSqliteProjectEditGrantState,
  hasSqliteProjectEditAccess,
  releaseSqliteProjectEditAccess,
  renewSqliteProjectEditAccess,
} from './sqlite-project-edit-access'

/** Why a write to a project could not start or could not apply. */
export type ProjectWriteRefusal = 'not-found' | 'edit-access-lost' | 'revision-mismatch'

/** Columns of the `projects` table a write may set along with the revision increment. */
export type ProjectColumns = Readonly<Record<string, unknown>>

/**
 * Owns what every mod's SQLite persistence shares: the projects of one mod, their
 * edit grant, their revision and the media files. A mod persistence adds its own
 * document rows on top of it.
 */
export class SqliteProjectCatalog implements MediaPersistence {
  /** The migrated database; the caller owns its lifetime. */
  private readonly database: SqliteDatabase
  /** The mod whose projects this catalog reads and writes. */
  private readonly modKey: ProjectModKey

  /** Builds the catalog of one mod over a migrated database. */
  public constructor(database: SqliteDatabase, modKey: ProjectModKey) {
    this.database = database
    this.modKey = modKey
  }

  /** Runs work in one transaction. */
  public transaction<T>(work: (transaction: ProjectDatabase) => Promise<T>): Promise<T> {
    return this.database.transaction(work)
  }

  /** Reserves one project atomically and reuses a live grant for the same page. */
  public acquireEditAccess(projectId: string, pageId: string, force = false): Promise<AcquireProjectEditResult> {
    return this.database.transaction((transaction) => acquireSqliteProjectEditAccess(transaction, this.modKey, projectId, pageId, force))
  }

  /** Reports whether the exact page grant still owns a project. */
  public hasEditAccess(projectId: string, grant: ProjectEditGrant): Promise<boolean> {
    return this.database.transaction((transaction) => hasSqliteProjectEditAccess(transaction, this.modKey, projectId, grant))
  }

  /** Renews the exact current grant, including an expired grant not yet replaced. */
  public renewEditAccess(projectId: string, grant: ProjectEditGrant): Promise<boolean> {
    return this.database.transaction((transaction) => renewSqliteProjectEditAccess(transaction, this.modKey, projectId, grant))
  }

  /** Releases only the exact current grant, preserving a later owner's right. */
  public releaseEditAccess(projectId: string, grant: ProjectEditGrant): Promise<boolean> {
    return this.database.transaction((transaction) => releaseSqliteProjectEditAccess(transaction, this.modKey, projectId, grant))
  }

  /** Lists the mod's project summaries without loading their content. */
  public async listProjects(): Promise<readonly ProjectSummary[]> {
    const rows = await queryRows(this.database, 'SELECT project_id, name, revision FROM projects WHERE mod_key = ? ORDER BY created_at, project_id', [this.modKey])
    return rows.map(projectSummaryFromRow)
  }

  /** Runs a write in one transaction when the grant holds the project, and reports why it could not otherwise. */
  public async writeWithGrant<T>(
    projectId: string,
    grant: ProjectEditGrant,
    work: (transaction: ProjectDatabase) => Promise<T>,
  ): Promise<T | 'not-found' | 'edit-access-lost'> {
    return this.database.transaction(async (transaction) => {
      const access = await getSqliteProjectEditGrantState(transaction, this.modKey, projectId, grant)
      if (access === 'not-found') return 'not-found'
      if (access === 'lost') return 'edit-access-lost'
      return work(transaction)
    })
  }

  /**
   * Advances the project revision, renews the grant lease and sets the given columns.
   * With an expected revision, a project at another revision is left untouched.
   */
  public async advanceRevision(
    transaction: ProjectDatabase,
    projectId: string,
    set: ProjectColumns,
    expectedRevision?: number,
  ): Promise<ProjectSummary | 'not-found' | 'revision-mismatch'> {
    const now = Date.now()
    const columns = Object.keys(set).map((column) => `${column} = ?, `).join('')
    const guard = expectedRevision === undefined ? '' : ' AND revision = ?'
    const updated = await queryRows(transaction, `
      UPDATE projects
      SET ${columns}revision = revision + 1, updated_at = ?, edit_lease_expires_at = ?
      WHERE project_id = ? AND mod_key = ?${guard}
      RETURNING project_id, name, revision
    `, [...Object.values(set), new Date(now).toISOString(), now + PROJECT_EDIT_LEASE_MS, projectId, this.modKey,
      ...(expectedRevision === undefined ? [] : [expectedRevision])])
    if (updated.length > 0) return projectSummaryFromRow(requireRow(updated[0], 'Project update did not return a row'))
    const exists = await queryRows(transaction, 'SELECT project_id FROM projects WHERE project_id = ? AND mod_key = ?', [projectId, this.modKey])
    return exists.length === 0 ? 'not-found' : 'revision-mismatch'
  }

  /** Reads the current revision of a project, or null when the mod has no such project. */
  public async readRevision(transaction: ProjectDatabase, projectId: string): Promise<number | null> {
    const [row] = await queryRows(transaction, 'SELECT revision FROM projects WHERE project_id = ? AND mod_key = ?', [projectId, this.modKey])
    return row === undefined ? null : sqliteNumberValue(row, 'revision')
  }

  /** Deletes the project row; rows that follow its foreign keys go with it. */
  public async deleteProjectRow(transaction: ProjectDatabase, projectId: string): Promise<void> {
    await queryRows(transaction, 'DELETE FROM projects WHERE project_id = ? AND mod_key = ?', [projectId, this.modKey])
  }

  /** Loads an uploaded media resource only when its project belongs to the mod. */
  public findMediaFile(projectId: string, mediaId: string): Promise<StoredMediaResource | null> {
    return findSqliteMediaFile(this.database, this.modKey, projectId, mediaId)
  }

  /** Lists the media files any mod references, so shared cleanup retains them. */
  public listMediaStorageKeys(): Promise<readonly string[]> {
    return listSqliteMediaStorageKeys(this.database)
  }

  /** Publishes an uploaded file key after validating its project grant and media metadata. */
  public storeMediaFile(
    projectId: string,
    mediaId: string,
    expectedSize: number,
    storageKey: string,
    contentSha256: string,
    grant: ProjectEditGrant,
  ): Promise<StoreMediaFileResult> {
    return this.database.transaction((transaction) => publishSqliteMediaFile(
      transaction, this.modKey, projectId, mediaId, expectedSize, storageKey, contentSha256, grant,
    ))
  }
}

/** Converts one SQLite project row to the public API summary. */
export function projectSummaryFromRow(row: SqlRow): ProjectSummary {
  return {
    id: sqliteStringValue(row, 'project_id'),
    name: sqliteStringValue(row, 'name'),
    revision: sqliteNumberValue(row, 'revision'),
  }
}

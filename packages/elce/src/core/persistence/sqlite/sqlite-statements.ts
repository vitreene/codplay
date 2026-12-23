import { rawSql } from 'remix/data-table'
import type { Database, DataManipulationResult } from 'remix/data-table'
import { sqliteNumberValue } from './sqlite-query-types'
import type { SqliteQuery, SqliteRow } from './sqlite-query-types'

/** The part of a Remix SQLite database the project persistence needs. */
export type ProjectDatabase = Pick<Database<'sqlite'>, 'exec'>
/** One row returned by a statement. */
export type SqlRow = SqliteRow

/** Returns all rows from a parameterized Remix SQL statement. */
export async function queryRows(database: ProjectDatabase, text: string, values: readonly unknown[] = []): Promise<SqlRow[]> {
  const result = await database.exec(rawSql(text, [...values])) as DataManipulationResult
  return result.rows ?? []
}

/** Executes one resource-prepared query within the mod-owned transaction. */
export async function executePreparedQuery(database: ProjectDatabase, query: SqliteQuery): Promise<SqlRow[]> {
  return queryRows(database, query.text, [...query.values])
}

/** Executes resource-prepared detail queries in order within the same transaction. */
export async function executePreparedQueries(database: ProjectDatabase, queries: readonly SqliteQuery[]): Promise<void> {
  for (const query of queries) await executePreparedQuery(database, query)
}

/** Serializes an optional JSON value as SQL NULL when it is absent. */
export function serializeOptionalJson(value: unknown): string | null {
  if (value === undefined) return null
  const serialized = JSON.stringify(value)
  if (serialized === undefined) throw new Error('Valeur JSON non sérialisable.')
  return serialized
}

/** Requires one returned row after a statement promised to match. */
export function requireRow(row: SqlRow | undefined, message: string): SqlRow {
  if (row === undefined) throw new Error(message)
  return row
}

/** Orders rows by their shared relational position column. */
export function byPosition(left: SqlRow, right: SqlRow): number {
  return sqliteNumberValue(left, 'position') - sqliteNumberValue(right, 'position')
}

/** Converts an empty model string to SQL NULL for optional text columns. */
export function nullableTextValue(value: string): string | null {
  return value.length === 0 ? null : value
}

/** Requires a matching BDC detail record during relational writing. */
export function requireValue<Value>(value: Value | null | undefined, message: string): Value {
  if (value === null || value === undefined) throw new Error(message)
  return value
}

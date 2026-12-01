import { rawSql } from 'remix/data-table'
import type { Database, DataManipulationResult } from 'remix/data-table'

/** The part of a Remix SQLite database (or of one of its transactions) that runs statements. */
export type SceneDatabase = Pick<Database<'sqlite'>, 'exec'>
export type SqlRow = Record<string, unknown>

/** Returns rows from one parameterized Remix SQLite statement. */
export async function queryRows(database: SceneDatabase, text: string, values: unknown[] = []): Promise<SqlRow[]> {
  const result = await database.exec(rawSql(text, values)) as DataManipulationResult
  return (result.rows ?? []) as SqlRow[]
}

/** Reads a required string from one SQLite row. */
export function stringValue(row: SqlRow, key: string): string {
  const value = row[key]
  if (typeof value !== 'string') throw new Error(`Valeur texte invalide en base : ${key}`)
  return value
}

/** Reads a nullable string and normalizes SQLite NULL. */
export function nullableText(row: SqlRow, key: string): string | null {
  const value = row[key]
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error(`Valeur texte invalide en base : ${key}`)
  return value
}

/** Reads a SQLite integer or real value as a finite number. */
export function numberValue(row: SqlRow, key: string): number {
  const value = row[key]
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`Valeur numérique invalide en base : ${key}`)
  return value
}

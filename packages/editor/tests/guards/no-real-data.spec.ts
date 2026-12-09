import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const TESTS_DIRECTORY = join(import.meta.dirname, '..')
const THIS_FILE = relative(TESTS_DIRECTORY, import.meta.filename)

/** Every file under `tests/`, as a path relative to it. */
function testFiles(directory = TESTS_DIRECTORY): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? testFiles(path) : [relative(TESTS_DIRECTORY, path)]
  })
}

describe('tests never touch the real Editor data', () => {
  const sources = testFiles()
    .filter((path) => /\.(ts|tsx|mjs)$/.test(path) && path !== THIS_FILE)
    .map((path) => ({ path, text: readFileSync(join(TESTS_DIRECTORY, path), 'utf8') }))

  it('names neither the data directory nor the real database file', () => {
    const offenders = sources
      .filter(({ text }) => /\.editor-data|editor\.sqlite|EDITOR_DATA_DIRECTORY/.test(text))
      .map(({ path }) => path)
    expect(offenders).toEqual([])
  })

  it('opens only in-memory SQLite databases', () => {
    const offenders = sources.flatMap(({ path, text }) => [
      ...[...text.matchAll(/openEditorDatabase\(\s*([^)\s][^)]*)\)/g)].map((match) => ({ path, call: match[0], arg: match[1]!.trim() })),
      ...[...text.matchAll(/createSqliteDatabase\(\s*\{[^}]*filename:\s*([^,}]+)/g)].map((match) => ({ path, call: match[0], arg: match[1]!.trim() })),
    ]).filter(({ arg }) => arg !== "':memory:'")
    expect(offenders).toEqual([])
  })

  it('catches what it forbids', () => {
    expect(/openEditorDatabase\(\s*([^)\s][^)]*)\)/.exec("openEditorDatabase('/data/x.sqlite')")?.[1]).toBe("'/data/x.sqlite'")
  })
})

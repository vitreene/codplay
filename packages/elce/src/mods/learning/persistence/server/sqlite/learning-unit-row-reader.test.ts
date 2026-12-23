import { afterEach, describe, expect, it } from 'vitest'
import type { SqliteDatabase } from 'remix/data-table/sqlite'
import { learningDocumentService } from '../../../document/learning-document-service'
import { LearningUnitCodec } from '../../../units/learning-unit-codec'
import { buildRelationalFixture } from '../../../integration/fixtures/relational-document-fixture'
import { learningDocumentCommandService } from '../../../commands/learning-command-composition'
import { openProjectDatabase } from './project-database'
import { LearningSqliteProjectPersistence } from './learning-sqlite-project-persistence'
import { LearningUnitRowReader } from './learning-unit-row-reader'
import { LearningUnitRowWriter } from './learning-unit-row-writer'
import type { ProjectDatabase } from '../../../../../core/persistence/sqlite/sqlite-statements'

/** Builds the fixture document through real commands, on a store. */
function buildFixtureDocument() {
  const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
  buildRelationalFixture((_document, command) => {
    learningDocumentCommandService.applyToStore(store, command)
    return store.view()
  })
  return store.view()
}

describe('LearningUnitRowReader', () => {
  let database: SqliteDatabase | undefined

  afterEach(async () => {
    await database?.close()
    database = undefined
  })

  it('reads from the rows the value each unit of the stored document has', async () => {
    const document = buildFixtureDocument()
    database = await openProjectDatabase(':memory:')
    await new LearningSqliteProjectPersistence(database).createProject(document)
    const units = LearningUnitCodec.createStore(document).units.snapshot()
    await database.transaction(async (transaction) => {
      await new LearningUnitRowWriter(transaction, document.id).write(units.map(([key, value]) => ({ key, value })))
    })
    const reader = new LearningUnitRowReader(database, document.id)

    const read = await reader.load(units.map(([key]) => key))

    expect([...read.keys()]).toEqual(units.map(([key]) => key))
    for (const [key, value] of units) expect(read.get(key), key).toEqual(value)
  })

  it('lists the keys of each kind as the units were created', async () => {
    const document = buildFixtureDocument()
    database = await openProjectDatabase(':memory:')
    await new LearningSqliteProjectPersistence(database).createProject(document)
    await database.transaction(async (transaction) => {
      await new LearningUnitRowWriter(transaction, document.id).write(LearningUnitCodec.createStore(document).units.snapshot().map(([key, value]) => ({ key, value })))
    })
    const units = LearningUnitCodec.createStore(document).units
    const reader = new LearningUnitRowReader(database, document.id)

    for (const kind of ['document', 'catalog', 'scenario', 'chapter', 'page', 'bdc', 'media']) {
      expect(new Set(await reader.keysOfKind(kind)), kind).toEqual(new Set(units.keysOfKind(kind)))
    }
  })

  it('leaves a unit that does not exist out of the result', async () => {
    const document = buildFixtureDocument()
    database = await openProjectDatabase(':memory:')
    await new LearningSqliteProjectPersistence(database).createProject(document)
    const reader = new LearningUnitRowReader(database, document.id)

    const read = await reader.load(['page:absent', 'bdc:absent', 'media:absent', 'chapter:absent', 'scenario:absent'])

    expect(read.size).toBe(0)
  })

  it('queries only the rows of the BDC it reads', async () => {
    const document = buildFixtureDocument()
    database = await openProjectDatabase(':memory:')
    await new LearningSqliteProjectPersistence(database).createProject(document)
    await database.transaction(async (transaction) => {
      await new LearningUnitRowWriter(transaction, document.id).write(LearningUnitCodec.createStore(document).units.snapshot().map(([key, value]) => ({ key, value })))
    })
    const statements: { text: string; values: readonly unknown[] }[] = []
    const watched = {
      exec: (statement: { text: string; values: readonly unknown[] }) => {
        statements.push({ text: statement.text, values: statement.values })
        return database!.exec(statement as never)
      },
    } as unknown as ProjectDatabase

    await new LearningUnitRowReader(watched, document.id).load(['bdc:bdc-card-message'])

    expect(statements.length).toBeGreaterThan(0)
    expect(statements.every((statement) => statement.values.length === 2 && statement.values[1] === 'bdc-card-message')).toBe(true)
  })
})

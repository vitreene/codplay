import { afterEach, describe, expect, it } from 'vitest'
import { rawSql } from 'remix/data-table'
import type { DataManipulationResult } from 'remix/data-table'
import type { SqliteDatabase } from 'remix/data-table/sqlite'
import type { ChangeBatch } from '../../../../../core/units/unit-types'
import { learningDocumentService } from '../../../document/learning-document-service'
import type { LearningDocument } from '../../../document/learning-document'
import { learningDocumentCommandService } from '../../../commands/learning-command-composition'
import type { LearningDocumentCommand } from '../../../commands/learning-document-command-types'
import { LearningUnitCodec } from '../../../units/learning-unit-codec'
import { PAGE_LOCATION } from '../../../organization/learning-page-placement'
import { BDC_LOCATION } from '../../../../../core/document/content-location'
import { buildRelationalFixture } from '../../../integration/fixtures/relational-document-fixture'
import { openProjectDatabase } from './project-database'
import { LearningSqliteProjectPersistence } from './learning-sqlite-project-persistence'
import { LearningUnitRowWriter } from './learning-unit-row-writer'

/**
 * The tables a document owns, with the order its rows are compared in. Rows of
 * `pages`, `chapters` and `content_blocks` come in the order of the document's
 * collections, which is the order they were written; every other table carries
 * its own order in a column.
 */
const DOCUMENT_TABLES: Readonly<Record<string, string>> = {
  chapters: 'rowid',
  pages: 'rowid',
  content_blocks: 'rowid',
  media_resources: 'position',
  scenario_entries: 'parent_chapter_id, position',
  catalog_pages: 'position',
  content_block_placements: 'content_block_id',
  sections: 'content_block_id',
  questions: 'content_block_id',
  question_answers: 'question_content_block_id, position',
  evaluation_result_branches: 'result_content_block_id, branch',
  carousels: 'content_block_id',
  cards: 'content_block_id',
  avatars: 'content_block_id',
  list_bdcs: 'content_block_id',
  statistical_graphs: 'content_block_id',
}
const VOLATILE_COLUMNS = new Set(['entry_row_id', 'created_at', 'updated_at', 'edit_lease_expires_at', 'revision'])

/** Reads every row a project owns, in the order the rows were written. */
async function dumpProject(database: SqliteDatabase, projectId: string): Promise<Record<string, unknown[]>> {
  const dump: Record<string, unknown[]> = {}
  for (const [table, order] of Object.entries(DOCUMENT_TABLES)) {
    const result = await database.exec(rawSql(`SELECT * FROM ${table} WHERE project_id = ? ORDER BY ${order}`, [projectId])) as DataManipulationResult
    dump[table] = (result.rows ?? []).map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => !VOLATILE_COLUMNS.has(column))))
  }
  const project = await database.exec(rawSql('SELECT name, format_version, default_intro_transition_ref, default_outro_transition_ref, summary_json, profile_json, appearance_json, custom_appearance_colors_json FROM projects WHERE project_id = ?', [projectId])) as DataManipulationResult
  dump.projects = project.rows ?? []
  return dump
}

/** Runs the gestures on a unit store and keeps the batch each one committed. */
function recordGestures(buildFinal: (apply: (document: LearningDocument, command: LearningDocumentCommand) => LearningDocument) => LearningDocument) {
  const initial = learningDocumentService.createInitialDocument()
  const store = LearningUnitCodec.createStore(initial)
  const batches: ChangeBatch[] = []
  const apply = (_document: LearningDocument, command: LearningDocumentCommand): LearningDocument => {
    batches.push(learningDocumentCommandService.applyToStore(store, command))
    return store.view()
  }
  buildFinal(apply)
  return { initial, final: store.view(), batches }
}

/** The gestures that move, rename and remove what the fixture built. */
const EDITS: readonly LearningDocumentCommand[] = [
  { type: 'page.rename', pageId: 'page-quiz', name: 'Quiz renommé' },
  { type: 'chapter.rename', chapterId: 'chapter-evaluation', name: 'Évaluation 2' },
  { type: 'bdc.move', bdcId: 'bdc-catalog-section', placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-quiz' } },
  { type: 'page.move', pageId: 'page-diapo', placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-evaluation', index: 0 } },
  { type: 'bdc.move', bdcId: 'bdc-catalog-section', placement: { kind: BDC_LOCATION.CATALOG } },
  { type: 'media.add', media: { id: 'media-copy', name: 'copie.webp', mimeType: 'image/webp', size: 123, caption: '' } },
  { type: 'bdc.card.media.set', bdcId: 'bdc-card-message', mediaId: 'media-copy' },
  { type: 'media.merge', canonicalMediaId: 'media-image', duplicateMediaIds: ['media-copy'] },
  { type: 'bdc.carousel.delete', bdcId: 'bdc-carousel' },
  { type: 'page.delete', pageId: 'page-diapo' },
  { type: 'chapter.create', chapterId: 'chapter-extra', name: 'Extra' },
  { type: 'chapter.delete', chapterId: 'chapter-extra' },
]

describe('LearningUnitRowWriter', () => {
  let patched: SqliteDatabase | undefined
  let replaced: SqliteDatabase | undefined

  afterEach(async () => {
    await patched?.close()
    await replaced?.close()
    patched = undefined
    replaced = undefined
  })

  it('writes the same rows by patches, gesture after gesture, as one replacement of the final document', async () => {
    const { initial, final, batches } = recordGestures((apply) => {
      const document = buildRelationalFixture(apply)
      return EDITS.reduce(apply, document)
    })
    patched = await openProjectDatabase(':memory:')
    replaced = await openProjectDatabase(':memory:')
    await new LearningSqliteProjectPersistence(patched).createProject(initial)
    await new LearningSqliteProjectPersistence(replaced).createProject(final)

    for (const batch of batches) {
      await patched.transaction(async (transaction) => {
        await new LearningUnitRowWriter(transaction, initial.id).write(batch.changes.map((change) => ({ key: change.key, value: change.after })))
      })
    }

    expect(await dumpProject(patched, initial.id)).toEqual(await dumpProject(replaced, initial.id))
  })

  it('writes only the rows of the unit a gesture changed', async () => {
    const { initial, batches } = recordGestures((apply) => buildRelationalFixture(apply))
    patched = await openProjectDatabase(':memory:')
    await new LearningSqliteProjectPersistence(patched).createProject(initial)
    for (const batch of batches) {
      await patched.transaction(async (transaction) => {
        await new LearningUnitRowWriter(transaction, initial.id).write(batch.changes.map((change) => ({ key: change.key, value: change.after })))
      })
    }
    const before = await dumpProject(patched, initial.id)
    await patched.transaction(async (transaction) => {
      await new LearningUnitRowWriter(transaction, initial.id).write([{ key: 'page:page-quiz', value: { ...final(batches, 'page:page-quiz'), name: 'Seule la page' } }])
    })
    const after = await dumpProject(patched, initial.id)
    const changedTables = Object.keys(DOCUMENT_TABLES).filter((table) => JSON.stringify(before[table]) !== JSON.stringify(after[table]))
    expect(changedTables).toEqual(['pages'])
  })
})

/** The last value a batch sequence gave to a unit. */
function final(batches: readonly ChangeBatch[], key: string): Record<string, unknown> {
  const changes = batches.flatMap((batch) => batch.changes).filter((change) => change.key === key)
  return changes[changes.length - 1]!.after as Record<string, unknown>
}

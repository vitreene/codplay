import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rawSql } from 'remix/data-table'
import { loadMigrations } from 'remix/data-table/migrations/node'
import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../../../learning-definition'
import { CAROUSEL_TRANSITION } from '../../../../../resources/revelation/revelation-config'
import { CHAPTER_TYPE } from '../../../organization/learning-organization-config'
import {
  EVALUATION_RESULT_ACTION,
  EVALUATION_RETRY_SCOPE,
} from '../../../evaluation/learning-evaluation-config'
import { PAGE_LOCATION } from '../../../organization/learning-page-placement'
import { STATISTICAL_GRAPH_RENDERING } from '../../../../../resources/bdcs/statistical-graph/statistical-graph-config'
import {
  BDC_LOCATION,
} from '../../../../../core/document/content-location'
import { applyDocumentCommand, assertDocumentInvariants, createStatisticalGraphCarouselBdcCommand, createSummaryBdcCommand } from '../../../../../domain/commands/document-commands'
import { learningDocumentService } from '../../../document/learning-document-service'
import { ELCE_DOCUMENT_VERSION, LearningDocument } from '../../../document/learning-document'
import { learningControllerMachine } from '../../../authoring/learning-controller-machine'
import { LearningEditorFacade } from '../../../authoring/learning-editor-facade'
import { INITIAL_PROJECT_TEST_STATE, type ProjectTestState } from '../../../reading/learning-test-state-types'
import { LearningProjectApiClient } from '../../../persistence/learning-project-api-client'
import { ProjectHttpTransport } from '../../../../../core/persistence/project-api/project-http-transport'
import { createLearningApiRouter } from '../../../composition/server/learning-api-router'
import { createElceHttpServer } from '../../../../../server/elce-http-server'
import { MediaApiController } from '../../../../../core/server/media/media-api-controller'
import { createMediaFileStorage } from '../../../../../core/server/media/media-file-storage'
import { openProjectDatabase } from './project-database'
import { LearningSqliteProjectPersistence } from './learning-sqlite-project-persistence'
import { createSqliteDatabase } from 'remix/data-table/sqlite'
import type { SqliteDatabase } from 'remix/data-table/sqlite'
import type { RichTextDocument } from '../../../../../resources/document/rich-text-types'
import { createAvatarDocumentFixture } from '../../../integration/fixtures/avatar-document-fixture'
import { createStandaloneCardBdcCommand } from '../../../../../resources/bdcs/card/authoring/card-command-factory'
import { CARD_PRESET_ID } from '../../../../../resources/bdcs/card/card-config'
import { ListService } from '../../../../../resources/list/domain/list-service'
import { QuizHuntDocumentService } from '../../../../quiz-hunt/document/quiz-hunt-document-service'
import { writeQuizHuntDocument } from '../../../../quiz-hunt/persistence/quiz-hunt-document-codec'

const LEGACY_MIGRATIONS_DIRECTORY = fileURLToPath(new URL('../../../../../server/sqlite/migrations/legacy-learning/', import.meta.url))

describe('SQLite project persistence through the Remix API', () => {
  let database: SqliteDatabase | undefined
  let temporaryDirectory: string | undefined

  afterEach(async () => {
    await database?.close()
    database = undefined
    if (temporaryDirectory !== undefined) await rm(temporaryDirectory, { recursive: true, force: true })
    temporaryDirectory = undefined
  })

  it('persists the sibling Avatar, word associations, durations and audio through the existing API', async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'elce-avatar-persistence-'))
    const databaseFile = join(temporaryDirectory, 'project.sqlite')
    database = await openProjectDatabase(databaseFile)
    const persistence = new LearningSqliteProjectPersistence(database)
    const router = createLearningApiRouter(persistence, new MediaApiController(
      persistence, createMediaFileStorage(join(temporaryDirectory, 'files')), join(temporaryDirectory, 'incoming'),
    ))
    const source = createAvatarDocumentFixture()
    expect((await router.fetch(jsonRequest('POST', '/api/projects', source.toJSON()))).status).toBe(201)
    const headers = await reserve(router, source.id)
    const bytes = Uint8Array.from({ length: 44 }, (_, index) => index)
    const mediaUrl = `http://elce.test/api/projects/${source.id}/media/voice-test`
    expect((await router.fetch(new Request(mediaUrl, { method: 'PUT', headers, body: bytes }))).status).toBe(201)
    const audio = await router.fetch(new Request(mediaUrl))
    expect(audio.status).toBe(200)
    expect(audio.headers.get('Content-Type')).toContain('audio/wav')
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(bytes)
    const range = await router.fetch(new Request(mediaUrl, { headers: { Range: 'bytes=8-15' } }))
    expect(range.status).toBe(206)
    expect(new Uint8Array(await range.arrayBuffer())).toEqual(bytes.slice(8, 16))

    await database.close()
    database = await openProjectDatabase(databaseFile)
    const reopened = new LearningSqliteProjectPersistence(database)
    const restored = (await reopened.findProject(source.id))!.document
    expect(restored.bdcs.find((bdc) => bdc.id === 'avatar-test')?.avatar).toEqual(source.bdcs.find((bdc) => bdc.id === 'avatar-test')?.avatar)
    expect(restored.bdcs.find((bdc) => bdc.id === 'carousel-test')?.carousel?.cards).toEqual(source.bdcs.find((bdc) => bdc.id === 'carousel-test')?.carousel?.cards)
    expect(restored.data.version).toBe(ELCE_DOCUMENT_VERSION)
    expect((await reopened.findMediaFile(source.id, 'voice-test'))?.storageKey).toBeTruthy()
  })

  it('migrates a fresh database and round-trips the current scenario and BDC relations', async () => {
    database = await openProjectDatabase(':memory:')
    const persistence = new LearningSqliteProjectPersistence(database)
    const router = createLearningApiRouter(persistence)
    const document = applyDocumentCommand(
      createRelationalFixture(),
      createSummaryBdcCommand('bdc-summary', 'page-a', 1),
    )

    const created = await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    expect(created.status).toBe(201)
    expect(created.headers.get('ETag')).toBe('"0"')

    const opened = await router.fetch(new Request(`http://elce.test/api/projects/${document.id}`))
    expect(opened.status).toBe(200)
    const body = await opened.json() as { document: ReturnType<LearningDocument['toJSON']> }
    const restored = LearningDocument.fromJSON(body.document)

    expect(restored.data.scenarioEntries).toEqual(document.data.scenarioEntries)
    expect(restored.chapters.toSorted(compareById)).toEqual(document.chapters.toSorted(compareById))
    expect(restored.pages.toSorted(compareById)).toEqual(document.pages.toSorted(compareById))
    expect(restored.catalogPageIds).toEqual(document.catalogPageIds)
    expect(restored.data.catalogBdcIds).toEqual(document.data.catalogBdcIds)
    expect(restored.medias).toEqual(document.medias)
    expect(restored.bdcs.toSorted(compareById)).toEqual(document.bdcs.toSorted(compareById))
    expect(restored.bdcs.find((bdc) => bdc.id === 'bdc-summary')).toMatchObject({
      type: BDC_TYPE.SUMMARY,
      presetId: DEFAULT_PRESET_ID.SUMMARY,
      pageId: 'page-a',
      section: null,
      question: null,
      card: null,
    })
    expect(restored.data.revelationDefaults).toEqual(document.data.revelationDefaults)
    expect(restored.data.summary).toEqual(document.data.summary)
    expect(restored.data.profile).toEqual(document.data.profile)
    assertDocumentInvariants(restored)
  })

  it('persists repeated BDC additions through the facade, XState, page selection, and SQLite', async () => {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const actor = createActor(learningControllerMachine, { input: {} })
    actor.start()
    actor.send({ type: 'editor.access.activate' })
    const actions = new LearningEditorFacade(actor)
    const initialDocument = actor.getSnapshot().context.document
    const pageId = initialDocument.pages[0]!.id
    const created = await router.fetch(jsonRequest('POST', '/api/projects', initialDocument.toJSON()))
    expect(created.status).toBe(201)
    const editAccessResponse = await router.fetch(jsonRequest(
      'POST', `/api/projects/${initialDocument.id}/edit-access`, { pageId },
    ))
    const { grantId } = await editAccessResponse.json() as { grantId: string }
    const editGrant = { 'X-Elce-Page-Id': pageId, 'X-Elce-Edit-Grant': grantId }
    let revision = 0

    /** Persists the actor's current document, advances the revision, and reloads it from SQLite. */
    const saveAndReload = async (): Promise<LearningDocument> => {
      const document = actor.getSnapshot().context.document
      const response = await router.fetch(jsonRequest(
        'PUT', `/api/projects/${document.id}/document`, document.toJSON(), {
          'If-Match': `"${revision}"`,
          ...editGrant,
        },
      ))
      expect(response.status).toBe(200)
      revision += 1
      expect(response.headers.get('ETag')).toBe(`"${revision}"`)
      const reopened = await router.fetch(new Request(`http://elce.test/api/projects/${document.id}`))
      expect(reopened.status).toBe(200)
      const body = await reopened.json() as { document: unknown }
      return LearningDocument.fromJSON(body.document)
    }

    actions.createStandaloneCard(pageId)
    const firstCardId = actor.getSnapshot().context.document.pages.find((page) => page.id === pageId)?.bdcIds.at(-1)
    if (firstCardId === undefined) throw new Error('The first facade-created Card was not placed on its page.')
    const firstSaved = await saveAndReload()
    expect(firstSaved.pages.find((page) => page.id === pageId)?.bdcIds).toContain(firstCardId)

    actions.createPage({ kind: PAGE_LOCATION.SCENARIO })
    const otherPageId = actor.getSnapshot().context.selection.selectedPageId
    expect(otherPageId).not.toBe(pageId)
    actions.selectPage(pageId)
    expect(actor.getSnapshot().context.document.bdcs.find((bdc) => bdc.id === firstCardId)?.pageId).toBe(pageId)
    await saveAndReload()

    actions.createStandaloneCard(pageId)
    const currentPageIds = actor.getSnapshot().context.document.pages.find((page) => page.id === pageId)?.bdcIds ?? []
    const secondCardId = currentPageIds.at(-1)
    if (secondCardId === undefined || secondCardId === firstCardId) {
      throw new Error('The second facade-created Card was not placed after the first one.')
    }
    const secondSaved = await saveAndReload()
    expect(secondSaved.data.version).toBe(ELCE_DOCUMENT_VERSION)
    expect(secondSaved.pages.find((page) => page.id === pageId)?.bdcIds).toContain(firstCardId)
    expect(secondSaved.pages.find((page) => page.id === pageId)?.bdcIds).toContain(secondCardId)
    actor.stop()
  })

  it('saves and reloads rich Card labels with page and local date labels', async () => {
    database = await openProjectDatabase(':memory:')
    const persistence = new LearningSqliteProjectPersistence(database)
    const router = createLearningApiRouter(persistence)
    const source = createRelationalFixture()
    const richMessage: RichTextDocument = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Voir ' },
          {
            type: 'pageLinkLabel',
            attrs: { pageId: 'page-quiz', label: 'la question', fallbackLabel: 'Page quiz', presentation: 'button' },
          },
          { type: 'text', text: ' le ' },
          { type: 'localDateLabel', attrs: { kind: 'today', offsetDays: 0 } },
        ],
      }],
    }
    const document = new LearningDocument({
      ...source.toJSON(),
      id: 'project-rich-text-roundtrip',
      bdcs: source.bdcs.map((bdc) => bdc.id !== 'bdc-card-photo' || bdc.card == null
        ? bdc
        : { ...bdc, card: { ...bdc.card, message: richMessage } }),
    })
    assertDocumentInvariants(document)

    const created = await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    expect(created.status).toBe(201)
    const legacyAnswerLabel: RichTextDocument = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Réponse conservée' }] }],
    }
    const firstAnswerId = document.bdcs.find((bdc) => bdc.id === 'bdc-question')?.question?.answers[0]?.id
    if (firstAnswerId === undefined) throw new Error('The persistence fixture has no Question answer.')
    await database.exec(rawSql(
      'UPDATE question_answers SET label = ? WHERE project_id = ? AND question_content_block_id = ? AND answer_id = ?',
      [`__elce-rich-text-v1__:${JSON.stringify(legacyAnswerLabel)}`, document.id, 'bdc-question', firstAnswerId],
    ))
    const opened = await router.fetch(new Request(`http://elce.test/api/projects/${document.id}`))
    expect(opened.status).toBe(200)
    const body = await opened.json() as { document: ReturnType<LearningDocument['toJSON']> }
    const restored = LearningDocument.fromJSON(body.document)

    expect(restored.data.version).toBe(ELCE_DOCUMENT_VERSION)
    expect(restored.bdcs.find((bdc) => bdc.id === 'bdc-card-photo')?.card?.message).toEqual(richMessage)
    expect(restored.bdcs.find((bdc) => bdc.id === 'bdc-question')?.question?.answers[0]?.label).toBe('Réponse conservée')
  })

  it('migrates existing v8 projects and preserves automatic page settings as unset', async () => {
    database = createSqliteDatabase({ filename: ':memory:', foreignKeys: true })
    const migrations = await loadMigrations(LEGACY_MIGRATIONS_DIRECTORY)
    await database.migrate(migrations, { to: '20261025120000_rebuild_appearance_class_system' })
    const initial = learningDocumentService.createInitialDocument()
    await database.exec(rawSql(`
      INSERT INTO projects (
        project_id, name, format_version, revision, created_at, updated_at,
        default_intro_transition_ref, default_outro_transition_ref, summary_json, profile_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      'project-v8-page-setting', 'Ancien projet', 8, 0, '2026-10-31', '2026-10-31',
      'fade', 'fade', JSON.stringify(initial.data.summary), JSON.stringify(initial.data.profile),
    ]))
    await database.exec(rawSql(
      'INSERT INTO pages (project_id, page_id, name, page_type, appearance_json) VALUES (?, ?, ?, ?, ?)',
      ['project-v8-page-setting', 'page-old', 'Page', 'flux', null],
    ))

    await database.migrate(migrations)

    const migrated = await database.exec(rawSql(
      'SELECT format_version FROM projects WHERE project_id = ?', ['project-v8-page-setting'],
    ))
    const page = await database.exec(rawSql(
      'SELECT allow_early_exit FROM pages WHERE project_id = ?', ['project-v8-page-setting'],
    ))
    expect(migrated.rows?.[0]?.format_version).toBe(ELCE_DOCUMENT_VERSION)
    expect(page.rows?.[0]?.allow_early_exit).toBeNull()
  })

  it('adds the default page continuation mode without overwriting an existing choice', async () => {
    database = createSqliteDatabase({ filename: ':memory:', foreignKeys: true })
    const migrations = await loadMigrations(LEGACY_MIGRATIONS_DIRECTORY)
    await database.migrate(migrations, { to: '20261014100000_add_summary_profile_test_state' })

    await database.exec(rawSql(
      `INSERT INTO projects (
        project_id, name, format_version, revision, created_at, updated_at,
        default_intro_transition_ref, default_outro_transition_ref
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['project-summary-default', 'Sommaire par défaut', 5, 0, '2026-10-15', '2026-10-15', 'fade', 'fade'],
    ))
    await database.exec(rawSql(
      `INSERT INTO projects (
        project_id, name, format_version, revision, created_at, updated_at,
        default_intro_transition_ref, default_outro_transition_ref, summary_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['project-summary-free', 'Sommaire libre', 5, 0, '2026-10-15', '2026-10-15', 'fade', 'fade',
        JSON.stringify({ title: 'Libre', pageContinuationMode: 'free' })],
    ))

    await database.migrate(migrations)

    const rows = await database.exec(rawSql(
      'SELECT project_id, summary_json FROM projects ORDER BY project_id',
    ))
    const summaries = new Map(rows.rows?.map((row) => [
      String(row.project_id), JSON.parse(String(row.summary_json)) as Record<string, unknown>,
    ]))
    expect(summaries.get('project-summary-default')).toMatchObject({ pageContinuationMode: 'endpage' })
    expect(summaries.get('project-summary-free')).toMatchObject({ title: 'Libre', pageContinuationMode: 'free' })
  })

  it('persists test state separately and rejects a stale state revision', async () => {
    database = await openProjectDatabase(':memory:')
    const persistence = new LearningSqliteProjectPersistence(database)
    const document = createDocumentWithId('project-preview-state')
    await persistence.createProject(document)

    expect(await persistence.readTestState(document.id)).toEqual({ state: INITIAL_PROJECT_TEST_STATE, revision: 0 })
    const state: ProjectTestState = { ...INITIAL_PROJECT_TEST_STATE, profileValues: { name: 'Ada' } }
    expect(await persistence.saveTestState(document.id, 0, state)).toEqual({
      kind: 'saved', value: { state, revision: 1 },
    })
    expect(await persistence.saveTestState(document.id, 0, INITIAL_PROJECT_TEST_STATE)).toEqual({ kind: 'revision-mismatch' })
    expect(await persistence.findProject(document.id)).toMatchObject({ project: { revision: 0 } })
    expect(await persistence.readTestState(document.id)).toEqual({ state, revision: 1 })
  })

  it('migrates relational Graph rows to JSON and back without changing Question/Réponses', async () => {
    database = createSqliteDatabase({ filename: ':memory:', foreignKeys: true })
    const migrations = await loadMigrations(LEGACY_MIGRATIONS_DIRECTORY)
    await database.migrate(migrations, { to: '20261013110000_add-statistical-graph-transposition' })
    const projectId = 'project-graph-json-migration'
    await database.exec(rawSql(
      `INSERT INTO projects (
        project_id, name, format_version, revision, created_at, updated_at,
        default_intro_transition_ref, default_outro_transition_ref
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, 'Migration Graphe', 5, 0, '2026-10-14', '2026-10-14', 'fade', 'fade'],
    ))
    await database.exec(rawSql(
      `INSERT INTO content_blocks (project_id, content_block_id, content_block_type, preset_id)
       VALUES (?, ?, ?, ?), (?, ?, ?, ?)`,
      [projectId, 'bdc-graph', BDC_TYPE.STATISTICAL_GRAPH, DEFAULT_PRESET_ID.STATISTICAL_GRAPH_ABOVE_TEXT,
        projectId, 'bdc-question', BDC_TYPE.QUESTION, DEFAULT_PRESET_ID.QUESTION],
    ))
    await database.exec(rawSql(
      `INSERT INTO statistical_graphs (
        project_id, content_block_id, rendering, overline, title,
        category_axis_label, series_axis_label, editorial_text, pie_series_id, pie_category_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [projectId, 'bdc-graph', STATISTICAL_GRAPH_RENDERING.PIE, '2026', 'Population',
        'Région', 'Habitants', 'Source locale', 'series-1', null],
    ))
    await database.exec(rawSql(
      `INSERT INTO graph_categories (project_id, graph_content_block_id, category_id, position, label)
       VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
      [projectId, 'bdc-graph', 'category-1', 0, 'Nord',
        projectId, 'bdc-graph', 'category-2', 1, 'Sud'],
    ))
    await database.exec(rawSql(
      `INSERT INTO graph_series (project_id, graph_content_block_id, series_id, position, label)
       VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
      [projectId, 'bdc-graph', 'series-1', 0, 'Population',
        projectId, 'bdc-graph', 'series-2', 1, 'Surface'],
    ))
    await database.exec(rawSql(
      `INSERT INTO graph_values (project_id, graph_content_block_id, category_id, series_id, value)
       VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
      [projectId, 'bdc-graph', 'category-1', 'series-1', 1250.5,
        projectId, 'bdc-graph', 'category-2', 'series-2', 0],
    ))
    await database.exec(rawSql(
      `INSERT INTO questions (project_id, content_block_id, media_id, question_type, title, prompt)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [projectId, 'bdc-question', null, 'multiple-choice', 'Question', 'Choisir une réponse'],
    ))
    await database.exec(rawSql(
      `INSERT INTO question_answers (
        project_id, question_content_block_id, answer_id, position, label, is_correct
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [projectId, 'bdc-question', 'answer-1', 0, 'Réponse', 1],
    ))
    const questionRowsBefore = await database.exec(rawSql(
      'SELECT * FROM questions WHERE project_id = ?', [projectId],
    ))
    const answerRowsBefore = await database.exec(rawSql(
      'SELECT * FROM question_answers WHERE project_id = ?', [projectId],
    ))
    await database.migrate(migrations)

    const graphRows = await database.exec(rawSql(
      'SELECT content_json FROM statistical_graphs WHERE project_id = ? AND content_block_id = ?',
      [projectId, 'bdc-graph'],
    ))
    const graphJson = graphRows.rows?.[0]?.content_json
    expect(typeof graphJson).toBe('string')
    expect(JSON.parse(String(graphJson))).toEqual({
      rendering: STATISTICAL_GRAPH_RENDERING.PIE,
      transposeEnabled: true,
      columnLabelsEnabled: true,
      rowLabelsEnabled: true,
      overline: '2026',
      title: 'Population',
      categoryAxisLabel: 'Région',
      seriesAxisLabel: 'Habitants',
      editorialText: 'Source locale',
      pieSeriesId: 'series-1',
      pieCategoryId: 'category-1',
      categories: [
        { id: 'category-1', label: 'Nord' },
        { id: 'category-2', label: 'Sud' },
      ],
      series: [
        { id: 'series-1', label: 'Population' },
        { id: 'series-2', label: 'Surface' },
      ],
      values: [
        { categoryId: 'category-1', seriesId: 'series-1', value: 1250.5 },
        { categoryId: 'category-2', seriesId: 'series-2', value: 0 },
      ],
    })

    const detailTables = await database.exec(rawSql(
      `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name IN ('graph_categories', 'graph_series', 'graph_values') ORDER BY name`,
    ))
    expect(detailTables.rows).toEqual([])

    expect((await database.exec(rawSql('SELECT * FROM questions WHERE project_id = ?', [projectId]))).rows)
      .toEqual(questionRowsBefore.rows)
    expect((await database.exec(rawSql('SELECT * FROM question_answers WHERE project_id = ?', [projectId]))).rows)
      .toEqual(answerRowsBefore.rows)

    await database.migrate(migrations, { direction: 'down', to: '20261013110000_add-statistical-graph-transposition' })
    const relationalValues = await database.exec(rawSql(
      'SELECT category_id, series_id, value FROM graph_values WHERE project_id = ? ORDER BY category_id',
      [projectId],
    ))
    expect(relationalValues.rows).toEqual([
      { category_id: 'category-1', series_id: 'series-1', value: 1250.5 },
      { category_id: 'category-2', series_id: 'series-2', value: 0 },
    ])
  })

  it('flattens only Demo5 local appearance presets and restores canonical presets on rollback', async () => {
    database = createSqliteDatabase({ filename: ':memory:', foreignKeys: true })
    const migrations = await loadMigrations(LEGACY_MIGRATIONS_DIRECTORY)
    await database.migrate(migrations, { to: '20261024120000_add_appearance_settings' })

    const projectRows = [
      ['demo5-elce-comparison', 'Demo5', 6, 0, '2026-10-24', '2026-10-24', 'fade', 'fade', JSON.stringify({ presetId: 'plum' })],
      ['another-project', 'Autre projet', 6, 0, '2026-10-24', '2026-10-24', 'fade', 'fade', null],
    ]
    await database.exec(rawSql(
      `INSERT INTO projects (
        project_id, name, format_version, revision, created_at, updated_at,
        default_intro_transition_ref, default_outro_transition_ref, appearance_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...projectRows[0]!, ...projectRows[1]!],
    ))
    await database.exec(rawSql(
      `INSERT INTO pages (project_id, page_id, name, page_type, appearance_json)
       VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
      [
        'demo5-elce-comparison', 'demo5-page', 'Page Demo5', PAGE_TYPE.FLUX, JSON.stringify({ presetId: 'forest' }),
        'another-project', 'other-page', 'Page autre', PAGE_TYPE.FLUX, JSON.stringify({ presetId: 'classic' }),
      ],
    ))
    await database.exec(rawSql(
      `INSERT INTO content_blocks (
        project_id, content_block_id, content_block_type, preset_id, appearance_json
      ) VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
      [
        'demo5-elce-comparison', 'demo5-card', BDC_TYPE.CARD, DEFAULT_PRESET_ID.TEXT_SHORT, JSON.stringify({ presetId: 'slate' }),
        'another-project', 'other-card', BDC_TYPE.CARD, DEFAULT_PRESET_ID.TEXT_SHORT, JSON.stringify({ presetId: 'classic' }),
      ],
    ))

    await database.migrate(migrations, { to: '20261024190000_flatten_demo5_local_appearance_presets' })

    const convertedPages = await database.exec(rawSql(
      'SELECT project_id, appearance_json FROM pages ORDER BY project_id',
    ))
    expect((convertedPages.rows ?? []).map((row) => ({ ...row, appearance_json: row.appearance_json === null ? null : JSON.parse(String(row.appearance_json)) })))
      .toEqual([
        { project_id: 'another-project', appearance_json: { presetId: 'classic' } },
        { project_id: 'demo5-elce-comparison', appearance_json: { paletteId: 'forest', typographyPairId: 'nunito-pt-sans', density: 'large' } },
      ])
    const convertedBlocks = await database.exec(rawSql(
      'SELECT project_id, appearance_json FROM content_blocks ORDER BY project_id',
    ))
    expect((convertedBlocks.rows ?? []).map((row) => ({ ...row, appearance_json: row.appearance_json === null ? null : JSON.parse(String(row.appearance_json)) })))
      .toEqual([
        { project_id: 'another-project', appearance_json: { presetId: 'classic' } },
        { project_id: 'demo5-elce-comparison', appearance_json: { paletteId: 'slate', typographyPairId: 'instrument-sans-geist', density: 'compact' } },
      ])
    const demo5Project = await database.exec(rawSql(
      'SELECT appearance_json FROM projects WHERE project_id = ?', ['demo5-elce-comparison'],
    ))
    expect(JSON.parse(String(demo5Project.rows?.[0]?.appearance_json))).toEqual({ presetId: 'plum' })

    await database.migrate(migrations, { direction: 'down', to: '20261024190000_flatten_demo5_local_appearance_presets' })
    const restoredPages = await database.exec(rawSql(
      'SELECT project_id, appearance_json FROM pages ORDER BY project_id',
    ))
    expect((restoredPages.rows ?? []).map((row) => ({ ...row, appearance_json: row.appearance_json === null ? null : JSON.parse(String(row.appearance_json)) })))
      .toEqual([
        { project_id: 'another-project', appearance_json: { presetId: 'classic' } },
        { project_id: 'demo5-elce-comparison', appearance_json: { presetId: 'forest' } },
      ])
    const restoredBlocks = await database.exec(rawSql(
      'SELECT project_id, appearance_json FROM content_blocks ORDER BY project_id',
    ))
    expect((restoredBlocks.rows ?? []).map((row) => ({ ...row, appearance_json: row.appearance_json === null ? null : JSON.parse(String(row.appearance_json)) })))
      .toEqual([
        { project_id: 'another-project', appearance_json: { presetId: 'classic' } },
        { project_id: 'demo5-elce-comparison', appearance_json: { presetId: 'slate' } },
      ])
  })

  it('converts only Demo5 to v7 appearance references and represents Transparent as density none', async () => {
    database = createSqliteDatabase({ filename: ':memory:', foreignKeys: true })
    const migrations = await loadMigrations(LEGACY_MIGRATIONS_DIRECTORY)
    await database.migrate(migrations, { to: '20261024190000_flatten_demo5_local_appearance_presets' })
    await database.exec(rawSql(
      `INSERT INTO projects (
        project_id, name, format_version, revision, created_at, updated_at,
        default_intro_transition_ref, default_outro_transition_ref, appearance_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'demo5-elce-comparison', 'Demo5', 6, 0, '2026-10-25', '2026-10-25', 'fade', 'fade',
        JSON.stringify({ presetId: 'plum', typographyPairId: 'raleway-merriweather', background: { kind: 'transparent' } }),
        'another-project', 'Autre projet', 6, 0, '2026-10-25', '2026-10-25', 'fade', 'fade', null,
      ],
    ))
    await database.exec(rawSql(
      `INSERT INTO pages (project_id, page_id, name, page_type, appearance_json)
       VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
      [
        'demo5-elce-comparison', 'demo5-page', 'Page Demo5', PAGE_TYPE.FLUX,
        JSON.stringify({ paletteId: 'forest', typographyPairId: 'nunito-pt-sans', density: 'large' }),
        'another-project', 'other-page', 'Page autre', PAGE_TYPE.FLUX, JSON.stringify({ typographyPairId: 'inter-krub' }),
      ],
    ))
    await database.exec(rawSql(
      `INSERT INTO content_blocks (project_id, content_block_id, content_block_type, preset_id, appearance_json)
       VALUES (?, ?, ?, ?, ?), (?, ?, ?, ?, ?)`,
      [
        'demo5-elce-comparison', 'demo5-card', BDC_TYPE.CARD, DEFAULT_PRESET_ID.TEXT_SHORT,
        JSON.stringify({ paletteId: 'slate', typographyPairId: 'instrument-sans-geist', density: 'compact', background: { kind: 'transparent' } }),
        'another-project', 'other-card', BDC_TYPE.CARD, DEFAULT_PRESET_ID.TEXT_SHORT, JSON.stringify({ typographyPairId: 'inter-krub' }),
      ],
    ))

    await database.migrate(migrations)

    const projects = await database.exec(rawSql(
      'SELECT project_id, format_version, appearance_json FROM projects ORDER BY project_id',
    ))
    expect(projects.rows).toEqual([
      { project_id: 'another-project', format_version: ELCE_DOCUMENT_VERSION, appearance_json: null },
      {
        project_id: 'demo5-elce-comparison',
        format_version: ELCE_DOCUMENT_VERSION,
        appearance_json: JSON.stringify({ presetId: 'plum', headingFontId: 'raleway', bodyFontId: 'merriweather', density: 'none' }),
      },
    ])

    const pages = await database.exec(rawSql(
      'SELECT project_id, appearance_json FROM pages ORDER BY project_id',
    ))
    expect(pages.rows).toEqual([
      { project_id: 'another-project', appearance_json: JSON.stringify({ typographyPairId: 'inter-krub' }) },
      {
        project_id: 'demo5-elce-comparison',
        appearance_json: JSON.stringify({ paletteId: 'forest', density: 'large', headingFontId: 'nunito', bodyFontId: 'pt-sans' }),
      },
    ])

    const blocks = await database.exec(rawSql(
      'SELECT project_id, appearance_json FROM content_blocks ORDER BY project_id',
    ))
    expect(blocks.rows).toEqual([
      { project_id: 'another-project', appearance_json: JSON.stringify({ typographyPairId: 'inter-krub' }) },
      {
        project_id: 'demo5-elce-comparison',
        appearance_json: JSON.stringify({ paletteId: 'slate', density: 'none', headingFontId: 'instrument-sans', bodyFontId: 'geist' }),
      },
    ])
  })

  it('preserves server media metadata and rejects stale document revisions atomically', async () => {
    database = await openProjectDatabase(':memory:')
    const persistence = new LearningSqliteProjectPersistence(database)
    const router = createLearningApiRouter(persistence)
    const original = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-1', name: 'image.webp', mimeType: 'image/webp', size: 20, caption: '' },
    })
    const created = await router.fetch(jsonRequest('POST', '/api/projects', original.toJSON()))
    expect(created.status).toBe(201)
    const grant = await reserve(router, original.id)

    await database.exec(rawSql(
      'UPDATE media_resources SET storage_key = ?, content_sha256 = ? WHERE project_id = ? AND media_id = ?',
      ['image-1.webp', 'a'.repeat(64), original.id, 'media-1'],
    ))

    const renamed = applyDocumentCommand(original, { type: 'document.rename', name: 'Nom modifié' })
    const saved = await router.fetch(jsonRequest(
      'PUT', `/api/projects/${original.id}/document`, renamed.toJSON(), { 'If-Match': '"0"', ...grant },
    ))
    expect(saved.status).toBe(200)
    expect(saved.headers.get('ETag')).toBe('"1"')

    const stale = await router.fetch(jsonRequest(
      'PUT', `/api/projects/${original.id}/document`, original.toJSON(), { 'If-Match': '"0"', ...grant },
    ))
    expect(stale.status).toBe(412)

    const opened = await persistence.findProject(original.id)
    expect(opened?.document.data.name).toBe('Nom modifié')
    const mediaRows = await database.exec(rawSql(
      'SELECT storage_key, content_sha256 FROM media_resources WHERE project_id = ?',
      [original.id],
    ))
    expect(mediaRows.rows).toEqual([{ storage_key: 'image-1.webp', content_sha256: 'a'.repeat(64) }])
  })

  it('excludes another page and rejects an old grant after release and reacquisition', async () => {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const document = createDocumentWithId('project-exclusive')
    await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    const first = await router.fetch(jsonRequest('POST', '/api/projects/project-exclusive/edit-access', { pageId: 'page-a' }))
    const firstGrant = (await first.json() as { grantId: string }).grantId
    const occupied = await router.fetch(jsonRequest('POST', '/api/projects/project-exclusive/edit-access', { pageId: 'page-b' }))
    expect(occupied.status).toBe(409)
    const firstHeaders = { 'X-Elce-Page-Id': 'page-a', 'X-Elce-Edit-Grant': firstGrant }
    const released = await router.fetch(new Request('http://elce.test/api/projects/project-exclusive/edit-access', {
      method: 'DELETE', headers: firstHeaders,
    }))
    expect(released.status).toBe(204)
    const second = await router.fetch(jsonRequest('POST', '/api/projects/project-exclusive/edit-access', { pageId: 'page-b' }))
    const secondGrant = (await second.json() as { grantId: string }).grantId
    expect(secondGrant).not.toBe(firstGrant)
    const stale = await router.fetch(jsonRequest('PUT', '/api/projects/project-exclusive/document', document.toJSON(), {
      'If-Match': '"0"', ...firstHeaders,
    }))
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ error: 'edit_access_lost' })
    const current = await router.fetch(jsonRequest('PUT', '/api/projects/project-exclusive/document', document.toJSON(), {
      'If-Match': '"0"', 'X-Elce-Page-Id': 'page-b', 'X-Elce-Edit-Grant': secondGrant,
    }))
    expect(current.status).toBe(200)
  })

  it('renews an unreplaced grant after expiry and lets another page recover it after expiration', async () => {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const document = createDocumentWithId('project-expired-edit-lease')
    await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    const first = await router.fetch(jsonRequest('POST', `/api/projects/${document.id}/edit-access`, { pageId: 'page-a' }))
    const firstGrant = (await first.json() as { grantId: string }).grantId
    const firstHeaders = { 'X-Elce-Page-Id': 'page-a', 'X-Elce-Edit-Grant': firstGrant }

    const renewed = await router.fetch(new Request(`http://elce.test/api/projects/${document.id}/edit-access`, {
      method: 'PUT', headers: firstHeaders,
    }))
    expect(renewed.status).toBe(204)

    await database.exec(rawSql(
      'UPDATE projects SET edit_lease_expires_at = ? WHERE project_id = ?', [Date.now() - 1, document.id],
    ))
    const lateRenewal = await router.fetch(new Request(`http://elce.test/api/projects/${document.id}/edit-access`, {
      method: 'PUT', headers: firstHeaders,
    }))
    expect(lateRenewal.status).toBe(204)

    await database.exec(rawSql(
      'UPDATE projects SET edit_lease_expires_at = ? WHERE project_id = ?', [Date.now() - 1, document.id],
    ))

    const recovered = await router.fetch(jsonRequest('POST', `/api/projects/${document.id}/edit-access`, { pageId: 'page-b' }))
    expect(recovered.status).toBe(200)
    const body = await recovered.json() as { grantId: string; recovered: boolean }
    expect(body.recovered).toBe(true)
    expect(body.grantId).not.toBe(firstGrant)

    const staleWrite = await router.fetch(jsonRequest(
      'PUT', `/api/projects/${document.id}/document`, document.toJSON(), { 'If-Match': '"0"', ...firstHeaders },
    ))
    expect(staleWrite.status).toBe(409)
  })

  it('lets the temporary force control replace a live grant and rejects its old writes', async () => {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const document = createDocumentWithId('project-forced-edit-recovery')
    await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    const first = await router.fetch(jsonRequest('POST', `/api/projects/${document.id}/edit-access`, { pageId: 'page-a' }))
    const firstGrant = (await first.json() as { grantId: string }).grantId
    const firstHeaders = { 'X-Elce-Page-Id': 'page-a', 'X-Elce-Edit-Grant': firstGrant }

    const forced = await router.fetch(jsonRequest(
      'POST', `/api/projects/${document.id}/edit-access`, { pageId: 'page-b', force: true },
    ))
    expect(forced.status).toBe(200)
    const body = await forced.json() as { grantId: string; recovered: boolean }
    expect(body.recovered).toBe(true)
    expect(body.grantId).not.toBe(firstGrant)

    const staleWrite = await router.fetch(jsonRequest(
      'PUT', `/api/projects/${document.id}/document`, document.toJSON(), { 'If-Match': '"0"', ...firstHeaders },
    ))
    expect(staleWrite.status).toBe(409)
    expect(await staleWrite.json()).toEqual({ error: 'edit_access_lost' })
  })

  it('returns the same grant when an acquisition response is lost after commit', async () => {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const document = createDocumentWithId('project-lost-acquisition')
    await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))

    let committedGrant: string | null = null
    let loseResponse = true
    const request = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const response = await router.fetch(new Request(input, init))
      if (loseResponse && init?.method === 'POST' && new URL(input.toString()).pathname.endsWith('/edit-access')) {
        loseResponse = false
        committedGrant = (await response.json() as { grantId: string }).grantId
        throw new TypeError('Acquisition response lost after commit')
      }
      return response
    }
    const client = new LearningProjectApiClient(new ProjectHttpTransport('http://elce.test', request))
    await expect(client.acquireEditAccess(document.id, 'page-a')).rejects.toThrow('response lost')
    expect((await client.acquireEditAccess(document.id, 'page-a'))?.grantId).toBe(committedGrant)

    const otherPage = await router.fetch(jsonRequest('POST', `/api/projects/${document.id}/edit-access`, { pageId: 'page-b' }))
    expect(otherPage.status).toBe(409)
  })

  it('rejects a late media publication from a grant released during its upload', async () => {
    database = await openProjectDatabase(':memory:')
    const persistence = new LearningSqliteProjectPersistence(database)
    const router = createLearningApiRouter(persistence)
    const document = applyDocumentCommand(createDocumentWithId('project-late-media'), {
      type: 'media.add', media: { id: 'media-late', name: 'photo.webp', mimeType: 'image/webp', size: 3, caption: '' },
    })
    await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    const headers = await reserve(router, document.id)
    const released = await router.fetch(new Request(`http://elce.test/api/projects/${document.id}/edit-access`, {
      method: 'DELETE', headers,
    }))
    expect(released.status).toBe(204)
    const result = await persistence.storeMediaFile(document.id, 'media-late', 3, 'unpublished-key', 'a'.repeat(64), {
      pageId: headers['X-Elce-Page-Id'], grantId: headers['X-Elce-Edit-Grant'],
    })
    expect(result).toEqual({ kind: 'edit-access-lost' })
    expect((await persistence.findMediaFile(document.id, 'media-late'))?.storageKey).toBeNull()
  })

  it('streams media through SQLite and Remix FileStorage, including native byte ranges', async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'elce-media-'))
    const databaseFile = join(temporaryDirectory, 'projects.sqlite')
    const mediaDirectory = join(temporaryDirectory, 'files')
    const temporaryUploadDirectory = `${mediaDirectory}.incoming`
    const staleTemporaryFile = join(temporaryUploadDirectory, 'interrupted-upload')
    await mkdir(temporaryUploadDirectory, { recursive: true })
    await writeFile(staleTemporaryFile, 'interrupted')
    const staleKey = 'media/project-interrupted/media-old/hash/upload-old'
    await createMediaFileStorage(mediaDirectory).put(
      staleKey,
      new File([new Uint8Array([1])], 'orphan.webp', { type: 'image/webp' }),
    )
    const api = await createElceHttpServer({
      databaseFile,
      mediaDirectory,
    })
    expect(await createMediaFileStorage(mediaDirectory).has(staleKey)).toBe(false)
    await expect(access(staleTemporaryFile)).rejects.toThrow()
    const { server } = api
    const imageBytes = new TextEncoder().encode('elce-image-content')
    const videoBytes = new TextEncoder().encode('elce-video-content')
    let document = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-upload-image', name: 'picture.webp', mimeType: 'image/webp', size: imageBytes.byteLength, caption: '' },
    })
    document = applyDocumentCommand(document, {
      type: 'media.add',
      media: { id: 'media-upload-video', name: 'sample.mp4', mimeType: 'video/mp4', size: videoBytes.byteLength, caption: '' },
    })
    document = applyDocumentCommand(document, {
      type: 'media.add',
      media: { id: 'media-upload-image-duplicate', name: 'other-picture.webp', mimeType: 'image/webp', size: imageBytes.byteLength, caption: '' },
    })

    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', () => {
          server.off('error', reject)
          resolve()
        })
      })

      const address = server.address() as AddressInfo
      const origin = `http://127.0.0.1:${address.port}`

      const quizDocuments = new QuizHuntDocumentService()
      const initialQuizDocument = quizDocuments.createInitialDocument('project-shared-media-cleanup', 'Quiz Hunt media cleanup')
      const quizQuestionPage = initialQuizDocument.pages.find((page) => page.chapterId !== null)
      const quizQuestionBdcId = quizQuestionPage?.bdcIds[0]
      if (quizQuestionBdcId === undefined) throw new Error('Quiz Hunt doit conserver sa Question de banque.')
      const quizMediaBytes = new TextEncoder().encode('quiz-hunt-shared-media')
      const quizMedia = {
        id: 'quiz-hunt-shared-cleanup-media',
        name: 'quiz.png',
        mimeType: 'image/png',
        size: quizMediaBytes.byteLength,
        caption: '',
      }
      const quizDocument = quizDocuments.attachQuestionMedia(initialQuizDocument, quizQuestionBdcId, quizMedia)
      const createdQuizProject = await fetch(`${origin}/api/quiz-hunt/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(writeQuizHuntDocument(quizDocument)),
      })
      expect(createdQuizProject.status).toBe(201)
      const quizAccess = await fetch(`${origin}/api/quiz-hunt/projects/${quizDocument.id}/edit-access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pageId: 'quiz-hunt-editor' }),
      })
      const quizGrantId = (await quizAccess.json() as { grantId: string }).grantId
      const quizGrant = { 'X-Elce-Page-Id': 'quiz-hunt-editor', 'X-Elce-Edit-Grant': quizGrantId }
      const quizMediaUrl = `${origin}/api/quiz-hunt/projects/${quizDocument.id}/media/${quizMedia.id}`
      const uploadedQuizMedia = await fetch(quizMediaUrl, {
        method: 'PUT',
        headers: quizGrant,
        body: new Blob([quizMediaBytes], { type: quizMedia.mimeType }),
      })
      expect(uploadedQuizMedia.status).toBe(201)

      const preflight = await fetch(`${origin}/api/projects`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'http://localhost:5175',
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type',
        },
      })
      expect(preflight.status).toBe(204)
      expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5175')
      expect(preflight.headers.get('Access-Control-Allow-Headers')).toContain('Content-Type')
      expect(preflight.headers.get('Access-Control-Expose-Headers')).toContain('X-Elce-Scorm-Filename')
      const rejectedOrigin = await fetch(`${origin}/api/projects`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST' },
      })
      expect(rejectedOrigin.status).toBe(403)

      const projectResponse = await fetch(`${origin}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(document.toJSON()),
      })
      expect(projectResponse.status).toBe(201)
      const accessResponse = await fetch(`${origin}/api/projects/${document.id}/edit-access`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pageId: 'test-page' }),
      })
      const access = await accessResponse.json() as { grantId: string }
      const grant = { 'X-Elce-Page-Id': 'test-page', 'X-Elce-Edit-Grant': access.grantId }

      const imageUrl = `${origin}/api/projects/${document.id}/media/media-upload-image`
      const oversizedUpload = await fetch(imageUrl, {
        method: 'PUT',
        headers: grant,
        body: new Blob([imageBytes, new Uint8Array([0])], { type: 'image/webp' }),
      })
      expect(oversizedUpload.status).toBe(400)

      const uploadedImage = await fetch(imageUrl, {
        method: 'PUT',
        headers: grant,
        body: new Blob([imageBytes], { type: 'image/webp' }),
      })
      expect(uploadedImage.status).toBe(201)
      expect(await uploadedImage.json()).toEqual({
        media: { id: 'media-upload-image', url: `/api/projects/${document.id}/media/media-upload-image` },
      })

      const fullFile = await fetch(imageUrl, { headers: { Origin: 'http://localhost:5175' } })
      expect(fullFile.status).toBe(200)
      expect(fullFile.headers.get('Content-Type')).toBe('image/webp')
      expect(fullFile.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable')
      expect(fullFile.headers.get('Access-Control-Allow-Origin')).toBe('http://localhost:5175')
      expect(fullFile.headers.get('Vary')).toContain('Origin')
      expect(new Uint8Array(await fullFile.arrayBuffer())).toEqual(imageBytes)

      const videoUrl = `${origin}/api/projects/${document.id}/media/media-upload-video`
      const uploadedVideo = await fetch(videoUrl, {
        method: 'PUT',
        headers: grant,
        body: new Blob([videoBytes], { type: 'video/mp4' }),
      })
      expect(uploadedVideo.status).toBe(201)

      const partialFile = await fetch(videoUrl, { headers: { Range: 'bytes=2-6' } })
      expect(partialFile.status).toBe(206)
      expect(partialFile.headers.get('Content-Range')).toBe(`bytes 2-6/${videoBytes.byteLength}`)
      expect(new Uint8Array(await partialFile.arrayBuffer())).toEqual(videoBytes.slice(2, 7))

      const repeatedUpload = await fetch(imageUrl, {
        method: 'PUT',
        headers: grant,
        body: new Blob([imageBytes], { type: 'image/webp' }),
      })
      expect(repeatedUpload.status).toBe(204)

      const duplicateImageUrl = `${origin}/api/projects/${document.id}/media/media-upload-image-duplicate`
      const duplicateImageBytes = new TextEncoder().encode('elce-other-content')
      const uploadedDuplicateImage = await fetch(duplicateImageUrl, {
        method: 'PUT',
        headers: grant,
        body: new Blob([duplicateImageBytes], { type: 'image/webp' }),
      })
      expect(uploadedDuplicateImage.status).toBe(201)

      document = applyDocumentCommand(document, {
        type: 'media.merge',
        canonicalMediaId: 'media-upload-image',
        duplicateMediaIds: ['media-upload-image-duplicate'],
      })
      const mergedDocument = await fetch(`${origin}/api/projects/${document.id}/document`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'If-Match': '"0"', ...grant },
        body: JSON.stringify(document.toJSON()),
      })
      expect(mergedDocument.status).toBe(200)
      const removedDuplicateFile = await fetch(duplicateImageUrl)
      expect(removedDuplicateFile.status).toBe(404)

      const deletedProject = await fetch(`${origin}/api/projects/${document.id}`, { method: 'DELETE', headers: grant })
      expect(deletedProject.status).toBe(204)
      const retainedQuizMedia = await fetch(quizMediaUrl)
      expect(retainedQuizMedia.status).toBe(200)
      expect(new Uint8Array(await retainedQuizMedia.arrayBuffer())).toEqual(quizMediaBytes)
      const deletedQuizProject = await fetch(`${origin}/api/quiz-hunt/projects/${quizDocument.id}`, {
        method: 'DELETE',
        headers: quizGrant,
      })
      expect(deletedQuizProject.status).toBe(204)
    } finally {
      await api.close()
    }

    const remainingFiles = await createMediaFileStorage(mediaDirectory).list({ prefix: 'media/' })
    expect(remainingFiles.files).toEqual([])
  })

  it('reads and writes current-version documents with standalone List BDC details', async () => {
    database = await openProjectDatabase(':memory:')
    const persistence = new LearningSqliteProjectPersistence(database)
    const router = createLearningApiRouter(persistence)
    const ownerBdcId = 'card-list-owner'
    const listBdcId = 'list-bdc-test'
    const content = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Avant ' },
          { type: 'listBdc', attrs: { bdcId: listBdcId } },
          { type: 'text', text: ' après' },
        ],
      }],
    } as const
    let document = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createStandaloneCardBdcCommand(ownerBdcId, 'page-a', DEFAULT_PRESET_ID.TEXT_SHORT),
    )
    document = applyDocumentCommand(document, {
      type: 'bdc.list.insert',
      bdcId: listBdcId,
      ownerBdcId,
      content,
      list: new ListService().createDefault('list-row-test'),
    })

    expect(document.data.version).toBe(ELCE_DOCUMENT_VERSION)
    expect((await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))).status).toBe(201)
    const opened = await router.fetch(new Request(`http://elce.test/api/projects/${document.id}`))
    expect(opened.status).toBe(200)
    const body = await opened.json() as { document: ReturnType<LearningDocument['toJSON']> }
    const restored = LearningDocument.fromJSON(body.document)

    expect(restored.data.version).toBe(ELCE_DOCUMENT_VERSION)
    expect(restored.bdcs.toSorted(compareById)).toEqual(document.bdcs.toSorted(compareById))
    expect(restored.bdcs.find((bdc) => bdc.id === listBdcId)?.list).toEqual(document.bdcs.find((bdc) => bdc.id === listBdcId)?.list)
  })

  it('reads a legacy Card List without a transition as fade without rewriting its stored payload', async () => {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const list = new ListService().createDefault('legacy-list-row')
    const document = applyDocumentCommand(
      learningDocumentService.createInitialDocument(),
      createStandaloneCardBdcCommand('legacy-list-card', 'page-a', CARD_PRESET_ID.LIST, undefined, list),
    )
    expect((await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))).status).toBe(201)

    await database.exec(rawSql(
      "UPDATE cards SET list_json = json_remove(list_json, '$.transition') WHERE project_id = ? AND content_block_id = ?",
      [document.id, 'legacy-list-card'],
    ))

    const opened = await router.fetch(new Request(`http://elce.test/api/projects/${document.id}`))
    expect(opened.status).toBe(200)
    const body = await opened.json() as { document: ReturnType<LearningDocument['toJSON']> }
    expect(body.document.bdcs.find((bdc) => bdc.id === 'legacy-list-card')?.card?.list).toEqual({
      ...list,
      transition: 'fade',
    })

    const stored = await database.exec(rawSql(
      'SELECT list_json FROM cards WHERE project_id = ? AND content_block_id = ?',
      [document.id, 'legacy-list-card'],
    ))
    expect(JSON.parse(String(stored.rows?.[0]?.list_json))).not.toHaveProperty('transition')
  })

  it('rejects an upload whose bytes would duplicate a different media resource', async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'elce-media-duplicate-'))
    database = await openProjectDatabase(':memory:')
    const persistence = new LearningSqliteProjectPersistence(database)
    const fileStorage = createMediaFileStorage(join(temporaryDirectory, 'files'))
    const router = createLearningApiRouter(persistence, new MediaApiController(
      persistence,
      fileStorage,
      join(temporaryDirectory, 'incoming'),
    ))
    const bytes = new TextEncoder().encode('shared-image')
    let document = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'media.add',
      media: { id: 'media-canonical', name: 'one.webp', mimeType: 'image/webp', size: bytes.byteLength, caption: '' },
    })
    document = applyDocumentCommand(document, {
      type: 'media.add',
      media: { id: 'media-duplicate', name: 'two.webp', mimeType: 'image/webp', size: bytes.byteLength, caption: '' },
    })
    await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    const grant = await reserve(router, document.id)

    const canonical = await router.fetch(new Request(
      `http://elce.test/api/projects/${document.id}/media/media-canonical`,
      { method: 'PUT', headers: grant, body: new Blob([bytes], { type: 'image/webp' }) },
    ))
    const duplicate = await router.fetch(new Request(
      `http://elce.test/api/projects/${document.id}/media/media-duplicate`,
      { method: 'PUT', headers: grant, body: new Blob([bytes], { type: 'image/webp' }) },
    ))

    expect(canonical.status).toBe(201)
    expect(duplicate.status).toBe(409)
    expect(await duplicate.json()).toEqual({ error: 'media_already_exists', mediaId: 'media-canonical' })
    expect((await persistence.findMediaFile(document.id, 'media-duplicate'))?.storageKey).toBeNull()
  })

  it('lists, renames, and deletes projects through their SQLite-backed routes', async () => {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const first = createDocumentWithId('project-first')
    const second = createDocumentWithId('project-second')
    await router.fetch(jsonRequest('POST', '/api/projects', first.toJSON()))
    await router.fetch(jsonRequest('POST', '/api/projects', second.toJSON()))
    const firstGrant = await reserve(router, first.id)
    const secondGrant = await reserve(router, second.id)

    const listed = await router.fetch(new Request('http://elce.test/api/projects'))
    expect(listed.status).toBe(200)
    expect(await listed.json()).toMatchObject({
      projects: expect.arrayContaining([
        { id: 'project-first', name: first.data.name, revision: 0 },
        { id: 'project-second', name: second.data.name, revision: 0 },
      ]),
    })

    const renamed = await router.fetch(jsonRequest('PATCH', '/api/projects/project-first', { name: 'Projet renommé' }, firstGrant))
    expect(renamed.status).toBe(200)
    expect(renamed.headers.get('ETag')).toBe('"1"')

    const deleted = await router.fetch(new Request('http://elce.test/api/projects/project-second', { method: 'DELETE', headers: secondGrant }))
    expect(deleted.status).toBe(204)
    const missing = await router.fetch(new Request('http://elce.test/api/projects/project-second'))
    expect(missing.status).toBe(404)
  })

  it('streams committed project revisions and deletion through the project API', async () => {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const document = createDocumentWithId('project-revision-events')
    const projectPath = `/api/projects/${document.id}`
    await router.fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    const grant = await reserve(router, document.id)
    const url = `http://elce.test${projectPath}/events`
    const response = await router.fetch(new Request(url))
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('text/event-stream')
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    try {
      expect(decoder.decode((await reader.read()).value)).toBe(': connected\n\n')

      const saved = await router.fetch(jsonRequest('PUT', `${projectPath}/document`, document.toJSON(), {
        ...grant, 'If-Match': '"0"',
      }))
      expect(saved.headers.get('ETag')).toBe('"1"')
      expect(decoder.decode((await reader.read()).value)).toBe('data: 1\n\n')

      const stale = await router.fetch(jsonRequest('PUT', `${projectPath}/document`, document.toJSON(), {
        ...grant, 'If-Match': '"0"',
      }))
      expect(stale.status).toBe(412)
      const renamed = await router.fetch(jsonRequest('PATCH', projectPath, { name: 'Révision confirmée' }, grant))
      expect(renamed.headers.get('ETag')).toBe('"2"')
      expect(decoder.decode((await reader.read()).value)).toBe('data: 2\n\n')

      const deleted = await router.fetch(new Request(`http://elce.test${projectPath}`, { method: 'DELETE', headers: grant }))
      expect(deleted.status).toBe(204)
      expect(decoder.decode((await reader.read()).value)).toBe('data: null\n\n')
      expect((await router.fetch(new Request(url))).status).toBe(404)

      router.closeProjectEvents()
      expect((await reader.read()).done).toBe(true)
    } finally {
      await reader.cancel()
    }
  })

  it('keeps a project readable after closing and reopening the migrated SQLite file', async () => {
    temporaryDirectory = await mkdtemp(join(tmpdir(), 'elce-sqlite-'))
    const filename = join(temporaryDirectory, 'projects.sqlite')
    database = await openProjectDatabase(filename)
    const document = createRelationalFixture()
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const created = await router
      .fetch(jsonRequest('POST', '/api/projects', document.toJSON()))
    expect(created.status).toBe(201)
    const second = createDocumentWithId('project-persistent-second')
    const secondCreated = await router.fetch(jsonRequest('POST', '/api/projects', second.toJSON()))
    expect(secondCreated.status).toBe(201)
    const heldGrant = await reserve(router, document.id)

    await database.close()
    database = undefined
    database = await openProjectDatabase(filename)

    const reopenedRouter = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const occupiedAfterRestart = await reopenedRouter.fetch(jsonRequest('POST', `/api/projects/${document.id}/edit-access`, { pageId: 'other-page' }))
    expect(occupiedAfterRestart.status).toBe(409)
    const stillHeld = await reopenedRouter.fetch(new Request(`http://elce.test/api/projects/${document.id}/edit-access`, { headers: heldGrant }))
    expect(await stillHeld.json()).toEqual({ held: true })
    const reopenedList = await reopenedRouter.fetch(new Request('http://elce.test/api/projects'))
    expect(await reopenedList.json()).toMatchObject({
      projects: expect.arrayContaining([
        { id: document.id, name: document.data.name, revision: 0 },
        { id: second.id, name: second.data.name, revision: 0 },
      ]),
    })

    const reopened = await reopenedRouter
      .fetch(new Request(`http://elce.test/api/projects/${document.id}`))
    expect(reopened.status).toBe(200)
    const body = await reopened.json() as { document: ReturnType<LearningDocument['toJSON']> }
    const restored = LearningDocument.fromJSON(body.document)
    expect(restored.data.scenarioEntries).toEqual(document.data.scenarioEntries)
    expect(restored.bdcs.toSorted(compareById)).toEqual(document.bdcs.toSorted(compareById))
    expect(restored.medias).toEqual(document.medias)
  })
})

/** Returns a valid initial document with a stable identifier for API assertions. */
function createDocumentWithId(id: string): LearningDocument {
  return LearningDocument.fromJSON({ ...learningDocumentService.createInitialDocument().toJSON(), id })
}

/** Reserves the exact project grant used by a SQLite route fixture. */
async function reserve(router: ReturnType<typeof createLearningApiRouter>, projectId: string): Promise<Record<string, string>> {
  const response = await router.fetch(jsonRequest('POST', `/api/projects/${projectId}/edit-access`, { pageId: 'test-page' }))
  const body = await response.json() as { grantId: string }
  return { 'X-Elce-Page-Id': 'test-page', 'X-Elce-Edit-Grant': body.grantId }
}

/** Builds a v6 fixture that exercises independent ordering and nested placements. */
function createRelationalFixture(): LearningDocument {
  let document = learningDocumentService.createInitialDocument()
  document = applyDocumentCommand(document, {
    type: 'chapter.create',
    chapterId: 'chapter-evaluation',
    name: 'Évaluation',
    chapterType: CHAPTER_TYPE.EVALUATION,
  })
  document = applyDocumentCommand(document, {
    type: 'chapter.evaluation.settings.update',
    chapterId: 'chapter-evaluation',
    attemptLimit: 3,
    retryScope: EVALUATION_RETRY_SCOPE.INCORRECT_QUESTIONS,
  })
  document = applyDocumentCommand(document, {
    type: 'page.create',
    pageId: 'page-quiz',
    bdcId: 'bdc-question',
    defaultBdcType: BDC_TYPE.QUESTION,
    placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-evaluation' },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.create',
    bdcId: 'bdc-result',
    bdcType: BDC_TYPE.EVALUATION_RESULT,
    presetId: DEFAULT_PRESET_ID.EVALUATION_RESULT,
    placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-quiz' },
  })
  const resultContent = document.bdcs.find((bdc) => bdc.id === 'bdc-result')!.evaluationResult!
  document = applyDocumentCommand(document, {
    type: 'bdc.evaluation-result.update',
    bdcId: 'bdc-result',
    evaluationResult: {
      success: {
        ...resultContent.success,
        action: { type: EVALUATION_RESULT_ACTION.REPLAY, label: 'Relire les réponses' },
      },
      failure: {
        ...resultContent.failure,
        action: { type: EVALUATION_RESULT_ACTION.RETRY, label: 'Recommencer l’évaluation' },
      },
    },
  })
  document = applyDocumentCommand(document, {
    type: 'page.create',
    pageId: 'page-diapo',
    bdcId: 'bdc-carousel',
    initialCardBdcId: 'bdc-card-photo',
    pageType: PAGE_TYPE.DIAPO,
    placement: { kind: PAGE_LOCATION.SCENARIO, index: 1 },
  })
  document = applyDocumentCommand(document, {
    type: 'page.create',
    pageId: 'page-catalog',
    bdcId: 'bdc-catalog-section',
    placement: { kind: PAGE_LOCATION.CATALOG },
  })
  document = applyDocumentCommand(document, {
    type: 'media.add',
    media: { id: 'media-image', name: 'photo.webp', mimeType: 'image/webp', size: 123, caption: '' },
  })
  document = applyDocumentCommand(document, {
    type: 'media.add',
    media: { id: 'media-video', name: 'clip.mp4', mimeType: 'video/mp4', size: 456, caption: 'Voix' },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.card.layout.set',
    bdcId: 'bdc-card-photo',
    layoutId: DEFAULT_PRESET_ID.PHOTO,
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.card.media.set',
    bdcId: 'bdc-card-photo',
    mediaId: 'media-image',
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.create',
    bdcId: 'bdc-card-message',
    bdcType: BDC_TYPE.CARD,
    presetId: DEFAULT_PRESET_ID.TEXT_IMAGE,
    placement: { kind: BDC_LOCATION.PARENT, parentBdcId: 'bdc-carousel' },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.card.media.set',
    bdcId: 'bdc-card-message',
    mediaId: 'media-image',
  })
  document = applyDocumentCommand(document, createStatisticalGraphCarouselBdcCommand(
    'bdc-statistical-graph',
    'bdc-carousel',
    2,
  ))
  const graphContent = document.bdcs.find((bdc) => bdc.id === 'bdc-statistical-graph')?.statisticalGraph
  if (graphContent == null) throw new Error('Le BDC Graphe de test doit avoir son contenu par défaut.')
  document = applyDocumentCommand(document, {
    type: 'bdc.statistical-graph.update',
    bdcId: 'bdc-statistical-graph',
    statisticalGraph: {
      ...graphContent,
      rendering: STATISTICAL_GRAPH_RENDERING.LINE,
      columnLabelsEnabled: false,
      rowLabelsEnabled: true,
      overline: '2026',
      title: 'Population',
      editorialText: 'Source locale',
      categories: [{ ...graphContent.categories[0]!, label: 'Nord' }],
      series: [{ ...graphContent.series[0]!, label: 'Habitants' }],
      values: [{
        categoryId: graphContent.categories[0]!.id,
        seriesId: graphContent.series[0]!.id,
        value: 1250.5,
      }],
    },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.question.media.set',
    bdcId: 'bdc-question',
    mediaId: 'media-video',
  })
  const carousel = document.bdcs.find((bdc) => bdc.id === 'bdc-carousel')!.carousel!
  document = applyDocumentCommand(document, {
    type: 'bdc.carousel.update',
    bdcId: 'bdc-carousel',
    carousel: {
      ...carousel,
      revelation: { intro: CAROUSEL_TRANSITION.FADE, outro: CAROUSEL_TRANSITION.SWIPE_RIGHT },
      cards: carousel.cards.map((entry, index) => index === 0
        ? {
          ...entry,
          durationMs: 2500,
          introTransitionRef: CAROUSEL_TRANSITION.SWIPE_LEFT,
          outroTransitionRef: CAROUSEL_TRANSITION.FADE,
        }
        : entry),
    },
  })
  document = applyDocumentCommand(document, {
    type: 'bdc.section.revelation.update',
    bdcId: 'bdc-section-1',
    revelation: { intro: CAROUSEL_TRANSITION.ZOOM, outro: null },
  })
  document = applyDocumentCommand(document, {
    type: 'document.revelation.update',
    revelationDefaults: { intro: CAROUSEL_TRANSITION.FADE, outro: CAROUSEL_TRANSITION.SWIPE_RIGHT },
  })

  assertDocumentInvariants(document)
  return document
}

/** Compares entity arrays by stable identity rather than incidental storage order. */
function compareById(left: { readonly id: string }, right: { readonly id: string }): number {
  return left.id.localeCompare(right.id)
}

/** Creates an HTTP request carrying a JSON API body. */
function jsonRequest(method: string, path: string, body: unknown, headers: HeadersInit = {}): Request {
  return new Request(`http://elce.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

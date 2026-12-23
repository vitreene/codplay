import { afterEach, describe, expect, it } from 'vitest'
import { rawSql } from 'remix/data-table'
import type { DataManipulationResult } from 'remix/data-table'
import { ElceCardService } from '../../../../../resources/bdcs/card/domain/card-service'
import { CARD_BDC_TYPE, CARD_PRESET_ID } from '../../../../../resources/bdcs/card/card-config'
import { ElceCarouselService } from '../../../../../resources/bdcs/carousel/domain/carousel-service'
import { CAROUSEL_BDC_TYPE, CAROUSEL_PRESET_ID } from '../../../../../resources/bdcs/carousel/carousel-config'
import { ElceQuestionService } from '../../../../../resources/bdcs/question/domain/question-service'
import { SECTION_BDC_TYPE } from '../../../../../resources/bdcs/section/section-config'
import { applyQuizHuntCommand, applyQuizHuntCommands } from '../../../commands/quiz-hunt-command-test-utils'
import { QuizHuntDocumentService } from '../../../document/quiz-hunt-document-service'
import type { QuizHuntDocument } from '../../../document/quiz-hunt-document-types'
import { learningDocumentService } from '../../../../learning/document/learning-document-service'
import { LearningSqliteProjectPersistence } from '../../../../learning/persistence/server/sqlite/learning-sqlite-project-persistence'
import { QuizHuntProjectDocument } from '../../quiz-hunt-document-codec'
import { QuizHuntUnitCodec } from '../../../units/quiz-hunt-unit-codec'
import { QuizHuntCommandProcessor } from '../../../commands/quiz-hunt-command-processor'
import { patchOfBatches } from '../../../../../core/units/unit-patch'
import { QuizHuntSqliteProjectPersistence } from './quiz-hunt-sqlite-project-persistence'
import { openElceProjectDatabase } from '../../../../../server/elce-project-database'
import type { SqliteDatabase } from 'remix/data-table/sqlite'

const QUIZ_HUNT_TABLES = {
  chapters: 'rowid',
  pages: 'rowid',
  scenario_entries: 'parent_chapter_id, position',
  catalog_pages: 'position',
  media_resources: 'position',
  content_blocks: 'rowid',
  content_block_placements: 'content_block_id',
  sections: 'content_block_id',
  questions: 'content_block_id',
  question_answers: 'question_content_block_id, position',
  carousels: 'content_block_id',
  cards: 'content_block_id',
  statistical_graphs: 'content_block_id',
  quiz_hunt_settings: 'rowid',
  quiz_hunt_groups: 'position',
  quiz_hunt_page_options: 'rowid',
} as const

const TRANSIENT_COLUMNS = new Set(['project_id', 'entry_row_id', 'created_at', 'updated_at', 'revision', 'edit_lease_expires_at'])

describe('Quiz Hunt SQLite project persistence', () => {
  let database: SqliteDatabase | undefined

  afterEach(async () => {
    await database?.close()
    database = undefined
  })

  it('saves and reopens shared BDC and media rows beside Learning in the same database', async () => {
    database = await openElceProjectDatabase(':memory:')
    const quizHunt = new QuizHuntSqliteProjectPersistence(database)
    const learning = new LearningSqliteProjectPersistence(database)
    const documents = new QuizHuntDocumentService()
    const questions = new ElceQuestionService()
    const cards = new ElceCardService()
    const initial = documents.createInitialDocument('quiz-hunt-persistence', 'Quiz Hunt persistance')
    const questionPage = initial.pages.find((page) => page.chapterId !== null)!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const questionBdcId = questionPage.bdcIds[0]!
    const group = initial.settings.groups[0]!
    const questionBdc = initial.bdcs.find((bdc) => bdc.id === questionBdcId)!
    const question = questions.setPrompt(questionBdc.question!, 'Quel est le satellite naturel de la Terre ?')
    const withFinalPage = applyQuizHuntCommand(initial, { type: 'page.create', chapterId: finalBank.id, name: 'Finale Rouge' })
    const finalPage = withFinalPage.pages.at(-1)!
    const withQuestionAndColors = applyQuizHuntCommands(withFinalPage, [
      { type: 'bdc.question.update', bdcId: questionBdcId, question },
      { type: 'page.color.set', pageId: questionPage.id, colorId: group.id },
      { type: 'page.color.set', pageId: finalPage.id, colorId: group.id },
      { type: 'settings.update', settings: { extraTriggerPageId: questionPage.id } },
    ])
    const withSection = applyQuizHuntCommand(withQuestionAndColors, { type: 'section.create', pageId: questionPage.id, index: 0 })
    const sectionBdcId = withSection.bdcs.find((bdc) => bdc.type === SECTION_BDC_TYPE)!.id
    const section = {
      ...withSection.bdcs.find((bdc) => bdc.id === sectionBdcId)!.section!,
      title: 'Indice conservé',
      markup: '<p>Regarde vers la Terre.</p>',
    }
    const withSectionContent = applyQuizHuntCommand(withSection, { type: 'section.update', bdcId: sectionBdcId, section })
    const successCardId = withSectionContent.settings.successCardBdcId
    const successCard = withSectionContent.bdcs.find((bdc) => bdc.id === successCardId)!.card!
    const withCard = applyQuizHuntCommand(withSectionContent, {
      type: 'bdc.card.update',
      bdcId: successCardId,
      card: cards.setTextField(successCard, 'title', 'Réponse trouvée'),
    })
    const media = { id: 'quiz-media', name: 'lune.png', mimeType: 'image/png', size: 12, caption: 'La Lune' }
    const authored = applyQuizHuntCommands(withCard, [
      { type: 'bdc.question.media.attach', bdcId: questionBdcId, media },
      { type: 'bdc.card.media.attach', bdcId: successCardId, media },
    ])

    const created = await quizHunt.createProject(new QuizHuntProjectDocument(authored))
    expect(created.kind).toBe('created')
    const access = await quizHunt.acquireEditAccess(authored.id, 'quiz-hunt-editor')
    expect(access.kind).toBe('granted')
    if (access.kind !== 'granted') throw new Error('Quiz Hunt edit access was not granted.')

    const savedDocument = applyQuizHuntCommand(authored, { type: 'page.rename', pageId: questionPage.id, name: 'Épreuve sauvegardée' })
    const saved = await quizHunt.saveDocument(authored.id, 0, new QuizHuntProjectDocument(savedDocument), {
      pageId: 'quiz-hunt-editor',
      grantId: access.grantId,
    })
    expect(saved.kind).toBe('saved')

    const persistedDocument = await quizHunt.findProject(authored.id)
    const expectedUnits = QuizHuntUnitCodec.createStore(persistedDocument!.document.data).units.snapshot()
    const allUnits = await quizHunt.readUnits(authored.id, expectedUnits.map(([key]) => key))
    expect(allUnits?.units).toEqual(Object.fromEntries(expectedUnits))
    const requestedKeys = [`page:${questionPage.id}`, `bdc:${questionBdcId}`, `media:${media.id}`]
    const selectedUnits = await quizHunt.readUnits(authored.id, requestedKeys)
    expect(Object.keys(selectedUnits?.units ?? {}).sort()).toEqual(requestedKeys.sort())

    const learningDocument = learningDocumentService.createInitialDocument()
    const learningCreated = await learning.createProject(learningDocument)
    expect(learningCreated.kind).toBe('created')

    const quizList = await quizHunt.listProjects()
    const learningList = await learning.listProjects()
    const quizReopened = await quizHunt.findProject(authored.id)
    const learningReopened = await learning.findProject(learningDocument.data.id)
    expect(quizList.map((project) => project.id)).toEqual([authored.id])
    expect(learningList.map((project) => project.id)).toEqual([learningDocument.data.id])
    expect(quizReopened).not.toBeNull()
    expect(learningReopened?.document.data.id).toBe(learningDocument.data.id)
    expect(await quizHunt.findProject(learningDocument.data.id)).toBeNull()
    expect(await learning.findProject(authored.id)).toBeNull()
    expect(await quizHunt.findMediaFile(learningDocument.data.id, media.id)).toBeNull()
    expect(await learning.findMediaFile(authored.id, media.id)).toBeNull()

    const restored = quizReopened!.document.data
    expect(restored.name).toBe(savedDocument.name)
    expect(restored.pages.find((page) => page.id === questionPage.id)).toMatchObject({
      name: 'Épreuve sauvegardée',
      colorId: group.id,
    })
    expect(restored.scenarioEntries).toEqual(savedDocument.scenarioEntries)
    expect(restored.settings.groups).toEqual(savedDocument.settings.groups)
    expect(restored.settings.extraTriggerPageId).toBe(questionPage.id)
    expect(restored.medias).toEqual([media])
    expect(await quizHunt.findMediaFile(authored.id, media.id)).toMatchObject({
      id: media.id,
      name: media.name,
      mimeType: media.mimeType,
      size: media.size,
      storageKey: null,
      contentSha256: null,
    })
    expect(restored.bdcs.find((bdc) => bdc.id === questionBdcId)?.question).toEqual({ ...question, mediaId: media.id })
    expect(restored.bdcs.find((bdc) => bdc.id === sectionBdcId)?.section).toEqual(section)
    expect(restored.bdcs.find((bdc) => bdc.id === successCardId)?.card).toEqual({ ...cards.setTextField(successCard, 'title', 'Réponse trouvée'), mediaId: media.id })
  })

  it('stores one resumable game state only for Quiz Hunt projects', async () => {
    database = await openElceProjectDatabase(':memory:')
    const quizHunt = new QuizHuntSqliteProjectPersistence(database)
    const learning = new LearningSqliteProjectPersistence(database)
    const authored = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-game-state')
    const learningDocument = learningDocumentService.createInitialDocument()
    expect((await quizHunt.createProject(new QuizHuntProjectDocument(authored))).kind).toBe('created')
    expect((await learning.createProject(learningDocument)).kind).toBe('created')

    const savedRun = {
      seed: 1_234,
      state: {
        screen: 'menu',
        trialStatus: { 'trial-one': 'success' },
        basket: { red: 'trial-one' },
        timerRemainingMs: 42_000,
        timerStartedAtMs: 1_800_000_000_000,
      },
      savedAt: 1_800_000_001_000,
    } as const

    expect(await quizHunt.saveGameState(authored.id, savedRun)).toBe(true)
    expect(await quizHunt.readGameState(authored.id)).toEqual(savedRun)
    expect(await quizHunt.saveGameState(learningDocument.data.id, savedRun)).toBe(false)
    expect(await quizHunt.readGameState(learningDocument.data.id)).toBeNull()
    expect(await quizHunt.clearGameState(authored.id)).toBe(true)
    expect(await quizHunt.readGameState(authored.id)).toBeNull()
  })

  it('patches a page unit directly and matches a full replacement of the same state', async () => {
    database = await openElceProjectDatabase(':memory:')
    const persistence = new QuizHuntSqliteProjectPersistence(database)
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument('quiz-hunt-unit-patch', 'Quiz Hunt patch')
    expect((await persistence.createProject(new QuizHuntProjectDocument(initial))).kind).toBe('created')
    const access = await persistence.acquireEditAccess(initial.id, 'quiz-hunt-editor')
    if (access.kind !== 'granted') throw new Error('Quiz Hunt edit access was not granted.')

    const store = QuizHuntUnitCodec.createStore(initial)
    const commands = new QuizHuntCommandProcessor()
    commands.initialize(store)
    const page = initial.pages[0]!
    const before = await dumpQuizHuntProject(database, initial.id)
    const batch = commands.apply(store, { type: 'page.rename', pageId: page.id, name: 'Sommaire modifié' })
    expect(batch.changes.map((change) => change.key)).toEqual([`page:${page.id}`])
    expect((await persistence.patchDocument(initial.id, 0, patchOfBatches([batch]), {
      pageId: 'quiz-hunt-editor',
      grantId: access.grantId,
    })).kind).toBe('saved')
    const after = await dumpQuizHuntProject(database, initial.id)
    const changedTables = Object.keys(QUIZ_HUNT_TABLES).filter((table) => JSON.stringify(before[table]) !== JSON.stringify(after[table]))
    expect(changedTables).toEqual(['pages'])

    const replacementId = 'quiz-hunt-unit-replacement'
    const replacementDocument = documents.withProjectIdentity(store.view(), replacementId, store.view().name)
    expect((await persistence.createProject(new QuizHuntProjectDocument(replacementDocument))).kind).toBe('created')
    expect(await dumpQuizHuntProject(database, initial.id)).toEqual(await dumpQuizHuntProject(database, replacementId))
  })

  it('patches document, scenario, chapter, page, catalog, BDC and media units without replacing the document', async () => {
    database = await openElceProjectDatabase(':memory:')
    const persistence = new QuizHuntSqliteProjectPersistence(database)
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument('quiz-hunt-multi-unit-patch', 'Quiz Hunt multi-unit patch')
    expect((await persistence.createProject(new QuizHuntProjectDocument(initial))).kind).toBe('created')
    const access = await persistence.acquireEditAccess(initial.id, 'quiz-hunt-editor')
    if (access.kind !== 'granted') throw new Error('Quiz Hunt edit access was not granted.')

    const store = QuizHuntUnitCodec.createStore(initial)
    const commands = new QuizHuntCommandProcessor()
    commands.initialize(store)
    const questionBank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const questionPage = initial.pages.find((page) => page.chapterId === questionBank.id)!
    const questionBdc = initial.bdcs.find((bdc) => bdc.question !== null)!
    const group = initial.settings.groups[0]!
    const batches = [
      commands.apply(store, { type: 'chapter.rename', chapterId: questionBank.id, name: 'Épreuves auteur' }),
      commands.apply(store, { type: 'page.color.set', pageId: questionPage.id, colorId: group.id }),
      commands.apply(store, { type: 'page.create', chapterId: finalBank.id, name: questionPage.name }),
    ]
    const finalPageId = batches.at(-1)!.changes.find((change) => change.key.startsWith('page:'))!.key.slice('page:'.length)
    const finalPage = store.units.read(`page:${finalPageId}`) as QuizHuntDocument['pages'][number]
    batches.push(
      commands.apply(store, { type: 'bdc.question.update', bdcId: questionBdc.id, question: {
        ...questionBdc.question!, prompt: 'Question enregistrée par unité',
      } }),
      commands.apply(store, { type: 'bdc.question.media.attach', bdcId: questionBdc.id, media: {
        id: 'quiz-hunt-patch-media', name: 'indice.png', mimeType: 'image/png', size: 14, caption: 'Indice',
      } }),
      commands.apply(store, { type: 'settings.update', settings: { seed: 22, random: false, extraTriggerPageId: questionPage.id } }),
      commands.apply(store, { type: 'page.create', chapterId: null, name: 'Introduction au jeu' }),
      commands.apply(store, { type: 'section.create', pageId: questionPage.id, index: 0 }),
    )
    const catalog = store.units.read('catalog') as Readonly<{ pageIds: readonly string[]; bdcIds: readonly string[] }>
    batches.push(store.units.transact((transaction) => {
      transaction.write('catalog', { ...catalog, bdcIds: [...catalog.bdcIds].reverse() })
      commands.checkBatch(transaction, transaction.toBatch())
    }).batch)
    batches.push(commands.apply(store, { type: 'page.delete', pageId: finalPage.id }))

    expect((await persistence.patchDocument(initial.id, 0, patchOfBatches(batches), {
      pageId: 'quiz-hunt-editor',
      grantId: access.grantId,
    })).kind).toBe('saved')

    const replacementId = 'quiz-hunt-multi-unit-replacement'
    const replacementDocument = documents.withProjectIdentity(store.view(), replacementId, store.view().name)
    expect((await persistence.createProject(new QuizHuntProjectDocument(replacementDocument))).kind).toBe('created')
    const patched = await persistence.findProject(initial.id)
    const replaced = await persistence.findProject(replacementId)
    expect(patched).not.toBeNull()
    expect(replaced).not.toBeNull()
    expect({ ...patched!.document.data, id: replacementId }).toEqual(replaced!.document.data)
  })

  it('writes Carousel child order from the owning BDC unit', async () => {
    database = await openElceProjectDatabase(':memory:')
    const persistence = new QuizHuntSqliteProjectPersistence(database)
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument('quiz-hunt-carousel-unit', 'Quiz Hunt Carousel')
    expect((await persistence.createProject(new QuizHuntProjectDocument(initial))).kind).toBe('created')
    const access = await persistence.acquireEditAccess(initial.id, 'quiz-hunt-editor')
    if (access.kind !== 'granted') throw new Error('Quiz Hunt edit access was not granted.')

    const page = initial.pages.find((candidate) => candidate.chapterId !== null)!
    const store = QuizHuntUnitCodec.createStore(initial)
    const processor = new QuizHuntCommandProcessor()
    processor.initialize(store)
    const carouselId = 'bdc-carousel-patch'
    const firstCardId = 'bdc-carousel-card-first'
    const secondCardId = 'bdc-carousel-card-second'
    const cards = new ElceCardService()
    const carouselService = new ElceCarouselService()
    const carousel = carouselService.addCard(carouselService.createDefault(firstCardId), secondCardId)
    const batch = store.units.transact((transaction) => {
      transaction.write(`page:${page.id}`, { ...page, bdcIds: [...page.bdcIds, carouselId] })
      transaction.write(`bdc:${carouselId}`, {
        id: carouselId, type: CAROUSEL_BDC_TYPE, presetId: CAROUSEL_PRESET_ID,
        pageId: page.id, parentBdcId: null, section: null, question: null, card: null, carousel,
      })
      for (const [id, title] of [[firstCardId, 'Première vue'], [secondCardId, 'Deuxième vue']] as const) {
        transaction.write(`bdc:${id}`, {
          id, type: CARD_BDC_TYPE, presetId: CARD_PRESET_ID.TEXT_SHORT,
          pageId: null, parentBdcId: carouselId, section: null, question: null,
          card: { ...cards.createDefault(), title },
        })
      }
      processor.checkBatch(transaction, transaction.toBatch())
    }).batch
    expect((await persistence.patchDocument(initial.id, 0, patchOfBatches([batch]), {
      pageId: 'quiz-hunt-editor',
      grantId: access.grantId,
    })).kind).toBe('saved')

    const stored = await persistence.findProject(initial.id)
    expect(stored?.document.data.bdcs.find((bdc) => bdc.id === carouselId)?.carousel?.cards.map((entry) => entry.bdcId))
      .toEqual([firstCardId, secondCardId])
    expect(stored?.document.data.bdcs.filter((bdc) => bdc.parentBdcId === carouselId).map((bdc) => bdc.id))
      .toEqual([firstCardId, secondCardId])
  })
})

/** Reads every relational row owned by a Quiz Hunt project, excluding its identity and revision. */
async function dumpQuizHuntProject(database: SqliteDatabase, projectId: string): Promise<Record<string, readonly unknown[]>> {
  const dump: Record<string, readonly unknown[]> = {}
  for (const [table, order] of Object.entries(QUIZ_HUNT_TABLES)) {
    const result = await database.exec(rawSql(`SELECT * FROM ${table} WHERE project_id = ? ORDER BY ${order}`, [projectId])) as DataManipulationResult
    dump[table] = (result.rows ?? []).map((row) => Object.fromEntries(
      Object.entries(row).filter(([column]) => !TRANSIENT_COLUMNS.has(column)),
    ))
  }
  const project = await database.exec(rawSql('SELECT name, appearance_json FROM projects WHERE project_id = ?', [projectId])) as DataManipulationResult
  dump.projects = project.rows ?? []
  return dump
}

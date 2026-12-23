import { describe, expect, it, vi } from 'vitest'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'
import { QuizHuntCommandProcessor } from './quiz-hunt-command-processor'
import { QuizHuntUnitCodec } from '../units/quiz-hunt-unit-codec'
import { CARD_PRESET_ID } from '../../../resources/bdcs/card/card-config'

describe('Quiz Hunt commands on units', () => {
  it('renames one page without assembling the document and reads and writes one unit', () => {
    const document = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-command-units', 'Units')
    const store = QuizHuntUnitCodec.createStore(document)
    const commands = new QuizHuntCommandProcessor()
    commands.initialize(store)
    const page = document.pages[0]!
    const before = store.units.counters
    const view = vi.spyOn(store, 'view')

    const batch = commands.apply(store, { type: 'page.rename', pageId: page.id, name: 'Sommaire revu' })

    expect(batch.changes.map((change) => change.key)).toEqual([`page:${page.id}`])
    expect(store.units.counters.unitsRead - before.unitsRead).toBe(1)
    expect(store.units.counters.unitsWritten - before.unitsWritten).toBe(1)
    expect(view).not.toHaveBeenCalled()
  })

  it('keeps command batches to their owned page, scenario, chapter, BDC, catalog and document units', () => {
    const document = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-command-batches', 'Batches')
    const store = QuizHuntUnitCodec.createStore(document)
    const commands = new QuizHuntCommandProcessor()
    commands.initialize(store)
    const page = document.pages[0]!
    const questionPage = document.pages.find((candidate) => candidate.chapterId !== null)!
    const questionBdc = document.bdcs.find((bdc) => bdc.question !== null)!
    const chapter = document.chapters.find((candidate) => candidate.type === 'questions')!
    const group = document.settings.groups[0]!

    expectKeys(commands.apply(store, { type: 'document.rename', name: 'Renommé' }), ['document'])
    expectKeys(commands.apply(store, { type: 'chapter.rename', chapterId: chapter.id, name: 'Épreuves' }), [`chapter:${chapter.id}`])
    expectKeys(commands.apply(store, { type: 'page.rename', pageId: page.id, name: 'Sommaire auteur' }), [`page:${page.id}`])
    const createdPage = commands.apply(store, { type: 'page.create', chapterId: chapter.id, name: 'Question ajoutée' })
    expectKeys(createdPage, [/^page:page-/, `scenario:${chapter.id}`, /^bdc:bdc-/])
    const createdPageId = createdPage.changes.find((change) => change.key.startsWith('page:'))!.key.slice('page:'.length)
    expectKeys(commands.apply(store, { type: 'page.color.set', pageId: page.id, colorId: group.id }), [`page:${page.id}`])
    expectKeys(commands.apply(store, { type: 'page.mandatory.set', pageId: page.id, mandatory: true }), [`page:${page.id}`])
    expectKeys(commands.apply(store, { type: 'group.set', group: { ...group, name: 'Rouge modifié' } }), ['document'])
    expectKeys(commands.apply(store, { type: 'settings.update', settings: { seed: 12 } }), ['document'])
    expectKeys(commands.apply(store, { type: 'section.create', pageId: page.id, index: 0 }), [
      `page:${page.id}`, /^bdc:bdc-/,
    ])
    const sectionBdcId = store.units.keysOfKind('bdc')
      .map((key) => key.slice('bdc:'.length))
      .find((bdcId) => store.units.read(`bdc:${bdcId}`) && (store.units.read(`bdc:${bdcId}`) as { type: string }).type === 'section')!
    const section = store.units.read(`bdc:${sectionBdcId}`) as QuizHuntDocument['bdcs'][number]
    expectKeys(commands.apply(store, {
      type: 'section.update', bdcId: sectionBdcId, section: { ...section.section!, title: 'Section' },
    }), [`bdc:${sectionBdcId}`])
    expectKeys(commands.apply(store, { type: 'bdc.move', bdcId: sectionBdcId, pageId: page.id, index: 1 }), [`page:${page.id}`])
    expectKeys(commands.apply(store, { type: 'section.delete', bdcId: sectionBdcId }), [`page:${page.id}`, `bdc:${sectionBdcId}`])
    expectKeys(commands.apply(store, { type: 'bdc.question.update', bdcId: questionBdc.id, question: { ...questionBdc.question!, prompt: 'Nouvelle question' } }), [`bdc:${questionBdc.id}`])
    expectKeys(commands.apply(store, { type: 'bdc.question.media.set', bdcId: questionBdc.id, mediaId: null }), [`bdc:${questionBdc.id}`])
    expectKeys(commands.apply(store, { type: 'bdc.question.media.attach', bdcId: questionBdc.id, media: testMedia('media-question') }), [
      `media:media-question`, `bdc:${questionBdc.id}`,
    ])
    expectKeys(commands.apply(store, { type: 'bdc.card.update', bdcId: document.settings.successCardBdcId, card: {
      ...document.bdcs.find((bdc) => bdc.id === document.settings.successCardBdcId)!.card!, title: 'Bravo modifié',
    } }), [`bdc:${document.settings.successCardBdcId}`])
    expectKeys(commands.apply(store, {
      type: 'bdc.card.layout.set', bdcId: document.settings.successCardBdcId, layoutId: CARD_PRESET_ID.TEXT_IMAGE,
    }), [`bdc:${document.settings.successCardBdcId}`])
    expectKeys(commands.apply(store, { type: 'bdc.card.media.set', bdcId: document.settings.successCardBdcId, mediaId: null }), [
      `bdc:${document.settings.successCardBdcId}`,
    ])
    expectKeys(commands.apply(store, {
      type: 'bdc.card.media.attach', bdcId: document.settings.successCardBdcId, media: testMedia('media-card'),
    }), [`media:media-card`, `bdc:${document.settings.successCardBdcId}`])
    const extraQuestionId = 'bdc-extra-question'
    const currentQuestionPage = store.units.read(`page:${questionPage.id}`) as QuizHuntDocument['pages'][number]
    store.units.transact((transaction) => {
      transaction.write(`bdc:${extraQuestionId}`, { ...questionBdc, id: extraQuestionId, question: questionBdc.question! })
      transaction.write(`page:${questionPage.id}`, { ...currentQuestionPage, bdcIds: [...currentQuestionPage.bdcIds, extraQuestionId] })
    })
    expectKeys(commands.apply(store, { type: 'bdc.question.delete', bdcId: extraQuestionId }), [
      `page:${questionPage.id}`, `bdc:${extraQuestionId}`,
    ])
    const deletePageBatch = commands.apply(store, { type: 'page.delete', pageId: createdPageId })
    expectKeys(deletePageBatch, [`page:${createdPageId}`, `scenario:${chapter.id}`, /^bdc:bdc-/])
    expectKeys(commands.apply(store, { type: 'page.delete', pageId: questionPage.id }), [
      `page:${questionPage.id}`, `scenario:${chapter.id}`, `bdc:${questionBdc.id}`,
    ])
  })

  it('uses color and title indexes to update only the affected question and finale pages', () => {
    const initial = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-color-index', 'Colors')
    const group = initial.settings.groups[0]!
    const questionBank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const document = {
      ...initial,
      pages: [...initial.pages, {
        id: 'page-matching-final', name: 'Question 1', type: 'flux' as const, chapterId: finalBank.id,
        bdcIds: [], colorId: null, mandatory: false,
      }],
      chapters: initial.chapters.map((chapter) => chapter.id === finalBank.id
        ? { ...chapter, pageIds: ['page-matching-final'] }
        : chapter),
    }
    const store = QuizHuntUnitCodec.createStore(document)
    const commands = new QuizHuntCommandProcessor()
    commands.initialize(store)
    const questionPage = document.pages.find((page) => page.chapterId === questionBank.id)!

    const batch = commands.apply(store, { type: 'page.color.set', pageId: questionPage.id, colorId: group.id })

    expect(batch.changes.map((change) => change.key)).toEqual([`page:${questionPage.id}`, 'page:page-matching-final'])
    expect((store.units.read('page:page-matching-final') as QuizHuntDocument['pages'][number]).colorId).toBe(group.id)
  })

  it('clears an invalid extra trigger and leaves unreferenced media and unrelated BDCs untouched', () => {
    const initial = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-trigger-index', 'Trigger')
    const group = initial.settings.groups[0]!
    const questionPage = initial.pages.find((page) => page.chapterId !== null)!
    const questionBdc = initial.bdcs.find((bdc) => bdc.question !== null)!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const finalPageId = 'page-trigger-final'
    const document: QuizHuntDocument = {
      ...initial,
      pages: initial.pages.map((page) => page.id === questionPage.id ? { ...page, colorId: group.id } : page)
        .concat({ id: finalPageId, name: 'Question 1', type: 'flux', chapterId: finalBank.id, bdcIds: [], colorId: group.id, mandatory: false }),
      chapters: initial.chapters.map((chapter) => chapter.id === finalBank.id ? { ...chapter, pageIds: [finalPageId] } : chapter),
      settings: { ...initial.settings, extraTriggerPageId: questionPage.id },
      medias: [testMedia('media-keep'), testMedia('media-remove')],
      bdcs: initial.bdcs.map((bdc) => bdc.id === questionBdc.id
        ? { ...bdc, question: { ...bdc.question!, mediaId: 'media-remove' } }
        : bdc),
    }
    const store = QuizHuntUnitCodec.createStore(document)
    const commands = new QuizHuntCommandProcessor()
    commands.initialize(store)

    const mandatoryBatch = commands.apply(store, { type: 'page.mandatory.set', pageId: questionPage.id, mandatory: true })
    expectKeys(mandatoryBatch, [`page:${questionPage.id}`])
    const groupBatch = commands.apply(store, { type: 'group.delete', colorId: group.id })
    expectKeys(groupBatch, [`page:${questionPage.id}`, `page:${finalPageId}`, 'document'])
    expect((store.units.read('document') as { settings: QuizHuntDocument['settings'] }).settings.extraTriggerPageId).toBeNull()
    const merge = commands.mergeMedia(store, 'media-keep', ['media-remove'])
    expect(merge?.changes.map((change) => change.key)).toEqual([`bdc:${questionBdc.id}`, 'media:media-remove'])
    expect(store.units.read(`bdc:${questionBdc.id}`)).toMatchObject({ question: { mediaId: 'media-keep' } })
  })

  it('clears a mandatory trigger after four earlier mandatory questions fill its color slots', () => {
    const initial = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-trigger-order', 'Trigger order')
    const group = initial.settings.groups[0]!
    const questionBank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const questionTemplate = initial.pages.find((page) => page.chapterId === questionBank.id)!
    const bdcTemplate = initial.bdcs.find((bdc) => bdc.question !== null)!
    const extraQuestions = Array.from({ length: 5 }, (_unused, index) => ({
      ...questionTemplate,
      id: `page-trigger-${index}`,
      name: `Question ${index + 2}`,
      colorId: group.id,
      mandatory: false,
      bdcIds: [`bdc-trigger-${index}`],
    }))
    const finalPageId = 'page-trigger-order-final'
    const document: QuizHuntDocument = {
      ...initial,
      pages: [
        ...initial.pages.map((page) => page.id === questionTemplate.id ? { ...page, colorId: group.id } : page),
        ...extraQuestions.map((page) => ({ ...page, colorId: group.id })),
        { id: finalPageId, name: questionTemplate.name, type: 'flux', chapterId: finalBank.id, bdcIds: [], colorId: group.id, mandatory: false },
      ],
      bdcs: [...initial.bdcs, ...extraQuestions.map((page, index) => ({
        ...bdcTemplate, id: `bdc-trigger-${index}`, pageId: page.id,
      }))],
      chapters: initial.chapters.map((chapter) => chapter.id === questionBank.id
        ? { ...chapter, pageIds: [...chapter.pageIds, ...extraQuestions.map((page) => page.id)] }
        : chapter.id === finalBank.id ? { ...chapter, pageIds: [finalPageId] } : chapter),
      settings: { ...initial.settings, extraTriggerPageId: extraQuestions.at(-1)!.id },
    }
    const store = QuizHuntUnitCodec.createStore(document)
    const commands = new QuizHuntCommandProcessor()
    commands.initialize(store)

    for (const page of extraQuestions.slice(0, 3)) {
      commands.apply(store, { type: 'page.mandatory.set', pageId: page.id, mandatory: true })
    }
    const fourthMandatory = commands.apply(store, {
      type: 'page.mandatory.set', pageId: extraQuestions[3]!.id, mandatory: true,
    })

    expectKeys(fourthMandatory, [`page:${extraQuestions[3]!.id}`, 'document'])
    expect((store.units.read('document') as { settings: QuizHuntDocument['settings'] }).settings.extraTriggerPageId).toBeNull()
  })

  it('keeps a page edit at one unit read and write on a 1500-page document', () => {
    const document = createLargeQuizHuntDocument(1500)
    const store = QuizHuntUnitCodec.createStore(document)
    const commands = new QuizHuntCommandProcessor()
    commands.initialize(store)
    const page = document.pages.at(-1)!
    const before = store.units.counters

    const batch = commands.apply(store, { type: 'page.rename', pageId: page.id, name: '1500' })

    expectKeys(batch, [`page:${page.id}`])
    expect(store.units.counters.unitsRead - before.unitsRead).toBe(1)
    expect(store.units.counters.unitsWritten - before.unitsWritten).toBe(1)
  })
})

/** Compares a direct command batch with its exact expected unit keys. */
function expectKeys(batch: Readonly<{ changes: readonly Readonly<{ key: string }>[] }>, keys: readonly (string | RegExp)[]): void {
  const actual = batch.changes.map((change) => change.key)
  expect(actual).toHaveLength(keys.length)
  keys.forEach((key) => {
    if (key instanceof RegExp) expect(actual.some((candidate) => key.test(candidate))).toBe(true)
    else expect(actual).toContain(key)
  })
}

/** Creates metadata used to exercise direct media attachment and merge commands. */
function testMedia(id: string) {
  return { id, name: `${id}.png`, mimeType: 'image/png', size: 12, caption: '' }
}

/** Extends the standard project with valid Question pages for command cost measurements. */
function createLargeQuizHuntDocument(pageCount: number): QuizHuntDocument {
  const initial = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-large', 'Large')
  const chapter = initial.chapters.find((candidate) => candidate.type === 'questions')!
  const template = initial.pages.find((page) => page.chapterId === chapter.id)!
  const questionBdc = initial.bdcs.find((bdc) => bdc.question !== null)!
  const pages = Array.from({ length: pageCount }, (_unused, index) => ({
    ...template,
    id: `page-large-${index}`,
    name: `Question ${index}`,
    bdcIds: [`bdc-large-${index}`],
  }))
  const bdcs = pages.map((page, index) => ({ ...questionBdc, id: `bdc-large-${index}`, pageId: page.id }))
  return {
    ...initial,
    pages: [...initial.pages, ...pages],
    bdcs: [...initial.bdcs, ...bdcs],
    chapters: initial.chapters.map((candidate) => candidate.id === chapter.id
      ? { ...candidate, pageIds: [...candidate.pageIds, ...pages.map((page) => page.id)] }
      : candidate),
  }
}

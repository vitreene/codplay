import { unitReaderOf } from '../integration/fixtures/learning-unit-test-utils'
import { describe, expect, it } from 'vitest'
import { buildLargeLearningDocument } from '../bench/large-document-generator'
import { learningDocumentCommandService } from '../commands/learning-command-composition'
import { learningDocumentService } from '../document/learning-document-service'
import { createChapterCommand, createDefaultPageCommand } from '../integration/fixtures/learning-command-fixture'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { LearningUnitCodec } from './learning-unit-codec'

const smallShape = { chapters: 3, pagesPerChapter: 4, wordsPerSection: 5 }

describe('Learning units', () => {
  it('rebuilds the exact document from the units it was filled with', () => {
    const document = buildLargeLearningDocument(smallShape)
    const store = LearningUnitCodec.createStore(document)
    expect(store.view().data).toEqual(document.data)
  })

  it('keeps the same view until a transaction changes a unit', () => {
    const store = LearningUnitCodec.createStore(buildLargeLearningDocument(smallShape))
    const first = store.view()
    expect(store.view()).toBe(first)
    const chapters = first.data.chapters
    store.units.transact((transaction) => transaction.write('document', { ...(transaction.read('document') as object), name: 'Autre' }))
    expect(store.view()).not.toBe(first)
    expect(store.view().data.chapters.every((chapter, index) => chapter === chapters[index])).toBe(true)
  })

  it('writes only the unit a Section update changed, however large the document is', () => {
    const document = buildLargeLearningDocument(smallShape)
    const store = LearningUnitCodec.createStore(document)
    const target = document.bdcs.find((bdc) => bdc.type === 'section')
    if (target === undefined) throw new Error('Section attendue')
    const batch = learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.section.update',
      bdcId: target.id,
      title: 'Titre modifié',
      markup: '<p>x</p>',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] },
    })
    expect(batch.changes.map((change) => change.key)).toEqual([`bdc:${target.id}`])
    expect(store.view().bdcs.find((bdc) => bdc.id === target.id)?.section?.title).toBe('Titre modifié')
  })

  it('records the units a created chapter and page are made of', () => {
    const document = learningDocumentService.createInitialDocument()
    const store = LearningUnitCodec.createStore(document)
    const chapterCommand = createChapterCommand(unitReaderOf(document), 'Chapitre')
    const chapterBatch = learningDocumentCommandService.applyToStore(store, chapterCommand)
    const pageCommand = createDefaultPageCommand(store.units, { kind: PAGE_LOCATION.CHAPTER, chapterId: chapterCommand.chapterId }, 'Page')
    expect(chapterBatch.changes.map((change) => change.key)).toEqual(expect.arrayContaining([
      `chapter:${chapterCommand.chapterId}`, `scenario:${chapterCommand.chapterId}`, 'scenario:root',
    ]))
    const pageKeys = learningDocumentCommandService.applyToStore(store, pageCommand).changes.map((change) => change.key)
    expect(pageKeys).toContain(`page:${pageCommand.pageId}`)
    expect(pageKeys).toContain(`bdc:${pageCommand.bdcId}`)
    expect(pageKeys).toContain(`scenario:${chapterCommand.chapterId}`)
    expect(store.view().pages.some((page) => page.id === pageCommand.pageId)).toBe(true)
  })

  it('goes back and forth between two documents by reverting and replaying a batch', () => {
    const document = buildLargeLearningDocument(smallShape)
    const store = LearningUnitCodec.createStore(document)
    const batch = learningDocumentCommandService.applyToStore(store, createChapterCommand(unitReaderOf(document), 'Autre'))
    const updated = store.view().data
    store.revert(batch)
    expect(store.view().data).toEqual(document.data)
    store.replay(batch)
    expect(store.view().data).toEqual(updated)
  })
})

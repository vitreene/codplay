import { describe, expect, it } from 'vitest'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import { QuizHuntCommandProcessor } from '../commands/quiz-hunt-command-processor'
import { QuizHuntUnitCodec } from './quiz-hunt-unit-codec'

describe('Quiz Hunt unit codec', () => {
  it('round-trips the document through chapter, scenario, catalog and content units', () => {
    const document = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-units', 'Units')
    const store = QuizHuntUnitCodec.createStore(document)

    expect(store.view()).toEqual(document)
    expect(store.units.keysOfKind('scenario')).toEqual([
      'scenario:root',
      ...document.chapters.map((chapter) => `scenario:${chapter.id}`),
    ])
  })

  it('renames a page by reading and writing only that page unit', () => {
    const document = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-page-unit', 'Page unit')
    const store = QuizHuntUnitCodec.createStore(document)
    const page = document.pages[0]!
    const commands = new QuizHuntCommandProcessor()
    const before = store.units.counters

    const batch = commands.apply(store, { type: 'page.rename', pageId: page.id, name: 'Sommaire modifié' })

    expect(batch.changes.map((change) => change.key)).toEqual([`page:${page.id}`])
    expect(store.units.counters.unitsRead - before.unitsRead).toBe(1)
    expect(store.units.counters.unitsWritten - before.unitsWritten).toBe(1)
    expect(store.view().pages[0]?.name).toBe('Sommaire modifié')
  })

  it('rebases BDC media references and drops removed duplicate media units', () => {
    const document = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-media-unit', 'Media unit')
    const codec = new QuizHuntUnitCodec()
    const questionBdc = document.bdcs.find((bdc) => bdc.question !== null)!
    const updatedBdc = { ...questionBdc, question: { ...questionBdc.question!, mediaId: 'duplicate-media' } }
    const batch = codec.rebaseMediaMerge({ changes: [
      { key: `bdc:${questionBdc.id}`, before: questionBdc, after: updatedBdc },
      { key: 'media:duplicate-media', before: { id: 'duplicate-media' }, after: undefined },
    ] }, 'canonical-media', ['duplicate-media'])

    expect(batch.changes).toEqual([{
      key: `bdc:${questionBdc.id}`,
      before: questionBdc,
      after: { ...questionBdc, question: { ...questionBdc.question!, mediaId: 'canonical-media' } },
    }])
  })

  it('reports media unit ids created by a batch', () => {
    const codec = new QuizHuntUnitCodec()

    expect(codec.createdMediaIds({ changes: [
      { key: 'media:media-new', before: undefined, after: { id: 'media-new' } },
      { key: 'bdc:bdc-existing', before: {}, after: {} },
    ] })).toEqual(['media-new'])
  })
})

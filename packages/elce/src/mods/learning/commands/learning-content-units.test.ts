import { describe, expect, it } from 'vitest'
import { buildLargeLearningDocument } from '../bench/large-document-generator'
import { learningDocumentService } from '../document/learning-document-service'
import { learningDocumentCommandService } from './learning-command-composition'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { BDC_LOCATION } from '../../../core/document/content-location'
import { BDC_TYPE, DEFAULT_PRESET_ID } from '../learning-definition'

/** Creates a store holding a Question on the first page, on a document with the given number of pages per chapter. */
function questionStore(pagesPerChapter: number) {
  const store = LearningUnitCodec.createStore(buildLargeLearningDocument({ chapters: 3, pagesPerChapter, wordsPerSection: 5 }))
  const pageId = store.view().pages[0]!.id
  learningDocumentCommandService.applyToStore(store, {
    type: 'bdc.create', bdcId: 'bdc-question', bdcType: BDC_TYPE.QUESTION, presetId: DEFAULT_PRESET_ID.QUESTION,
    placement: { kind: BDC_LOCATION.PAGE, pageId },
  })
  return store
}

describe('content commands on units', () => {
  it('updates a Question by writing its unit alone, reading as many units on a large document as on a small one', () => {
    const run = (pages: number) => {
      const store = questionStore(pages)
      const question = store.view().bdcs.find((bdc) => bdc.id === 'bdc-question')!.question!
      const before = store.units.counters
      const batch = learningDocumentCommandService.applyToStore(store, { type: 'bdc.question.update', bdcId: 'bdc-question', question: { ...question, prompt: 'Autre ?' } as typeof question })
      return { keys: batch.changes.map((change) => change.key), read: store.units.counters.unitsRead - before.unitsRead }
    }
    const small = run(2)
    const large = run(40)
    expect(large.keys).toEqual(['bdc:bdc-question'])
    expect(large.read).toBe(small.read)
  })

  it('refuses a Question update on a BDC that is not a Question and leaves the store untouched', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    const revision = store.units.currentRevision
    expect(() => learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.question.update', bdcId: 'bdc-section-1', question: questionStore(1).view().bdcs.find((bdc) => bdc.id === 'bdc-question')!.question!,
    })).toThrow('n’est pas une Question')
    expect(store.units.currentRevision).toBe(revision)
  })

  it('refuses a layout the Card does not support', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.create', bdcId: 'bdc-card', bdcType: BDC_TYPE.CARD, presetId: DEFAULT_PRESET_ID.TEXT_IMAGE, placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    })
    expect(() => learningDocumentCommandService.applyToStore(store, { type: 'bdc.card.layout.set', bdcId: 'bdc-card', layoutId: 'inconnu' as never })).toThrow('Layout de carte inconnu')
  })
})

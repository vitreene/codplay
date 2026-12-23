import { describe, expect, it } from 'vitest'
import { buildLargeLearningDocument } from '../bench/large-document-generator'
import { learningDocumentService } from '../document/learning-document-service'
import { learningDocumentCommandService } from './learning-command-composition'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import type { LearningDocumentCommand } from './learning-document-command-types'
import { BDC_LOCATION } from '../../../core/document/content-location'
import { BDC_TYPE, DEFAULT_PRESET_ID } from '../learning-definition'
import { PAGE_LOCATION } from '../organization/learning-page-placement'

type LargeDocument = ReturnType<typeof buildLargeLearningDocument>

/** Runs a command built from the document on a store and reports the units it read and changed. */
function measure(pagesPerChapter: number, commandOf: (document: LargeDocument) => LearningDocumentCommand) {
  const document = buildLargeLearningDocument({ chapters: 3, pagesPerChapter, wordsPerSection: 5 })
  const store = LearningUnitCodec.createStore(document)
  const before = store.units.counters
  const batch = learningDocumentCommandService.applyToStore(store, commandOf(document))
  return {
    document,
    store,
    keys: batch.changes.map((change) => change.key).sort(),
    read: store.units.counters.unitsRead - before.unitsRead,
  }
}

const createQuestion = (document: LargeDocument): LearningDocumentCommand => ({
  type: 'bdc.create',
  bdcId: 'bdc-new-question',
  bdcType: BDC_TYPE.QUESTION,
  presetId: DEFAULT_PRESET_ID.QUESTION,
  placement: { kind: BDC_LOCATION.PAGE, pageId: document.pages[0]!.id },
})

describe('BDC commands on units', () => {
  it('creates a BDC by writing it and its page, reading as much on a large document as on a small one', () => {
    const small = measure(2, createQuestion)
    const large = measure(40, createQuestion)
    expect(large.keys).toEqual(['bdc:bdc-new-question', `page:${large.document.pages[0]!.id}`].sort())
    expect(large.read).toBe(small.read)
    expect(large.store.view().bdcs.some((bdc) => bdc.id === 'bdc-new-question')).toBe(true)
  })

  it('moves a BDC to another page by writing the BDC and the two pages', () => {
    const run = (pages: number) => measure(pages, (document) => ({
      type: 'bdc.move',
      bdcId: document.pages[0]!.bdcIds[0]!,
      placement: { kind: BDC_LOCATION.PAGE, pageId: document.pages[1]!.id, index: 0 },
    }))
    const small = run(2)
    const large = run(40)
    const [source, target] = [large.document.pages[0]!, large.document.pages[1]!]
    expect(large.keys).toEqual([`bdc:${source.bdcIds[0]}`, `page:${source.id}`, `page:${target.id}`].sort())
    expect(large.read).toBe(small.read)
  })

  it('sends a BDC to the catalog and deletes it from there, refusing a BDC a page still uses', () => {
    const { store, document } = measure(2, (doc) => ({ type: 'bdc.remove', bdcId: doc.pages[0]!.bdcIds[0]! }))
    const bdcId = document.pages[0]!.bdcIds[0]!
    expect(store.view().data.catalogBdcIds).toEqual([bdcId])
    const other = document.pages[1]!.bdcIds[0]!
    expect(() => learningDocumentCommandService.applyToStore(store, { type: 'bdc.delete', bdcId: other })).toThrow('utilisé par une page')
    const batch = learningDocumentCommandService.applyToStore(store, { type: 'bdc.delete', bdcId })
    expect(batch.changes.map((change) => change.key).sort()).toEqual([`bdc:${bdcId}`, 'catalog'])
  })

  it('creates a page with its first BDC by writing the page, the BDC and the list that holds the page', () => {
    const run = (pages: number) => measure(pages, (document) => ({
      type: 'page.create',
      pageId: 'page-new',
      bdcId: 'bdc-new',
      name: 'Nouvelle page',
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: document.chapters[1]!.id },
    }))
    const small = run(2)
    const large = run(40)
    const chapter = large.document.chapters[1]!
    expect(large.keys).toEqual(['bdc:bdc-new', `chapter:${chapter.id}`, 'page:page-new', `scenario:${chapter.id}`].sort())
    expect(large.read).toBe(small.read)
  })

  it('names a page without a name from the existing pages', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    learningDocumentCommandService.applyToStore(store, {
      type: 'page.create', pageId: 'page-b', bdcId: 'bdc-b', placement: { kind: PAGE_LOCATION.SCENARIO },
    })
    expect(store.view().pages.map((page) => page.name)).toEqual(['Page A', 'Page B'])
  })

  it('creates a Carousel with its first Card, then deletes the Card only while another remains', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.create',
      bdcId: 'bdc-carousel',
      bdcType: BDC_TYPE.CAROUSEL,
      presetId: DEFAULT_PRESET_ID.CAROUSEL,
      initialCardBdcId: 'bdc-card-1',
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    })
    expect(store.view().bdcs.find((bdc) => bdc.id === 'bdc-carousel')!.carousel!.cards.map((entry) => entry.bdcId)).toEqual(['bdc-card-1'])
    expect(() => learningDocumentCommandService.applyToStore(store, { type: 'bdc.card.delete', bdcId: 'bdc-card-1' }))
      .toThrow('Un Carousel doit conserver au moins une carte.')
    learningDocumentCommandService.applyToStore(store, { type: 'bdc.carousel.delete', bdcId: 'bdc-carousel' })
    expect(store.view().bdcs.map((bdc) => bdc.id)).toEqual(['bdc-section-1'])
  })

  it('refuses a BDC identifier already in use and leaves the page untouched', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.create', bdcId: 'bdc-question', bdcType: BDC_TYPE.QUESTION, presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    })
    expect(() => learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.create', bdcId: 'bdc-question', bdcType: BDC_TYPE.QUESTION, presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    })).toThrow('Bdc déjà présent : bdc-question')
    expect(store.view().pages[0]!.bdcIds).toEqual(['bdc-section-1', 'bdc-question'])
  })
})

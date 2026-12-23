import { describe, expect, it } from 'vitest'
import { buildLargeLearningDocument } from '../bench/large-document-generator'
import { learningDocumentService } from '../document/learning-document-service'
import { applyDocumentCommand } from '../integration/fixtures/learning-command-fixture'
import { learningDocumentCommandService } from './learning-command-composition'
import { LearningUnitCodec } from '../units/learning-unit-codec'

const textContent = (text: string) => ({ type: 'doc' as const, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

/** Counts what one Section update reads, writes and checks on a document of the given shape. */
function measureSectionUpdate(shape: { chapters: number; pagesPerChapter: number }) {
  const document = buildLargeLearningDocument({ ...shape, wordsPerSection: 5 })
  const store = LearningUnitCodec.createStore(document)
  const target = document.bdcs.find((bdc) => bdc.type === 'section' && bdc.pageId !== null)!
  const before = store.units.counters
  const batch = learningDocumentCommandService.applyToStore(store, {
    type: 'bdc.section.update', bdcId: target.id, title: 'Titre', markup: '<p>x</p>', content: textContent('x'),
  })
  const after = store.units.counters
  return {
    keys: batch.changes.map((change) => change.key),
    targetKey: `bdc:${target.id}`,
    read: after.unitsRead - before.unitsRead,
    written: after.unitsWritten - before.unitsWritten,
  }
}

describe('Section commands on units', () => {
  it('reads and writes the same few units on a small and on a large document', () => {
    const small = measureSectionUpdate({ chapters: 1, pagesPerChapter: 2 })
    const large = measureSectionUpdate({ chapters: 12, pagesPerChapter: 20 })
    expect(small.keys).toEqual([small.targetKey])
    expect(large.keys).toEqual([large.targetKey])
    expect(large.written).toBe(1)
    expect(large.read).toBe(small.read)
    expect(large.read).toBeLessThanOrEqual(8)
  })

  it('deletes an anchored BDC when its anchor leaves the text, touching only the Section and that BDC', () => {
    const initial = learningDocumentService.createInitialDocument()
    const anchored = applyDocumentCommand(initial, {
      type: 'bdc.anchor.create',
      sectionBdcId: 'bdc-section-1',
      pageId: 'page-a',
      bdcId: 'bdc-image-1',
      presetId: 'photo-basic',
      media: { id: 'media-image-1', name: 'image.png', mimeType: 'image/png', size: 10, caption: '' },
      partId: 'page-a:bdc-image-1:anchor',
      markup: '<p id="section-text-1"><span data-bdc-id="bdc-image-1"></span></p>',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'elceAnchor', attrs: { bdcId: 'bdc-image-1', partId: 'page-a:bdc-image-1:anchor' } }] }] },
    })
    const store = LearningUnitCodec.createStore(anchored)
    const batch = learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.section.update', bdcId: 'bdc-section-1', title: 'Titre', markup: '<p>Plus rien</p>', content: textContent('Plus rien'),
    })
    expect(batch.changes.map((change) => change.key).sort()).toEqual(['bdc:bdc-image-1', 'bdc:bdc-section-1'])
    expect(store.view().bdcs.some((bdc) => bdc.id === 'bdc-image-1')).toBe(false)
    expect(store.view().medias.map((media) => media.id)).toEqual(['media-image-1'])
  })

  it('refuses an anchor to a BDC the Section does not own and leaves the store untouched', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    const version = store.units.version('bdc:bdc-section-1')
    expect(() => learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Titre',
      markup: '<p></p>',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'elceAnchor', attrs: { bdcId: 'absent', partId: 'p' } }] }] },
    })).toThrow('Bdc inconnu : absent')
    expect(store.units.version('bdc:bdc-section-1')).toBe(version)
  })

  it('refuses a Section text that names a profile property the profile does not define', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    expect(() => learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Bonjour {{profile:prenom}}',
      markup: '<p></p>',
      content: textContent(''),
    })).toThrow('Référence à une propriété de profil introuvable : prenom')
    expect(store.view().bdcs[0]?.section?.title).toBe('')
  })
})

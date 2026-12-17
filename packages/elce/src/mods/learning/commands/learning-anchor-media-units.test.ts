import { describe, expect, it } from 'vitest'
import { learningDocumentService } from '../document/learning-document-service'
import { learningDocumentCommandService } from './learning-command-composition'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { BDC_LOCATION } from '../../../core/document/content-location'
import { BDC_TYPE, DEFAULT_PRESET_ID } from '../learning-definition'

const image = (id: string) => ({ id, name: `${id}.png`, mimeType: 'image/png', size: 10, caption: '' })
const anchorContent = (bdcId: string | null) => ({
  type: 'doc' as const,
  content: [{ type: 'paragraph', content: bdcId === null ? [] : [{ type: 'elceAnchor', attrs: { bdcId, partId: `page-a:${bdcId}:anchor` } }] }],
})
const anchorMarkup = (bdcId: string | null) => bdcId === null ? '<p id="section-text-1"></p>' : `<p id="section-text-1"><span data-bdc-id="${bdcId}"></span></p>`

/** Builds a store whose Section anchors one Photo Card with its image. */
function anchoredStore() {
  const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
  const batch = learningDocumentCommandService.applyToStore(store, {
    type: 'bdc.anchor.create',
    sectionBdcId: 'bdc-section-1',
    pageId: 'page-a',
    bdcId: 'bdc-image-1',
    presetId: DEFAULT_PRESET_ID.PHOTO,
    media: image('media-image-1'),
    partId: 'page-a:bdc-image-1:anchor',
    markup: anchorMarkup('bdc-image-1'),
    content: anchorContent('bdc-image-1'),
  })
  return { store, batch }
}

describe('anchor commands on units', () => {
  it('creates an anchored Card by writing the Card, its media and the Section', () => {
    const { store, batch } = anchoredStore()
    expect(batch.changes.map((change) => change.key).sort()).toEqual(['bdc:bdc-image-1', 'bdc:bdc-section-1', 'media:media-image-1'])
    expect(store.view().bdcs.find((bdc) => bdc.id === 'bdc-image-1')!.parentBdcId).toBe('bdc-section-1')
  })

  it('returns the anchored Card to the catalog and attaches it again', () => {
    const { store } = anchoredStore()
    learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.anchor.return', sectionBdcId: 'bdc-section-1', anchorBdcId: 'bdc-image-1', markup: anchorMarkup(null), content: anchorContent(null),
    })
    expect(store.view().data.catalogBdcIds).toEqual(['bdc-image-1'])
    learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.anchor.attach', sectionBdcId: 'bdc-section-1', pageId: 'page-a', bdcId: 'bdc-image-1',
      markup: anchorMarkup('bdc-image-1'), content: anchorContent('bdc-image-1'),
    })
    expect(store.view().data.catalogBdcIds).toEqual([])
    expect(store.view().bdcs.find((bdc) => bdc.id === 'bdc-image-1')!.parentBdcId).toBe('bdc-section-1')
  })

  it('removes an anchor with its Card but keeps the media record', () => {
    const { store } = anchoredStore()
    learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.anchor.remove', sectionBdcId: 'bdc-section-1', anchorBdcId: 'bdc-image-1', markup: anchorMarkup(null), content: anchorContent(null),
    })
    expect(store.view().bdcs.map((bdc) => bdc.id)).toEqual(['bdc-section-1'])
    expect(store.view().medias.map((media) => media.id)).toEqual(['media-image-1'])
  })

  it('refuses to send an anchored Card to the catalog without removing its anchor', () => {
    const { store } = anchoredStore()
    expect(() => learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.move', bdcId: 'bdc-image-1', placement: { kind: BDC_LOCATION.CATALOG },
    })).toThrow('exige le retrait de son ancre')
  })
})

describe('media commands on units', () => {
  it('adds a media and refuses the same identifier twice', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    const batch = learningDocumentCommandService.applyToStore(store, { type: 'media.add', media: image('media-a') })
    expect(batch.changes.map((change) => change.key)).toEqual(['media:media-a'])
    expect(() => learningDocumentCommandService.applyToStore(store, { type: 'media.add', media: image('media-a') })).toThrow('Média déjà présent : media-a')
  })

  it('attaches a media to a Question and to the Sommaire background in one gesture each', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    learningDocumentCommandService.applyToStore(store, {
      type: 'bdc.create', bdcId: 'bdc-question', bdcType: BDC_TYPE.QUESTION, presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    })
    const batch = learningDocumentCommandService.applyToStore(store, { type: 'bdc.question.media.attach', bdcId: 'bdc-question', media: image('media-q') })
    expect(batch.changes.map((change) => change.key).sort()).toEqual(['bdc:bdc-question', 'media:media-q'])
    learningDocumentCommandService.applyToStore(store, { type: 'summary.background.media.attach', media: image('media-bg') })
    expect(store.view().data.summary.backgroundMediaId).toBe('media-bg')
  })

  it('merges a duplicate into the canonical media and rebinds only the BDCs that used it', () => {
    const { store } = anchoredStore()
    learningDocumentCommandService.applyToStore(store, { type: 'media.add', media: image('media-copy') })
    learningDocumentCommandService.applyToStore(store, { type: 'bdc.card.media.set', bdcId: 'bdc-image-1', mediaId: 'media-copy' })
    const batch = learningDocumentCommandService.applyToStore(store, { type: 'media.merge', canonicalMediaId: 'media-image-1', duplicateMediaIds: ['media-copy'] })
    expect(batch.changes.map((change) => change.key).sort()).toEqual(['bdc:bdc-image-1', 'media:media-copy'])
    expect(store.view().bdcs.find((bdc) => bdc.id === 'bdc-image-1')!.card!.mediaId).toBe('media-image-1')
    expect(store.view().medias.map((media) => media.id)).toEqual(['media-image-1'])
  })
})

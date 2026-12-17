import { describe, expect, it } from 'vitest'
import { buildLargeLearningDocument } from '../bench/large-document-generator'
import { learningDocumentService } from '../document/learning-document-service'
import { learningDocumentCommandService } from './learning-command-composition'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import type { LearningDocumentCommand } from './learning-document-command-types'

const bigShape = { chapters: 6, pagesPerChapter: 10, wordsPerSection: 5 }

/** Applies one command on a store and returns the keys of its batch. */
function changedKeys(store: ReturnType<typeof LearningUnitCodec.createStore>, command: LearningDocumentCommand): string[] {
  return learningDocumentCommandService.applyToStore(store, command).changes.map((change) => change.key)
}

describe('document settings commands on units', () => {
  it('renames the document by writing only the document unit, whatever the document size', () => {
    const store = LearningUnitCodec.createStore(buildLargeLearningDocument(bigShape))
    const before = store.units.counters
    expect(changedKeys(store, { type: 'document.rename', name: 'Nouveau nom' })).toEqual(['document'])
    const after = store.units.counters
    expect(after.unitsWritten - before.unitsWritten).toBe(1)
    expect(after.unitsRead - before.unitsRead).toBe(1)
    expect(store.view().data.name).toBe('Nouveau nom')
  })

  it('writes the page unit for a page appearance and the BDC unit for a BDC appearance', () => {
    const document = buildLargeLearningDocument(bigShape)
    const store = LearningUnitCodec.createStore(document)
    const page = document.pages[3]!
    const bdc = document.bdcs[3]!
    const value = { kind: 'palette', role: 'accent' } as const
    expect(changedKeys(store, { type: 'appearance.property.set', target: { kind: 'page', pageId: page.id }, property: 'textColor', value })).toEqual([`page:${page.id}`])
    expect(changedKeys(store, { type: 'appearance.property.set', target: { kind: 'bdc', bdcId: bdc.id }, property: 'textColor', value })).toEqual([`bdc:${bdc.id}`])
  })

  it('writes nothing when a reset has nothing to remove or a color is already in the palette', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    expect(changedKeys(store, { type: 'appearance.property.reset', target: { kind: 'document' }, property: 'frame' })).toEqual([])
    changedKeys(store, { type: 'appearance.palette.color.add', color: '#AABBCC' })
    expect(changedKeys(store, { type: 'appearance.palette.color.add', color: '#aabbcc' })).toEqual([])
    expect(store.view().data.customAppearanceColors).toEqual(['#aabbcc'])
  })

  it('rejects an invalid command and leaves the store untouched', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    const version = store.units.version('document')
    expect(() => changedKeys(store, { type: 'appearance.palette.color.add', color: 'rouge' })).toThrow('Couleur personnalisée invalide')
    expect(() => changedKeys(store, { type: 'appearance.property.set', target: { kind: 'page', pageId: 'absente' }, property: 'frame', value: true })).toThrow('Page inconnue pour le style')
    expect(store.units.version('document')).toBe(version)
  })

  it('checks the rules only for the units a command wrote', () => {
    const store = LearningUnitCodec.createStore(buildLargeLearningDocument(bigShape))
    const rules = (learningDocumentCommandService as unknown as { processor: { rules: { evaluatedCount: number } } }).processor.rules
    const before = rules.evaluatedCount
    changedKeys(store, { type: 'document.rename', name: 'Autre' })
    // document-appearance and summary-profile are triggered by the document unit; the page and BDC rules are not.
    expect(rules.evaluatedCount - before).toBe(2)
  })

  it('refuses a profile definition that a constraint target contradicts, through the summary-profile rule', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    const profile = {
      properties: [], fieldPropertyIds: ['inconnue'], constraints: [], readingConstraints: [],
    }
    expect(() => changedKeys(store, { type: 'profile.definition.update', profile })).toThrow()
    expect(store.view().data.profile.fieldPropertyIds).toEqual([])
  })
})

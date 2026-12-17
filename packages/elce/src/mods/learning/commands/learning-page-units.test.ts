import { describe, expect, it } from 'vitest'
import { buildLargeLearningDocument } from '../bench/large-document-generator'
import { learningDocumentService } from '../document/learning-document-service'
import { learningDocumentCommandService } from './learning-command-composition'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import type { LearningDocumentCommand } from './learning-document-command-types'
import { PAGE_LOCATION } from '../organization/learning-page-placement'

/** Runs a command built from the document on a store and reports the units it read, wrote and changed. */
function measure(shape: { chapters: number; pagesPerChapter: number }, commandOf: (document: ReturnType<typeof buildLargeLearningDocument>) => LearningDocumentCommand) {
  const document = buildLargeLearningDocument({ ...shape, wordsPerSection: 5 })
  const store = LearningUnitCodec.createStore(document)
  const before = store.units.counters
  const batch = learningDocumentCommandService.applyToStore(store, commandOf(document))
  const after = store.units.counters
  return {
    document,
    store,
    keys: batch.changes.map((change) => change.key).sort(),
    read: after.unitsRead - before.unitsRead,
    written: after.unitsWritten - before.unitsWritten,
  }
}

const SMALL = { chapters: 4, pagesPerChapter: 2 }
const LARGE = { chapters: 4, pagesPerChapter: 40 }

describe('page and chapter commands on units', () => {
  it('renames a page by writing its unit alone, whatever the number of pages', () => {
    const command = (document: ReturnType<typeof buildLargeLearningDocument>): LearningDocumentCommand => ({ type: 'page.rename', pageId: document.pages[3]!.id, name: 'Nouveau nom' })
    const small = measure(SMALL, command)
    const large = measure(LARGE, command)
    expect(large.keys).toEqual([`page:${large.document.pages[3]!.id}`])
    expect(large.read).toBe(small.read)
    expect(large.written).toBe(1)
  })

  it('renames a chapter by writing its unit alone', () => {
    const run = (shape: typeof SMALL) => measure(shape, (document) => ({ type: 'chapter.rename', chapterId: document.chapters[1]!.id, name: 'Autre' }))
    const small = run(SMALL)
    const large = run(LARGE)
    expect(large.keys).toEqual([`chapter:${large.document.chapters[1]!.id}`])
    expect(large.read).toBe(small.read)
  })

  it('moves a page between two chapters by writing the page, its two chapters and their entries', () => {
    const run = (shape: typeof SMALL) => measure(shape, (document) => ({
      type: 'page.move',
      pageId: document.chapters[1]!.pageIds[0]!,
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: document.chapters[2]!.id, index: 1 },
    }))
    const small = run(SMALL)
    const large = run(LARGE)
    const [source, target] = [large.document.chapters[1]!, large.document.chapters[2]!]
    expect(large.keys).toEqual([
      `chapter:${source.id}`, `chapter:${target.id}`, `page:${source.pageIds[0]}`, `scenario:${source.id}`, `scenario:${target.id}`,
    ].sort())
    expect(large.read).toBe(small.read)
    const view = large.store.view()
    expect(view.chapters.find((chapter) => chapter.id === target.id)!.pageIds[1]).toBe(source.pageIds[0])
    expect(view.pages.find((page) => page.id === source.pageIds[0])!.chapterId).toBe(target.id)
  })

  it('reorders a page inside its chapter without rewriting the page unit', () => {
    const { keys, store, document } = measure(LARGE, (doc) => ({
      type: 'page.move',
      pageId: doc.chapters[1]!.pageIds[0]!,
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: doc.chapters[1]!.id, index: 3 },
    }))
    const chapter = document.chapters[1]!
    expect(keys).toEqual([`chapter:${chapter.id}`, `scenario:${chapter.id}`])
    expect(store.view().chapters.find((candidate) => candidate.id === chapter.id)!.pageIds[2]).toBe(chapter.pageIds[0])
  })

  it('sends a page to the catalog and back to the scenario', () => {
    const { store, document } = measure(SMALL, (doc) => ({ type: 'page.remove', pageId: doc.chapters[1]!.pageIds[0]! }))
    const pageId = document.chapters[1]!.pageIds[0]!
    expect(store.view().data.catalogPageIds).toEqual([pageId])
    learningDocumentCommandService.applyToStore(store, { type: 'page.move', pageId, placement: { kind: PAGE_LOCATION.SCENARIO } })
    expect(store.view().data.catalogPageIds).toEqual([])
    expect(store.view().data.scenarioEntries.at(-1)).toEqual({ kind: 'page', pageId })
  })

  it('deletes a page with its BDCs and touches nothing else', () => {
    const run = (shape: typeof SMALL) => measure(shape, (document) => ({ type: 'page.delete', pageId: document.chapters[1]!.pageIds[0]! }))
    const small = run(SMALL)
    const large = run(LARGE)
    const chapter = large.document.chapters[1]!
    const page = large.document.pages.find((candidate) => candidate.id === chapter.pageIds[0])!
    expect(large.keys).toEqual([`bdc:${page.bdcIds[0]}`, `chapter:${chapter.id}`, `page:${page.id}`, `scenario:${chapter.id}`].sort())
    expect(large.read).toBe(small.read)
    expect(large.store.view().pages.some((candidate) => candidate.id === page.id)).toBe(false)
  })

  it('creates a chapter, moves it under another and deletes it', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    learningDocumentCommandService.applyToStore(store, { type: 'chapter.create', chapterId: 'chapter-2', name: 'Deux' })
    learningDocumentCommandService.applyToStore(store, { type: 'chapter.move', chapterId: 'chapter-2', parentChapterId: 'chapter-1' })
    expect(store.view().chapters.find((chapter) => chapter.id === 'chapter-1')!.entries.at(-1)).toEqual({ kind: 'chapter', chapterId: 'chapter-2' })
    expect(() => learningDocumentCommandService.applyToStore(store, { type: 'chapter.delete', chapterId: 'chapter-1' })).toThrow('non vide')
    learningDocumentCommandService.applyToStore(store, { type: 'chapter.delete', chapterId: 'chapter-2' })
    expect(store.view().chapters.map((chapter) => chapter.id)).toEqual(['chapter-1'])
  })

  it('refuses an Evaluation chapter under another chapter and leaves the store untouched', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    const version = store.units.currentRevision
    expect(() => learningDocumentCommandService.applyToStore(store, {
      type: 'chapter.create', chapterId: 'chapter-eval', name: 'Éval', chapterType: 'evaluation', parentChapterId: 'chapter-1',
    })).toThrow('Un chapitre Évaluation ne peut pas être imbriqué.')
    expect(store.units.currentRevision).toBe(version)
    expect(store.view().chapters).toHaveLength(1)
  })

  it('refuses to move a chapter into its own subtree', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    learningDocumentCommandService.applyToStore(store, { type: 'chapter.create', chapterId: 'chapter-2', name: 'Deux', parentChapterId: 'chapter-1' })
    expect(() => learningDocumentCommandService.applyToStore(store, { type: 'chapter.move', chapterId: 'chapter-1', parentChapterId: 'chapter-2' }))
      .toThrow('propre sous-arborescence')
  })

  it('refuses a page or chapter name that cites a profile property the profile does not define', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    expect(() => learningDocumentCommandService.applyToStore(store, { type: 'page.rename', pageId: 'page-a', name: 'Bonjour {{profile:prenom}}' }))
      .toThrow('Référence à une propriété de profil introuvable : prenom')
    expect(() => learningDocumentCommandService.applyToStore(store, { type: 'chapter.rename', chapterId: 'chapter-1', name: 'Bonjour {{profile:prenom}}' }))
      .toThrow('Référence à une propriété de profil introuvable : prenom')
    expect(store.view().pages[0]!.name).toBe('Page A')
  })

  it('takes a page out of its chapter entries when it goes to the catalog', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    learningDocumentCommandService.applyToStore(store, { type: 'page.remove', pageId: 'page-a' })
    expect(store.view().data.catalogPageIds).toEqual(['page-a'])
    expect(store.view().chapters[0]!.pageIds).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { learningDocumentService } from '../document/learning-document-service'
import { buildLargeLearningDocument } from './large-document-generator'

describe('Large document generator', () => {
  it('adds the requested chapters, pages and Sections to the initial document through the real commands', () => {
    const initial = learningDocumentService.createInitialDocument()
    const document = buildLargeLearningDocument({ chapters: 2, pagesPerChapter: 3, wordsPerSection: 5 })
    const isSection = (bdc: { section?: unknown }): boolean => bdc.section !== null && bdc.section !== undefined
    const generated = document.bdcs.filter(isSection).filter((bdc) => bdc.section?.markup.includes('mot'))

    expect(document.chapters).toHaveLength(initial.chapters.length + 2)
    expect(document.pages).toHaveLength(initial.pages.length + 6)
    expect(generated).toHaveLength(6)
    expect(new Set(generated.map((bdc) => bdc.section?.markup)).size).toBe(6)
    expect(generated[0]?.section?.markup).toContain('mot0x0')
  })
})

import { learningDocumentCommandService } from '../commands/learning-command-composition'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import type { LearningDocument } from '../document/learning-document'
import { learningDocumentService } from '../document/learning-document-service'
import { LearningUnitCodec } from '../units/learning-unit-codec'

/** Shape of the synthetic document built by the measurement bench. */
export type LargeDocumentShape = Readonly<{
  chapters: number
  pagesPerChapter: number
  wordsPerSection: number
}>

/** Shape of the 1500-page reference document used by the diagnostic and the acceptance counters. */
export const REFERENCE_LARGE_DOCUMENT_SHAPE: LargeDocumentShape = {
  chapters: 30,
  pagesPerChapter: 50,
  wordsPerSection: 150,
}

/** Builds the plain text of one Section from a word count and a seed that keeps pages distinguishable. */
function sectionText(seed: number, wordCount: number): string {
  return Array.from({ length: wordCount }, (_, index) => `mot${seed}x${index}`).join(' ')
}

/**
 * Builds a synthetic document through the real commands: `chapters` chapters of `pagesPerChapter` Flux pages,
 * each page holding one Section of `wordsPerSection` words. The document carries no media. The cost grows with
 * the document size because every command still processes the whole document.
 */
export function buildLargeLearningDocument(shape: LargeDocumentShape): LearningDocument {
  let document = learningDocumentService.createInitialDocument()
  for (let chapterIndex = 0; chapterIndex < shape.chapters; chapterIndex += 1) {
    const units = LearningUnitCodec.createStore(document).units
    const chapterCommand = learningDocumentService.createChapterCommand(units, `Chapitre ${chapterIndex + 1}`)
    document = learningDocumentCommandService.applyCommand(document, chapterCommand)
    for (let pageIndex = 0; pageIndex < shape.pagesPerChapter; pageIndex += 1) {
      const pageUnits = LearningUnitCodec.createStore(document).units
      const pageCommand = learningDocumentService.createDefaultPageCommand(
        pageUnits,
        { kind: PAGE_LOCATION.CHAPTER, chapterId: chapterCommand.chapterId },
        `Page ${chapterIndex + 1}.${pageIndex + 1}`,
      )
      document = learningDocumentCommandService.applyCommand(document, pageCommand)
      const text = sectionText(chapterIndex * shape.pagesPerChapter + pageIndex, shape.wordsPerSection)
      document = learningDocumentCommandService.applyCommand(document, {
        type: 'bdc.section.update',
        bdcId: pageCommand.bdcId,
        title: `Section ${chapterIndex + 1}.${pageIndex + 1}`,
        markup: `<p>${text}</p>`,
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
      })
    }
  }
  return document
}

import { assertUnitId } from '../../../core/units/unit-key'
import type { QuizHuntDocument } from './quiz-hunt-document-types'

/** Checks the document and content ids before they are used to form unit keys. */
export function assertQuizHuntDocumentIdentifiers(document: QuizHuntDocument): void {
  assertUnitId(document.id, 'le document')
  document.chapters.forEach((chapter) => assertUnitId(chapter.id, 'un chapitre'))
  document.pages.forEach((page) => assertUnitId(page.id, 'une page'))
  document.bdcs.forEach((bdc) => assertUnitId(bdc.id, 'un BDC'))
  document.medias.forEach((media) => assertUnitId(media.id, 'un média'))
}

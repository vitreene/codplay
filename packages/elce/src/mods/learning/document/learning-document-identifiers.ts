import { assertUnitId } from '../../../core/units/unit-key'
import type { LearningDocumentData } from './learning-document-types'

/**
 * Checks, once at the document boundary, that the document, its chapters, pages,
 * BDCs and medias carry ids with the unit id shape. Later code, including the
 * unit keys and the generated HTML, can then use these ids as they are.
 */
export function assertDocumentIdentifiers(data: LearningDocumentData): void {
  assertUnitId(data.id, 'le document')
  data.chapters.forEach((chapter) => assertUnitId(chapter.id, 'un chapitre'))
  data.pages.forEach((page) => assertUnitId(page.id, 'une page'))
  data.bdcs.forEach((bdc) => assertUnitId(bdc.id, 'un BDC'))
  data.medias.forEach((media) => assertUnitId(media.id, 'un média'))
}

import type { ProjectSessionDocumentServices } from '../../../core/projects/project-document-services'
import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import { writeQuizHuntDocument } from './quiz-hunt-document-codec'
import { DOCUMENT_UNIT_KEY, QUIZ_HUNT_UNIT_KIND } from '../units/quiz-hunt-unit-types'
import type { QuizHuntDocumentUnit } from '../units/quiz-hunt-unit-types'
import type { MediaMetadata } from '../../../core/document/content-document-types'

/** Binds Quiz Hunt identity and serialization rules to the shared project session. */
export function createQuizHuntProjectDocumentServices(
  documentService = new QuizHuntDocumentService(),
): ProjectSessionDocumentServices<QuizHuntDocument> {
  return {
    id: (document) => document.id,
    idFromUnits: (units) => (units.read(DOCUMENT_UNIT_KEY) as QuizHuntDocumentUnit).id,
    name: (document) => document.name,
    nameFromUnits: (units) => (units.read(DOCUMENT_UNIT_KEY) as QuizHuntDocumentUnit).name,
    media: (document) => document.medias,
    mediaFromUnits: (units) => units.keysOfKind(QUIZ_HUNT_UNIT_KIND.MEDIA).flatMap((key) => {
      const media = units.read(key) as MediaMetadata | undefined
      return media === undefined ? [] : [media]
    }),
    serialize: writeQuizHuntDocument,
    createProjectDocument: (projects, name) => documentService.createProjectDocument(projects, name),
    withProjectIdentity: (document, id, name) => documentService.withProjectIdentity(document, id, name),
    isUnsupportedFormatError: (error) => error instanceof Error && error.message.startsWith('Format Quiz Hunt non pris en charge.'),
  }
}

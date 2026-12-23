import type { ProjectSessionDocumentServices } from '../../../core/projects/project-document-services'
import type { LearningDocument } from '../document/learning-document'
import { learningDocumentService } from '../document/learning-document-service'
import type { LearningDocumentService } from '../document/learning-document-service'
import { DOCUMENT_UNIT_KEY, LEARNING_UNIT_KIND } from '../units/learning-unit-types'
import type { LearningDocumentUnit } from '../units/learning-unit-types'
import type { MediaMetadata } from '../../../core/document/content-document-types'

/** Binds Learning identity and format rules to generic project/session services. */
export function createLearningProjectDocumentServices(
  documentService: LearningDocumentService = learningDocumentService,
): ProjectSessionDocumentServices<LearningDocument> {
  return {
    id: (document) => document.id,
    idFromUnits: (units) => (units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit).id,
    name: (document) => document.data.name,
    nameFromUnits: (units) => (units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit).name,
    media: (document) => document.medias,
    mediaFromUnits: (units) => units.keysOfKind(LEARNING_UNIT_KIND.MEDIA).flatMap((key) => {
      const media = units.read(key) as MediaMetadata | undefined
      return media === undefined ? [] : [media]
    }),
    serialize: (document) => document.toJSON(),
    createProjectDocument: (projects, name) => documentService.createProjectDocument(projects, name),
    withProjectIdentity: (document, id, name) => documentService.withProjectIdentity(document, id, name),
    isUnsupportedFormatError: (error) => documentService.isUnsupportedFormatError(error),
  }
}

export const learningProjectDocumentServices = createLearningProjectDocumentServices()

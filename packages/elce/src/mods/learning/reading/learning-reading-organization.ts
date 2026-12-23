import type { LearningDocument } from '../document/learning-document'
import type { LearningDocumentData } from '../document/learning-document-types'

/** The title, ordering and profile data used by the reader's navigation and Summary. */
export type LearningReadingOrganization = Pick<LearningDocument, 'id' | 'pages' | 'chapters' | 'scenarioPageIds' | 'page'> & Readonly<{
  data: Pick<LearningDocumentData, 'id' | 'appearance' | 'chapters' | 'scenarioEntries' | 'profile' | 'summary' | 'revelationDefaults'>
}>

/** Reads the BDCs needed by navigation without exposing a list of all authored content. */
export type LearningReadingSource = LearningReadingOrganization & Pick<LearningDocument, 'bdc'>

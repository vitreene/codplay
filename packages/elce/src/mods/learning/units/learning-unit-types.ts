import type { BdcId, ChapterId, MediaId, PageId } from '../document/learning-document-types'
import type { LearningChapter, LearningDocumentData } from '../document/learning-document-types'

/** Names each kind of unit a Learning document is made of. */
export const LEARNING_UNIT_KIND = {
  DOCUMENT: 'document',
  SCENARIO: 'scenario',
  CATALOG: 'catalog',
  CHAPTER: 'chapter',
  PAGE: 'page',
  BDC: 'bdc',
  MEDIA: 'media',
} as const

/** The `document` unit: everything in the document that is not a list of pages, chapters, BDCs or medias. */
export type LearningDocumentUnit = Omit<
  LearningDocumentData,
  'chapters' | 'pages' | 'scenarioEntries' | 'bdcs' | 'medias' | 'catalogPageIds' | 'catalogBdcIds'
>

/** The `catalog` unit: the pages and BDCs that belong to the catalog. */
export interface LearningCatalogUnit {
  readonly pageIds: readonly PageId[]
  readonly bdcIds: readonly BdcId[]
}

/** The `chapter:<id>` unit: a chapter without its ordered entries, which live in its `scenario:<id>` unit. */
export type LearningChapterUnit = Omit<LearningChapter, 'entries'>

/** Key of the scenario unit that orders the root-level entries. */
export const ROOT_SCENARIO_KEY = 'scenario:root'

/** Key of the document unit. */
export const DOCUMENT_UNIT_KEY = 'document'

/** Key of the catalog unit. */
export const CATALOG_UNIT_KEY = 'catalog'

/** Builds the key of a page unit. */
export const pageUnitKey = (id: PageId): string => `${LEARNING_UNIT_KIND.PAGE}:${id}`
/** Builds the key of a BDC unit. */
export const bdcUnitKey = (id: BdcId): string => `${LEARNING_UNIT_KIND.BDC}:${id}`
/** Builds the key of a media unit. */
export const mediaUnitKey = (id: MediaId): string => `${LEARNING_UNIT_KIND.MEDIA}:${id}`
/** Builds the key of a chapter unit. */
export const chapterUnitKey = (id: ChapterId): string => `${LEARNING_UNIT_KIND.CHAPTER}:${id}`
/** Builds the key of the scenario unit that orders the entries of a chapter. */
export const chapterScenarioUnitKey = (id: ChapterId): string => `${LEARNING_UNIT_KIND.SCENARIO}:${id}`

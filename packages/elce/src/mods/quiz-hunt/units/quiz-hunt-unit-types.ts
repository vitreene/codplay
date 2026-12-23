import type { QuizHuntChapter, QuizHuntDocument } from '../document/quiz-hunt-document-types'

/** Names the unit kinds that make up a Quiz Hunt document. */
export const QUIZ_HUNT_UNIT_KIND = {
  DOCUMENT: 'document',
  SCENARIO: 'scenario',
  CATALOG: 'catalog',
  CHAPTER: 'chapter',
  PAGE: 'page',
  BDC: 'bdc',
  MEDIA: 'media',
} as const

/** The document unit contains its identity, title, appearance and game settings. */
export type QuizHuntDocumentUnit = Omit<
  QuizHuntDocument,
  'chapters' | 'pages' | 'scenarioEntries' | 'bdcs' | 'medias' | 'catalogPageIds' | 'catalogBdcIds'
>

/** The catalog unit contains detached page and BDC order. */
export interface QuizHuntCatalogUnit {
  readonly pageIds: QuizHuntDocument['catalogPageIds']
  readonly bdcIds: QuizHuntDocument['catalogBdcIds']
}

/** A chapter unit excludes its ordered pages, which live in its scenario unit. */
export type QuizHuntChapterUnit = Omit<QuizHuntChapter, 'pageIds'>

/** The root scenario unit orders root pages and chapters. */
export const ROOT_SCENARIO_KEY = 'scenario:root'
/** The document unit key. */
export const DOCUMENT_UNIT_KEY = 'document'
/** The catalog unit key. */
export const CATALOG_UNIT_KEY = 'catalog'

/** Builds the key of a chapter unit. */
export const chapterUnitKey = (id: string): string => `${QUIZ_HUNT_UNIT_KIND.CHAPTER}:${id}`
/** Builds the key of a scenario unit that orders one chapter's pages. */
export const chapterScenarioUnitKey = (id: string): string => `${QUIZ_HUNT_UNIT_KIND.SCENARIO}:${id}`
/** Builds the key of a page unit. */
export const pageUnitKey = (id: string): string => `${QUIZ_HUNT_UNIT_KIND.PAGE}:${id}`
/** Builds the key of a BDC unit. */
export const bdcUnitKey = (id: string): string => `${QUIZ_HUNT_UNIT_KIND.BDC}:${id}`
/** Builds the key of a media unit. */
export const mediaUnitKey = (id: string): string => `${QUIZ_HUNT_UNIT_KIND.MEDIA}:${id}`

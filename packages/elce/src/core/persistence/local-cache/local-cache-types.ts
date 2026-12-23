import type { UnitKey } from '../../units/unit-types'

/** One unit of the local image: its value and its place in the creation order. */
export interface UnitRecord {
  readonly documentId: string
  readonly key: UnitKey
  /** Creation order; the units of a document are read back sorted by it. */
  readonly position: number
  readonly value: unknown
}

/** What a gesture did to one unit, as the journal keeps it: only the value after, which is all a replay needs. */
export interface JournalChange {
  readonly key: UnitKey
  /** `undefined` when the gesture removed the unit. */
  readonly after: unknown
}

/** One gesture, appended to the journal as one record. */
export interface JournalRecord {
  readonly documentId: string
  readonly changes: readonly JournalChange[]
}

/** Describes what a document's image holds besides its units. */
export interface ImageHeader {
  readonly documentId: string
  /** Position the next created unit takes. */
  readonly nextPosition: number
  /** Media the document references, kept current by each gesture so no reader has to rebuild the document to list them. */
  readonly mediaIds: readonly string[]
}

import { DocumentUnitStore } from '../../../core/units/document-unit-store'
import type { DocumentUnitCodec } from '../../../core/units/document-unit-store'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import type { UnitTransaction } from '../../../core/units/unit-store'
import type { ChangeBatch, UnitReader } from '../../../core/units/unit-types'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'
import { QUIZ_HUNT_UNIT_DEFINITIONS } from './quiz-hunt-unit-definitions'
import { QUIZ_HUNT_UNIT_KIND } from './quiz-hunt-unit-types'
import { QuizHuntUnitProjection } from './quiz-hunt-unit-projection'

/**
 * Projects Quiz Hunt document values into the units used by history and persistence.
 */
export class QuizHuntUnitCodec implements DocumentUnitCodec<QuizHuntDocument> {
  /** The unit kinds of a Quiz Hunt document. */
  public readonly definitions = QUIZ_HUNT_UNIT_DEFINITIONS
  /** Owns the mapping between the document and its unit values. */
  private readonly projection = new QuizHuntUnitProjection()
  /** Owns Quiz Hunt-specific media merge behavior. */
  private readonly documents: QuizHuntDocumentService

  /** Builds the codec around the Quiz Hunt document service. */
  public constructor(documents = new QuizHuntDocumentService()) {
    this.documents = documents
  }

  /** Builds a store holding a Quiz Hunt document. */
  public static createStore(document: QuizHuntDocument, documents?: QuizHuntDocumentService): DocumentUnitStore<QuizHuntDocument> {
    return DocumentUnitStore.fromDocument(new QuizHuntUnitCodec(documents), document)
  }

  /** Writes every unit of a document. */
  public writeAll(transaction: UnitTransaction, document: QuizHuntDocument): void {
    this.projection.writeAll(transaction, document)
  }

  /** Assembles a document from unit values. */
  public read(reader: UnitReader): QuizHuntDocument {
    return this.projection.read(reader)
  }

  /** Rewrites BDC references and removes duplicate media changes after a merge. */
  public rebaseMediaMerge(batch: ChangeBatch, canonicalMediaId: string, duplicateMediaIds: readonly string[]): ChangeBatch {
    const duplicates = new Set(duplicateMediaIds)
    const rebase = (value: unknown): unknown => value === undefined
      ? value
      : this.documents.rebaseBdcMedia(value as QuizHuntDocument['bdcs'][number], canonicalMediaId, duplicates)
    return {
      changes: batch.changes.flatMap((change) => {
        const kind = unitKindOf(change.key)
        if (kind === QUIZ_HUNT_UNIT_KIND.MEDIA && duplicates.has(unitIdOf(change.key) ?? '')) return []
        if (kind !== QUIZ_HUNT_UNIT_KIND.BDC) return [change]
        return [{ key: change.key, before: rebase(change.before), after: rebase(change.after) }]
      }),
    }
  }

  /** Lists the media units a batch created. */
  public createdMediaIds(batch: ChangeBatch): readonly string[] {
    return batch.changes.flatMap((change) =>
      unitKindOf(change.key) === QUIZ_HUNT_UNIT_KIND.MEDIA && change.before === undefined && change.after !== undefined
        ? [unitIdOf(change.key) ?? '']
        : [])
  }
}

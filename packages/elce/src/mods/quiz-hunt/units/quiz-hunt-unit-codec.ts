import { DocumentUnitStore } from '../../../core/units/document-unit-store'
import type { DocumentUnitCodec } from '../../../core/units/document-unit-store'
import type { UnitTransaction } from '../../../core/units/unit-store'
import type { ChangeBatch, UnitDefinition, UnitReader } from '../../../core/units/unit-types'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'

const DOCUMENT_UNIT_KEY = 'document'

const documentDefinition: UnitDefinition<QuizHuntDocument> = { kind: DOCUMENT_UNIT_KEY, validate() {} }

/**
 * Holds a Quiz Hunt document as one `document` unit. The plan splits it into
 * finer units when Quiz Hunt adopts the unit contracts (step 11); the shared
 * controller already works with it, batch by batch.
 */
export class QuizHuntUnitCodec implements DocumentUnitCodec<QuizHuntDocument> {
  /** The one unit kind of a Quiz Hunt document. */
  public readonly definitions = [documentDefinition as UnitDefinition]
  /** Owns the Quiz Hunt media merge rule. */
  private readonly documents: QuizHuntDocumentService

  /** Builds the codec around the Quiz Hunt document service. */
  public constructor(documents = new QuizHuntDocumentService()) {
    this.documents = documents
  }

  /** Builds a store holding a Quiz Hunt document. */
  public static createStore(document: QuizHuntDocument, documents?: QuizHuntDocumentService): DocumentUnitStore<QuizHuntDocument> {
    return DocumentUnitStore.fromDocument(new QuizHuntUnitCodec(documents), document)
  }

  /** Writes the document as its one unit. */
  public writeAll(transaction: UnitTransaction, document: QuizHuntDocument): void {
    transaction.write(DOCUMENT_UNIT_KEY, document)
  }

  /** Writes the document unit when the document changed. */
  public writeDifference(transaction: UnitTransaction, before: QuizHuntDocument, after: QuizHuntDocument): void {
    if (before !== after) transaction.write(DOCUMENT_UNIT_KEY, after)
  }

  /** Reads the document back from its one unit. */
  public read(reader: UnitReader): QuizHuntDocument {
    return reader.read(DOCUMENT_UNIT_KEY) as QuizHuntDocument
  }

  /** Rewrites both values of the document change as a media merge would. */
  public rebaseMediaMerge(batch: ChangeBatch, canonicalMediaId: string, duplicateMediaIds: readonly string[]): ChangeBatch {
    const rebase = (value: unknown): unknown => value === undefined
      ? value
      : this.documents.mergeMedia(value as QuizHuntDocument, canonicalMediaId, duplicateMediaIds) ?? value
    return { changes: batch.changes.map((change) => ({ key: change.key, before: rebase(change.before), after: rebase(change.after) })) }
  }

  /** Lists the media a batch brought into the document. */
  public createdMediaIds(batch: ChangeBatch): readonly string[] {
    return batch.changes.flatMap((change) => {
      const before = new Set(((change.before as QuizHuntDocument | undefined)?.medias ?? []).map((media) => media.id))
      return ((change.after as QuizHuntDocument | undefined)?.medias ?? []).map((media) => media.id).filter((id) => !before.has(id))
    })
  }
}

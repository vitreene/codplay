import { DocumentUnitStore } from '../../../core/units/document-unit-store'
import type { DocumentUnitCodec } from '../../../core/units/document-unit-store'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import type { UnitTransaction } from '../../../core/units/unit-store'
import type { ChangeBatch, UnitChange, UnitReader } from '../../../core/units/unit-types'
import { rebaseBdcMedia } from '../commands/operations/media-commands'
import { LearningDocument } from '../document/learning-document'
import type { LearningBdc } from '../document/learning-document-types'
import { LEARNING_UNIT_DEFINITIONS } from './learning-unit-definitions'
import { LearningUnitProjection } from './learning-unit-projection'
import { LEARNING_UNIT_KIND } from './learning-unit-types'

/** Tells the shared document store how a Learning document is split into units and put back together. */
export class LearningUnitCodec implements DocumentUnitCodec<LearningDocument> {
  /** The unit kinds of a Learning document. */
  public readonly definitions = LEARNING_UNIT_DEFINITIONS
  /** Holds which unit carries which part of the document. */
  private readonly projection = new LearningUnitProjection()

  /** Builds a store holding every unit of a Learning document. */
  public static createStore(document: LearningDocument): DocumentUnitStore<LearningDocument> {
    return DocumentUnitStore.fromDocument(new LearningUnitCodec(), document)
  }

  /** Writes every unit of a document. */
  public writeAll(transaction: UnitTransaction, document: LearningDocument): void {
    this.projection.writeAll(transaction, document.data)
  }

  /** Assembles the document from its units. */
  public read(reader: UnitReader): LearningDocument {
    return new LearningDocument(this.projection.readData(reader))
  }

  /** Drops the changes of merged duplicate media and points BDC references to the canonical media. */
  public rebaseMediaMerge(batch: ChangeBatch, canonicalMediaId: string, duplicateMediaIds: readonly string[]): ChangeBatch {
    const duplicateIds = new Set(duplicateMediaIds)
    if (!batch.changes.some((change) => [LEARNING_UNIT_KIND.MEDIA, LEARNING_UNIT_KIND.BDC].includes(unitKindOf(change.key) as 'media' | 'bdc'))) return batch
    const rebase = (value: unknown): unknown => value === undefined ? value : rebaseBdcMedia(value as LearningBdc, canonicalMediaId, duplicateIds)
    const changes = batch.changes.flatMap((change): UnitChange[] => {
      const kind = unitKindOf(change.key)
      if (kind === LEARNING_UNIT_KIND.MEDIA) return duplicateIds.has(unitIdOf(change.key) ?? '') ? [] : [change]
      if (kind !== LEARNING_UNIT_KIND.BDC) return [change]
      return [{ key: change.key, before: rebase(change.before), after: rebase(change.after) }]
    })
    return { changes }
  }

  /** Lists the media a batch created. */
  public createdMediaIds(batch: ChangeBatch): readonly string[] {
    return batch.changes.flatMap((change) => {
      if (unitKindOf(change.key) !== LEARNING_UNIT_KIND.MEDIA || change.before !== undefined || change.after === undefined) return []
      return [unitIdOf(change.key) ?? '']
    })
  }
}

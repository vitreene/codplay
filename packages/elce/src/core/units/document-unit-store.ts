import { UnitStore } from './unit-store'
import type { UnitTransaction } from './unit-store'
import type { ChangeBatch, UnitDefinition, UnitReader } from './unit-types'

/** What a mod supplies so the shared controller can hold its document as units. */
export interface DocumentUnitCodec<TDocument> {
  /** Describes each kind of unit the document is made of. */
  readonly definitions: readonly UnitDefinition[]
  /** Writes every unit of a document, which is how a store is first filled. */
  writeAll(transaction: UnitTransaction, document: TDocument): void
  /**
   * `temp` bridge, for a mod whose commands still produce a whole document:
   * writes the units whose value differs between two documents. Removed when
   * the mod's commands write through their owners.
   */
  writeDifference?(transaction: UnitTransaction, before: TDocument, after: TDocument): void
  /** Assembles the read view of the document from the units. */
  read(reader: UnitReader): TDocument
  /** Rewrites the values of a batch so every reference to a duplicate media points to the canonical one. */
  rebaseMediaMerge(batch: ChangeBatch, canonicalMediaId: string, duplicateMediaIds: readonly string[]): ChangeBatch
  /** Lists the media a batch brought into the document, which Undo and Redo may still need. */
  createdMediaIds(batch: ChangeBatch): readonly string[]
}

/**
 * Holds one document as units. The controller owns it; everything else reads
 * the document through `view()`, an immutable value rebuilt only when a
 * transaction changed a unit.
 */
export class DocumentUnitStore<TDocument> {
  /** The unit store this document is held in. */
  public readonly units: UnitStore
  /** Says how the document is split into units and put back together. */
  private readonly codec: DocumentUnitCodec<TDocument>
  /** The document value last assembled, valid while the store keeps the same revision. */
  private cachedView: { revision: number; document: TDocument } | null = null

  /** Fills the store with every unit of a document. */
  public constructor(codec: DocumentUnitCodec<TDocument>, document: TDocument) {
    this.codec = codec
    this.units = new UnitStore(codec.definitions)
    this.units.transact((transaction) => codec.writeAll(transaction, document))
    this.cachedView = { revision: this.units.currentRevision, document }
  }

  /** Returns the document as the units hold it now. */
  public view(): TDocument {
    const revision = this.units.currentRevision
    if (this.cachedView?.revision === revision) return this.cachedView.document
    const document = this.codec.read(this.units)
    this.cachedView = { revision, document }
    return document
  }

  /**
   * `temp` bridge: moves the store from one document value to another and
   * returns the batch. The target value then is the view, so the objects the
   * readers already hold stay the same.
   */
  public moveTo(from: TDocument, to: TDocument): ChangeBatch {
    const { writeDifference } = this.codec
    if (writeDifference === undefined) throw new Error('Ce document écrit ses unités par ses commandes : moveTo ne s’applique pas.')
    const { batch } = this.units.transact((transaction) => writeDifference.call(this.codec, transaction, from, to))
    this.cachedView = { revision: this.units.currentRevision, document: to }
    return batch
  }

  /** Applies the values before a batch (Undo). */
  public revert(batch: ChangeBatch): ChangeBatch {
    return this.units.revert(batch)
  }

  /** Applies the values after a batch (Redo). */
  public replay(batch: ChangeBatch): ChangeBatch {
    return this.units.replay(batch)
  }

  /** Rewrites a recorded batch after a media merge. */
  public rebaseMediaMerge(batch: ChangeBatch, canonicalMediaId: string, duplicateMediaIds: readonly string[]): ChangeBatch {
    return this.codec.rebaseMediaMerge(batch, canonicalMediaId, duplicateMediaIds)
  }

  /** Lists the media a batch brought into the document. */
  public createdMediaIds(batch: ChangeBatch): readonly string[] {
    return this.codec.createdMediaIds(batch)
  }
}

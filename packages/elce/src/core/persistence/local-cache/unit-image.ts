import type { ChangeBatch, UnitKey } from '../../units/unit-types'
import type { JournalChange, JournalRecord, UnitRecord } from './local-cache-types'

/**
 * The units of one document as the local cache holds them. It reads the image,
 * replays the journal over it, and says which records a compaction rewrites.
 */
export class UnitImage {
  /** The units by key, kept in creation order like the live store. */
  private readonly units = new Map<UnitKey, { value: unknown; position: number }>()
  /** Position the next created unit takes. */
  private nextPosition: number
  /** Units the replayed batches touched since the image was read. */
  private readonly touched = new Set<UnitKey>()

  /** Builds the image from its records and the position the next unit takes. */
  public constructor(records: readonly UnitRecord[], nextPosition: number) {
    this.nextPosition = nextPosition
    for (const record of [...records].sort((first, second) => first.position - second.position)) {
      this.units.set(record.key, { value: record.value, position: record.position })
    }
  }

  /** Builds an image holding the given units, numbered in order. */
  public static fromEntries(documentId: string, entries: readonly (readonly [UnitKey, unknown])[]): UnitImage {
    const records = entries.map(([key, value], position) => ({ documentId, key, position, value }))
    return new UnitImage(records, entries.length)
  }

  /** Replays the changes of one gesture; a unit removed then written again goes to the end, as in the live store. */
  public apply(changes: readonly JournalChange[]): void {
    for (const change of changes) {
      this.touched.add(change.key)
      if (change.after === undefined) {
        this.units.delete(change.key)
        continue
      }
      const existing = this.units.get(change.key)
      if (existing !== undefined) {
        existing.value = change.after
        continue
      }
      this.units.set(change.key, { value: change.after, position: this.nextPosition })
      this.nextPosition += 1
    }
  }

  /** Replays every journal record, oldest first. */
  public replay(journal: readonly JournalRecord[]): void {
    for (const record of journal) this.apply(record.changes)
  }

  /** Lists the units in creation order, ready to fill a document store. */
  public entries(): readonly (readonly [UnitKey, unknown])[] {
    return [...this.units].map(([key, unit]) => [key, unit.value] as const)
  }

  /** Lists every record of the image. */
  public records(documentId: string): readonly UnitRecord[] {
    return [...this.units].map(([key, unit]) => ({ documentId, key, position: unit.position, value: unit.value }))
  }

  /** Lists the records the replayed batches created or changed. */
  public touchedRecords(documentId: string): readonly UnitRecord[] {
    return [...this.touched].flatMap((key) => {
      const unit = this.units.get(key)
      return unit === undefined ? [] : [{ documentId, key, position: unit.position, value: unit.value }]
    })
  }

  /** Lists the keys the replayed batches removed. */
  public removedKeys(): readonly UnitKey[] {
    return [...this.touched].filter((key) => !this.units.has(key))
  }

  /** Position the next created unit takes. */
  public get nextUnitPosition(): number {
    return this.nextPosition
  }
}

/** Keeps from a batch what the journal needs: the key and the value after. */
export function journalChangesOf(batch: ChangeBatch): readonly JournalChange[] {
  return batch.changes.map((change) => ({ key: change.key, after: change.after }))
}

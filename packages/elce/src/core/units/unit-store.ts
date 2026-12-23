import { unitKindOf } from './unit-key'
import type { ChangeBatch, UnitChange, UnitCounters, UnitDefinition, UnitKey, UnitReader } from './unit-types'

interface UnitEntry {
  value: unknown
  version: number
}

/** The only way to change a store: reads and writes units, and records what it wrote. */
export class UnitTransaction implements UnitReader {
  /** The store this transaction writes to. */
  private readonly store: UnitStore
  /** State of each unit the first time the transaction touched it. */
  private readonly before = new Map<UnitKey, { value: unknown; version: number } | undefined>()

  /** Opens a transaction on a store. */
  public constructor(store: UnitStore) {
    this.store = store
  }

  /** Reads one unit and counts the read. */
  public read(key: UnitKey): unknown {
    this.store.countRead()
    return this.store.peek(key)
  }

  /** Tells whether the unit exists. */
  public has(key: UnitKey): boolean {
    return this.store.has(key)
  }

  /** Returns the version of a unit. */
  public version(key: UnitKey): number {
    return this.store.version(key)
  }

  /** Lists the keys of one kind, in creation order. */
  public keysOfKind(kind: string): readonly UnitKey[] {
    return this.store.keysOfKind(kind)
  }

  /** Creates or replaces a unit after its kind definition accepts the value. */
  public write(key: UnitKey, value: unknown): void {
    this.store.definitionOf(key).validate(value, key)
    this.remember(key)
    this.store.put(key, value)
  }

  /** Removes a unit; removing an absent unit does nothing. */
  public remove(key: UnitKey): void {
    if (!this.store.has(key)) return
    this.remember(key)
    this.store.drop(key)
  }

  /** Builds the batch of units whose final value differs from their value at the start. */
  public toBatch(): ChangeBatch {
    const changes: UnitChange[] = []
    for (const [key, previous] of this.before) {
      const after = this.store.peek(key)
      if (previous?.value === after) continue
      changes.push({ key, before: previous?.value, after })
    }
    return { changes }
  }

  /** Puts every written unit back as it was at the start of the transaction. */
  public rollBack(): void {
    for (const [key, previous] of this.before) this.store.restore(key, previous)
  }

  /** Gives a new version to each unit that really changed. */
  public commit(): void {
    for (const [key, previous] of this.before) {
      if (previous?.value === this.store.peek(key)) this.store.restore(key, previous)
      else this.store.bump(key)
    }
  }

  /** Keeps the state of a unit the first time the transaction touches it. */
  private remember(key: UnitKey): void {
    if (this.before.has(key)) return
    this.before.set(key, this.store.snapshotOf(key))
    this.store.countWrite()
  }
}

/**
 * Holds the units of a document, indexed by key. Only a transaction changes it;
 * everyone else reads it through UnitReader.
 */
export class UnitStore implements UnitReader {
  /** The units by key, with the version of each. */
  private readonly entries = new Map<UnitKey, UnitEntry>()
  /** The keys of each kind, in creation order. */
  private readonly keysByKind = new Map<string, Set<UnitKey>>()
  /** The definition of each kind of unit. */
  private readonly definitions = new Map<string, UnitDefinition>()
  /** Last version given to a unit. */
  private revision = 0
  /** Units read by transactions so far. */
  private reads = 0
  /** Units written by transactions so far. */
  private writes = 0
  /** Who wants to know each batch a transaction commits. */
  private readonly commitListeners = new Set<(batch: ChangeBatch) => void>()

  /** Builds an empty store that accepts the given unit kinds. */
  public constructor(definitions: readonly UnitDefinition[]) {
    for (const definition of definitions) this.definitions.set(definition.kind, definition)
  }

  /** Reads one unit outside a transaction. */
  public read(key: UnitKey): unknown {
    return this.entries.get(key)?.value
  }

  /** Tells whether the unit exists. */
  public has(key: UnitKey): boolean {
    return this.entries.has(key)
  }

  /** Returns the version of a unit, or 0 when it does not exist. */
  public version(key: UnitKey): number {
    return this.entries.get(key)?.version ?? 0
  }

  /** Lists the keys of one kind, in creation order. */
  public keysOfKind(kind: string): readonly UnitKey[] {
    return [...(this.keysByKind.get(kind) ?? [])]
  }

  /** Grows each time a transaction changes a unit; two equal revisions mean an unchanged store. */
  public get currentRevision(): number {
    return this.revision
  }

  /** Lists every unit with its value, in creation order. */
  public snapshot(): readonly (readonly [UnitKey, unknown])[] {
    return [...this.entries].map(([key, entry]) => [key, entry.value] as const)
  }

  /** Calls the listener with the batch of each transaction that changed a unit; returns the way to stop. */
  public onCommit(listener: (batch: ChangeBatch) => void): () => void {
    this.commitListeners.add(listener)
    return () => this.commitListeners.delete(listener)
  }

  /** Returns what transactions have read and written since the store was built. */
  public get counters(): UnitCounters {
    return { unitsRead: this.reads, unitsWritten: this.writes }
  }

  /**
   * Runs one gesture. The work reads and writes units through the transaction;
   * when it throws, every written unit is put back and the error goes on.
   */
  public transact<T>(work: (transaction: UnitTransaction) => T): { result: T; batch: ChangeBatch } {
    const transaction = new UnitTransaction(this)
    try {
      const result = work(transaction)
      const batch = transaction.toBatch()
      transaction.commit()
      if (batch.changes.length > 0) for (const listener of this.commitListeners) listener(batch)
      return { result, batch }
    } catch (error) {
      transaction.rollBack()
      throw error
    }
  }

  /** Applies the values before a batch, which is how Undo works; returns the batch it made. */
  public revert(batch: ChangeBatch): ChangeBatch {
    return this.transact((transaction) => {
      for (const change of batch.changes) this.setOrRemove(transaction, change.key, change.before)
    }).batch
  }

  /** Applies the values after a batch, which is how Redo works; returns the batch it made. */
  public replay(batch: ChangeBatch): ChangeBatch {
    return this.transact((transaction) => {
      for (const change of batch.changes) this.setOrRemove(transaction, change.key, change.after)
    }).batch
  }

  /** Counts one unit read made by a transaction. */
  public countRead(): void {
    this.reads += 1
  }

  /** Counts one unit written by a transaction. */
  public countWrite(): void {
    this.writes += 1
  }

  /** Reads a unit without counting it. */
  public peek(key: UnitKey): unknown {
    return this.entries.get(key)?.value
  }

  /** Returns the definition of the kind a key belongs to, or throws for an unknown kind. */
  public definitionOf(key: UnitKey): UnitDefinition {
    const definition = this.definitions.get(unitKindOf(key))
    if (definition === undefined) throw new Error(`Type d'unité inconnu : ${key}`)
    return definition
  }

  /** Copies the state of a unit so a transaction can put it back. */
  public snapshotOf(key: UnitKey): { value: unknown; version: number } | undefined {
    const entry = this.entries.get(key)
    return entry === undefined ? undefined : { value: entry.value, version: entry.version }
  }

  /** Stores a value in place, keeping the version until the transaction commits. */
  public put(key: UnitKey, value: unknown): void {
    const entry = this.entries.get(key)
    if (entry !== undefined) {
      entry.value = value
      return
    }
    this.entries.set(key, { value, version: 0 })
    const kind = unitKindOf(key)
    const keys = this.keysByKind.get(kind) ?? new Set<UnitKey>()
    keys.add(key)
    this.keysByKind.set(kind, keys)
  }

  /** Deletes a unit from the store. */
  public drop(key: UnitKey): void {
    this.entries.delete(key)
    this.keysByKind.get(unitKindOf(key))?.delete(key)
  }

  /** Puts a unit back to a previous state, or deletes it when it did not exist. */
  public restore(key: UnitKey, previous: { value: unknown; version: number } | undefined): void {
    if (previous === undefined) {
      this.drop(key)
      return
    }
    this.put(key, previous.value)
    const entry = this.entries.get(key)
    if (entry !== undefined) entry.version = previous.version
  }

  /** Gives a changed unit a version no unit ever had, and counts a removal as a change of the store; so a removed then recreated unit is never mistaken for its past self. */
  public bump(key: UnitKey): void {
    this.revision += 1
    const entry = this.entries.get(key)
    if (entry !== undefined) entry.version = this.revision
  }

  /** Writes or removes a unit during a revert or a replay. */
  private setOrRemove(transaction: UnitTransaction, key: UnitKey, value: unknown): void {
    if (value === undefined) transaction.remove(key)
    else transaction.write(key, value)
  }
}

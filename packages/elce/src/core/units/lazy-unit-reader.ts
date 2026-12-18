import { unitKindOf } from './unit-key'
import type { ChangeBatch, UnitKey, UnitReader } from './unit-types'

/** Gives a lazy reader the units a store holds, from wherever they are kept. */
export interface UnitSource {
  /** Loads the given units; a unit that does not exist is absent from the result. */
  load(keys: readonly UnitKey[]): Promise<ReadonlyMap<UnitKey, unknown>>
  /** Lists the keys of one kind, in the order the units were created. */
  keysOfKind(kind: string): Promise<readonly UnitKey[]>
}

/** Thrown by a lazy reader when a read asks for something that is not loaded yet. */
export class UnitNotLoaded extends Error {
  /** The unit that was asked for, when a single unit was. */
  public readonly key: UnitKey | undefined
  /** The kind whose keys were asked for, when a list was. */
  public readonly kind: string | undefined

  /** Builds the error for one unit key or one kind. */
  public constructor(key: UnitKey | undefined, kind: string | undefined) {
    super(`Unité non chargée : ${key ?? kind ?? ''}`)
    this.key = key
    this.kind = kind
  }
}

/**
 * Reads the document as it will be once a batch is applied, without holding the
 * document. A unit the batch writes is read from the batch; any other unit is
 * loaded from the source the first time a read asks for it. Reads are
 * synchronous, as the rules expect, so a read of an unloaded unit throws
 * `UnitNotLoaded`; `run` loads what was asked for and runs the work again.
 */
export class LazyUnitReader implements UnitReader {
  /** Where the units that are not in the batch come from. */
  private readonly source: UnitSource
  /** The value each unit of the batch has after it; `undefined` for a removed unit. */
  private readonly written: ReadonlyMap<UnitKey, unknown>
  /** The units loaded from the source; `undefined` records a unit known to be absent. */
  private readonly loaded = new Map<UnitKey, unknown>()
  /** The keys the source listed for each kind. */
  private readonly listed = new Map<string, readonly UnitKey[]>()

  /** Builds a reader over a source, seen through the batch applied on top of it. */
  public constructor(source: UnitSource, batch: ChangeBatch) {
    this.source = source
    this.written = new Map(batch.changes.map((change) => [change.key, change.after]))
  }

  /** Returns the value of a unit, or `undefined` when it does not exist. */
  public read(key: UnitKey): unknown {
    if (this.written.has(key)) return this.written.get(key)
    if (this.loaded.has(key)) return this.loaded.get(key)
    throw new UnitNotLoaded(key, undefined)
  }

  /** Tells whether the unit exists. */
  public has(key: UnitKey): boolean {
    return this.read(key) !== undefined
  }

  /** Versions are not tracked here: no rule reads them. */
  public version(): number {
    return 0
  }

  /** Lists the keys of one kind, with the batch's removals and creations applied. */
  public keysOfKind(kind: string): readonly UnitKey[] {
    const base = this.listed.get(kind)
    if (base === undefined) throw new UnitNotLoaded(undefined, kind)
    const kept = base.filter((key) => !this.written.has(key) || this.written.get(key) !== undefined)
    const known = new Set(base)
    const created = [...this.written].filter(([key, value]) => value !== undefined && unitKindOf(key) === kind && !known.has(key)).map(([key]) => key)
    return [...kept, ...created]
  }

  /** Runs the work, loading whatever it reads that is not loaded yet, until it completes. */
  public async run<T>(work: (reader: UnitReader) => T): Promise<T> {
    for (;;) {
      try {
        return work(this)
      } catch (error) {
        if (!(error instanceof UnitNotLoaded)) throw error
        await this.fill(error)
      }
    }
  }

  /** Loads what a failed read asked for, so the next run gets past it. */
  private async fill(missing: UnitNotLoaded): Promise<void> {
    if (missing.kind !== undefined) {
      this.listed.set(missing.kind, await this.source.keysOfKind(missing.kind))
      return
    }
    const key = missing.key as UnitKey
    const units = await this.source.load([key])
    this.loaded.set(key, units.get(key))
  }
}

/** Identifies one unit of a document: `<kind>` for a singleton, `<kind>:<id>` otherwise. */
export type UnitKey = string

/** Describes one unit kind: what its value looks like and when it is valid. */
export interface UnitDefinition<TValue = unknown> {
  /** Names the kind, which is the part of the key before the first colon. */
  readonly kind: string
  /** Throws when the value is not valid for this kind, looking at the unit alone. */
  validate(value: TValue, key: UnitKey): void
}

/** Records what one gesture did to one unit, with the value before and after. */
export interface UnitChange {
  readonly key: UnitKey
  /** Value before the gesture; `undefined` when the gesture created the unit. */
  readonly before: unknown
  /** Value after the gesture; `undefined` when the gesture removed the unit. */
  readonly after: unknown
}

/** Lists every unit a gesture changed. It is the one description of the gesture. */
export interface ChangeBatch {
  readonly changes: readonly UnitChange[]
}

/** Reads units without any right to modify them. */
export interface UnitReader {
  /** Returns the value of a unit, or `undefined` when it does not exist. */
  read(key: UnitKey): unknown
  /** Tells whether the unit exists. */
  has(key: UnitKey): boolean
  /** Returns the version of a unit, which grows each time a transaction writes it. */
  version(key: UnitKey): number
  /** Lists the keys of one kind, in the order the units were created. */
  keysOfKind(kind: string): readonly UnitKey[]
}

/** Counts the unit reads and writes made by transactions, to measure a gesture. */
export interface UnitCounters {
  readonly unitsRead: number
  readonly unitsWritten: number
}

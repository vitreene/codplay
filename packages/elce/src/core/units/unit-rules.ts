import { unitKindOf } from './unit-key'
import type { ChangeBatch, UnitChange, UnitReader } from './unit-types'

/** A document invariant, declared with the unit kinds whose change makes it worth checking. */
export interface UnitRule {
  /** Names the rule in error messages and counters. */
  readonly name: string
  /** Lists the unit kinds whose change triggers the rule. */
  readonly triggers: readonly string[]
  /**
   * Checks the invariant after a transaction. It receives only the changes of
   * its trigger kinds, with their values before and after, so it can skip work
   * when the part it guards did not change; it reads other units through the
   * reader. It throws when the invariant does not hold.
   */
  check(reader: UnitReader, changes: readonly UnitChange[]): void
}

/** Runs, after a transaction, only the rules triggered by the kinds it changed. */
export class UnitRuleSet {
  /** The rules of the document, in the order they run. */
  private readonly rules: readonly UnitRule[]
  /** Number of rule checks run so far, to measure a gesture. */
  private evaluated = 0

  /** Builds the set from the rules a mod declares. */
  public constructor(rules: readonly UnitRule[]) {
    this.rules = rules
  }

  /** Returns the number of rule checks run so far. */
  public get evaluatedCount(): number {
    return this.evaluated
  }

  /** Checks every rule whose trigger kinds appear in the batch; the first failure is thrown. */
  public evaluate(reader: UnitReader, batch: ChangeBatch): void {
    for (const rule of this.rules) {
      const changes = batch.changes.filter((change) => rule.triggers.includes(unitKindOf(change.key)))
      if (changes.length === 0) continue
      this.evaluated += 1
      rule.check(reader, changes)
    }
  }
}

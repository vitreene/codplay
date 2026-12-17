import { UnitRuleSet } from '../../../../core/units/unit-rules'
import type { DocumentUnitStore } from '../../../../core/units/document-unit-store'
import type { ChangeBatch, UnitReader } from '../../../../core/units/unit-types'
import { LearningDocument } from '../../document/learning-document'
import { LearningTransaction } from '../../units/learning-transaction'
import { LearningUnitProjection } from '../../units/learning-unit-projection'
import type { LearningDocumentCommand } from '../learning-document-command-types'
import { createLearningUnitRules } from '../rules/learning-unit-rules'
import type { LearningCommandResourceServices } from '../learning-command-resource-services'
import type { CompleteLearningCommandHandlers } from './learning-command-handlers'

/** Applies every command: one transaction, the rules of the units it wrote, one batch. */
export class LearningCommandProcessor {
  /** The handler of each command type. */
  private readonly handlers: CompleteLearningCommandHandlers
  /** Assembles the document a global rule or a whole-document handler needs. */
  private readonly projection = new LearningUnitProjection()
  /** The rules checked after each command; its counter measures a gesture. */
  public readonly rules: UnitRuleSet

  /** Builds a processor from the handlers of every command family. */
  public constructor(handlers: CompleteLearningCommandHandlers, resources: LearningCommandResourceServices) {
    this.handlers = handlers
    this.rules = new UnitRuleSet(createLearningUnitRules((reader) => this.readDocument(reader), (reader) => this.projection.readScenarioTree(reader), resources))
  }

  /** Runs a command in one transaction on the store; a failing handler or rule leaves the store untouched. */
  public apply(store: DocumentUnitStore<LearningDocument>, command: LearningDocumentCommand): ChangeBatch {
    const handler = this.handlers[command.type] as (transaction: LearningTransaction, command: LearningDocumentCommand) => void
    return store.units.transact((unitTransaction) => {
      handler(new LearningTransaction(unitTransaction, this.projection), command)
      this.rules.evaluate(unitTransaction, unitTransaction.toBatch())
    }).batch
  }

  /** Assembles the document as a reader sees it, which inside a transaction includes the writes made so far. */
  private readDocument(reader: UnitReader): LearningDocument {
    return new LearningDocument(this.projection.readData(reader))
  }
}

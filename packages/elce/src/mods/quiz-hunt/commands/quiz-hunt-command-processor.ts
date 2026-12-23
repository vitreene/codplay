import type { DocumentUnitStore } from '../../../core/units/document-unit-store'
import type { ChangeBatch } from '../../../core/units/unit-types'
import type { UnitReader } from '../../../core/units/unit-types'
import { UnitRuleSet } from '../../../core/units/unit-rules'
import { ElceCardService } from '../../../resources/bdcs/card/domain/card-service'
import { ElceQuestionService } from '../../../resources/bdcs/question/domain/question-service'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'
import type { QuizHuntCommand } from './quiz-hunt-command-types'
import { createQuizHuntCommandHandlers } from './quiz-hunt-command-handlers'
import type { CompleteQuizHuntCommandHandlers } from './quiz-hunt-command-handlers'
import { QuizHuntUnitIndex } from './quiz-hunt-unit-index'
import { QuizHuntUnitTransaction } from './quiz-hunt-unit-transaction'
import { createQuizHuntUnitRules } from './quiz-hunt-unit-rules'

/** Applies Quiz Hunt commands directly to the units they own. */
export class QuizHuntCommandProcessor {
  /** Exhaustive command handlers backed by the resource domain services. */
  private readonly handlers: CompleteQuizHuntCommandHandlers
  /** Derived relationship indexes cached for each open unit store. */
  private readonly indexes = new WeakMap<DocumentUnitStore<QuizHuntDocument>, QuizHuntUnitIndex>()
  /** Quiz Hunt document operations needed by media consolidation. */
  private readonly documents: QuizHuntDocumentService
  /** Shared domain rules applied to local commands and received batches. */
  private readonly rules = new UnitRuleSet(createQuizHuntUnitRules())

  /** Builds the exhaustive handler table and resource services for Quiz Hunt commands. */
  public constructor(documents = new QuizHuntDocumentService()) {
    this.documents = documents
    this.handlers = createQuizHuntCommandHandlers(new ElceQuestionService(), new ElceCardService())
  }

  /** Builds indexes at document open so the first gesture does not pay a document scan. */
  public initialize(store: DocumentUnitStore<QuizHuntDocument>): void {
    this.indexFor(store)
  }

  /** Applies a command in one unit transaction without assembling the whole document. */
  public apply(store: DocumentUnitStore<QuizHuntDocument>, command: QuizHuntCommand): ChangeBatch {
    const index = this.indexFor(store)
    const handler = this.handlers[command.type] as (
      transaction: QuizHuntUnitTransaction,
      index: QuizHuntUnitIndex,
      command: QuizHuntCommand,
    ) => void
    return store.units.transact((unitTransaction) => {
      handler(new QuizHuntUnitTransaction(unitTransaction), index, command)
      this.rules.evaluate(unitTransaction, unitTransaction.toBatch())
    }).batch
  }

  /** Rebases only BDCs indexed against the duplicate media and removes its media units. */
  public mergeMedia(
    store: DocumentUnitStore<QuizHuntDocument>,
    canonicalMediaId: string,
    duplicateMediaIds: readonly string[],
  ): ChangeBatch | null {
    const index = this.indexFor(store)
    if (!store.units.has(`media:${canonicalMediaId}`) || duplicateMediaIds.some((mediaId) => !store.units.has(`media:${mediaId}`))) return null
    const duplicateIds = new Set(duplicateMediaIds)
    const bdcIds = new Set(duplicateMediaIds.flatMap((mediaId) => index.bdcsReferencingMedia(mediaId)))
    return store.units.transact((unitTransaction) => {
      const transaction = new QuizHuntUnitTransaction(unitTransaction)
      for (const bdcId of bdcIds) {
        const bdc = transaction.bdc(bdcId)
        if (bdc !== undefined) transaction.writeBdc(this.documents.rebaseBdcMedia(bdc, canonicalMediaId, duplicateIds))
      }
      for (const mediaId of duplicateMediaIds) unitTransaction.remove(`media:${mediaId}`)
      this.rules.evaluate(unitTransaction, unitTransaction.toBatch())
    }).batch
  }

  /** Checks an externally received unit batch with the same rules as authoring commands. */
  public checkBatch(reader: UnitReader, batch: ChangeBatch): void {
    this.rules.evaluate(reader, batch)
  }

  /** Creates and observes the derived indexes for one store on its first command. */
  private indexFor(store: DocumentUnitStore<QuizHuntDocument>): QuizHuntUnitIndex {
    const existing = this.indexes.get(store)
    if (existing !== undefined) return existing
    const index = new QuizHuntUnitIndex(store.units)
    index.observe(store.units)
    this.indexes.set(store, index)
    return index
  }
}

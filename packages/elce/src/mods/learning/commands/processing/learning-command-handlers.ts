import type { LearningTransaction } from '../../units/learning-transaction'
import type { LearningDocumentCommand } from '../learning-document-command-types'

/** Picks the command of one type out of the Learning command union. */
export type LearningCommandOf<Type extends LearningDocumentCommand['type']> = Extract<LearningDocumentCommand, { type: Type }>

/** Applies one command by reading and writing units through the transaction. */
export type LearningCommandHandler<Type extends LearningDocumentCommand['type']> =
  (transaction: LearningTransaction, command: LearningCommandOf<Type>) => void

/** Maps a command type to its handler; a family builds a part of the table, the processor needs all of it. */
export type LearningCommandHandlers = {
  readonly [Type in LearningDocumentCommand['type']]?: LearningCommandHandler<Type>
}

/** The complete table: every command type has its handler, which the compiler checks. */
export type CompleteLearningCommandHandlers = {
  readonly [Type in LearningDocumentCommand['type']]: LearningCommandHandler<Type>
}

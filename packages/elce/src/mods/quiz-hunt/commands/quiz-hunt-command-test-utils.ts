import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'
import type { QuizHuntCommand } from './quiz-hunt-command-types'
import { QuizHuntCommandProcessor } from './quiz-hunt-command-processor'
import { QuizHuntUnitCodec } from '../units/quiz-hunt-unit-codec'

/** Builds a test document through the same unit command path as the authoring controller. */
export function applyQuizHuntCommands(document: QuizHuntDocument, commands: readonly QuizHuntCommand[]): QuizHuntDocument {
  const store = QuizHuntUnitCodec.createStore(document)
  const processor = new QuizHuntCommandProcessor()
  processor.initialize(store)
  commands.forEach((command) => processor.apply(store, command))
  return store.view()
}

/** Applies one command to a test fixture through the production unit processor. */
export function applyQuizHuntCommand(document: QuizHuntDocument, command: QuizHuntCommand): QuizHuntDocument {
  return applyQuizHuntCommands(document, [command])
}

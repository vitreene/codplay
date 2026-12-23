import type { Actor } from 'xstate'
import { PopupPreviewHost } from '../../../core/preview/popup-preview-host'
import { unitIdOf } from '../../../core/units/unit-key'
import { readQuizHuntDocument, writeQuizHuntDocument } from '../persistence/quiz-hunt-document-codec'
import { QUIZ_HUNT_UNIT_KIND } from '../units/quiz-hunt-unit-types'
import type { createQuizHuntControllerMachine } from './quiz-hunt-controller'

/** Connects the Quiz Hunt actor to the common local and network preview host. */
export function createQuizHuntPreview(controller: Actor<ReturnType<typeof createQuizHuntControllerMachine>>) {
  return new PopupPreviewHost(() => {
    const context = controller.getSnapshot().context
    if (context.activeProject === null) return null
    return {
      projectId: context.activeProject.id,
      documentIdentity: context.units,
      documentRevision: context.units.units.currentRevision,
      readDocument: () => context.units.view(),
      selectedPageId: context.selection.pageId
        ?? unitIdOf(context.units.units.keysOfKind(QUIZ_HUNT_UNIT_KIND.PAGE)[0] ?? '')
        ?? null,
    }
  }, { encode: writeQuizHuntDocument, decode: readQuizHuntDocument }, (listener) => {
    const subscription = controller.subscribe(() => listener())
    return () => subscription.unsubscribe()
  }, PopupPreviewHost.unitChangesOf(controller))
}

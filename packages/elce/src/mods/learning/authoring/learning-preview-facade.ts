import type { Actor } from 'xstate'
import { PopupPreviewHost } from '../../../core/preview/popup-preview-host'
import type { LearningDocument } from '../document/learning-document'
import { learningDocumentService } from '../document/learning-document-service'
import type { learningControllerMachine } from './learning-controller-machine'
import type { LearningEditorFacade } from './learning-editor-facade'

/** Connects the Learning actor and current stylesheet to the common preview host. */
export function createLearningPreview(
  controller: Actor<typeof learningControllerMachine>,
  actions: LearningEditorFacade,
  getStylesheet: () => string,
) {
  return new PopupPreviewHost(() => {
    const snapshot = controller.getSnapshot()
    const context = snapshot.context
    if (context.activeProject === null) return null
    return {
      projectId: context.activeProject.id,
      documentIdentity: context.units,
      documentRevision: context.units.units.currentRevision,
      readDocument: () => context.units.view(),
      selectedPageId: context.selection.selectedPageId
        ?? actions.authoring.selectScenarioViewModel(snapshot).selectedPage?.id
        ?? null,
      stylesheet: getStylesheet(),
    }
  }, {
    encode: (document: LearningDocument) => document.toJSON(),
    decode: (payload: unknown) => learningDocumentService.readDocument(payload),
  }, (listener) => {
    const subscription = controller.subscribe(() => listener())
    return () => subscription.unsubscribe()
  }, PopupPreviewHost.unitChangesOf(controller))
}

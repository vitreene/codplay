import { createControllerMachine } from '../../../core/controller/controller-machine'
import type { ControllerMachineServices } from '../../../core/controller/controller-machine'
import { learningDocumentCommandService } from '../commands/learning-command-composition'
import type { LearningDocumentCommandService } from '../commands/learning-document-command-service'
import { LearningDocumentChangeService } from '../commands/learning-document-change-service'
import type { LearningDocumentChange } from '../commands/learning-document-change-types'
import { learningDocumentService } from '../document/learning-document-service'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { CATALOG_TAB } from './learning-authoring-config'
import { LearningSelectionService } from './learning-selection-service'
import type {
  LearningCompositionEvent,
  LearningCompositionState,
  LearningPageCreateEvent,
} from './learning-controller-types'
import type { LearningDocumentCommand } from '../commands/learning-document-command-types'
import type { LearningDocument } from '../document/learning-document'
import type { LearningSelection } from './learning-selection-service'
import { mediaUnitKey } from '../units/learning-unit-types'
import type { ElceProjectSummary } from '../../../infrastructure/project-api/project-api-types'
import type { ProjectSessionOperation, ProjectSessionPort } from '../../../app/projects/project-session-types'
import type { ElceDocumentStore } from '../../../infrastructure/indexed-db/document-store-types'

type LearningControllerServices = ControllerMachineServices<
  LearningDocument,
  LearningDocumentCommand,
  LearningDocumentChange,
  LearningSelection,
  ElceProjectSummary,
  ProjectSessionOperation,
  ElceDocumentStore,
  ProjectSessionPort,
  LearningPageCreateEvent,
  LearningCompositionEvent,
  LearningCompositionState
>

/** Creates the Learning services owned by one controller composition. */
function createLearningControllerServices(documentCommands: LearningDocumentCommandService): LearningControllerServices {
  const selectionService = new LearningSelectionService()
  const changeService = new LearningDocumentChangeService(selectionService)
  return {
  document: {
    createInitialDocument: () => learningDocumentService.createInitialDocument(),
    createUnits: (document) => LearningUnitCodec.createStore(document),
    createPageCommand: (units, event) => learningDocumentService.createDefaultPageCommand(
      units,
      event.placement,
      event.name,
      event.pageType,
    ),
    applyCommand: (units, command) => documentCommands.applyToStore(units, command),
    mergeMedia: (units, canonicalMediaId, duplicateMediaIds) => {
      if (!units.units.has(mediaUnitKey(canonicalMediaId)) || duplicateMediaIds.some((mediaId) => !units.units.has(mediaUnitKey(mediaId)))) return null
      return documentCommands.applyToStore(units, { type: 'media.merge', canonicalMediaId, duplicateMediaIds })
    },
  },
  changes: {
    documentChangeForEvent: (event, recordedAt) => changeService.documentChangeForEvent(event, recordedAt),
      prepare: (change, units, store, signal) => changeService.prepare(change, units, store, signal),
      commandForChange: (change, mediaCreated, units) => changeService.commandForChange(change, mediaCreated, units),
    isImportChange: (change) => changeService.isImportChange(change),
    historyMetadata: (change, selection) => changeService.historyMetadata(change, selection),
  },
  selection: {
    initial: (units) => selectionService.initial(units),
    afterReplace: (units, current) => selectionService.afterReplace(units, current),
    afterCommand: (units, command, _batch, current, selectCreatedPage, selectionAfter) => selectionService.afterCommand(
      units,
      command,
      current,
      selectCreatedPage,
      selectionAfter?.sectionSelection,
    ),
    selectPage: (units, current, pageId) => selectionService.selectPage(units, current, pageId),
    selectChapter: (units, current, chapterId) => selectionService.selectChapter(units, current, chapterId),
  },
  queuedEventTypes: [
    'section.change',
    'question.media.file.import',
    'card.media.file.import',
    'summary.media.file.import',
    'avatar.take.file.import',
  ],
  additionalEventTypes: ['carousel.card.select', 'catalog.tab.select'],
  createInitialCompositionState: () => ({ catalogTab: CATALOG_TAB.AVAILABLE_BDCS }),
  handleAdditionalEvent: (context, event) => {
    if (event.type === 'carousel.card.select') {
      return { selection: selectionService.selectCarouselCard(context.units.units, context.selection, event.bdcId) }
    }
    if (event.type === 'catalog.tab.select') {
      return { composition: { ...context.composition, catalogTab: event.tabId } }
    }
    return {}
  },
    isBootstrapOperation: (operation) => operation.kind === 'bootstrap',
  }
}

/** Creates the Learning instance of the shared authoring actor. */
export function createLearningControllerMachine(
  documentCommands: LearningDocumentCommandService = learningDocumentCommandService,
) {
  return createControllerMachine<
    LearningDocument,
    LearningDocumentCommand,
    LearningDocumentChange,
    LearningSelection,
    ElceProjectSummary,
    ProjectSessionOperation,
    ElceDocumentStore,
    ProjectSessionPort,
    LearningPageCreateEvent,
    LearningCompositionEvent,
    LearningCompositionState
  >(createLearningControllerServices(documentCommands))
}

/** Exposes the default Learning machine for the existing application entry points. */
export const learningControllerMachine = createLearningControllerMachine()

/** Reports whether the current Learning document change can be cancelled as an import. */
export function isLearningImportChange(change: LearningDocumentChange | undefined): boolean {
  return LearningDocumentChangeService.isImportChange(change)
}

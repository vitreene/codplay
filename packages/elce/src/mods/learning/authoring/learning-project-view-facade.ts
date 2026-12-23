import type { Actor, SnapshotFrom } from 'xstate'
import { isImportChange, type controllerMachine } from '../../../app/controller/controller-machine'
import { editorWorkspaceViewModelEqual, type LearningAuthoringService } from './learning-authoring-service'
import type { ProjectApplicationView } from './learning-project-application-types'

/** Projects project and workspace values from the Learning authoring actor. */
class LearningProjectViewFacade {
  /** The projection currently displayed by the authoring workspace. */
  private current: ProjectApplicationView
  /** Reads the unit-based views used by the workspace. */
  private readonly authoring: LearningAuthoringService

  /** Projects the actor's current state before the first render. */
  public constructor(controller: Actor<typeof controllerMachine>, authoring: LearningAuthoringService) {
    this.authoring = authoring
    this.current = selectProjectView(controller.getSnapshot(), authoring)
  }

  /** Provides the current workspace and project management data. */
  public get view(): ProjectApplicationView { return this.current }

  /** Replaces the projection only when an actor value used by the view changes. */
  public update(snapshot: SnapshotFrom<typeof controllerMachine>): boolean {
    const next = selectProjectView(snapshot, this.authoring)
    if (projectApplicationViewEqual(this.current, next)) return false
    this.current = next
    return true
  }
}

/** Connects Learning's project view to the document actor. */
export function createLearningProjectView(controller: Actor<typeof controllerMachine>, authoring: LearningAuthoringService) {
  return new LearningProjectViewFacade(controller, authoring)
}

/** Selects only project-management data from the XState-owned application snapshot. */
function selectProjectView(snapshot: SnapshotFrom<typeof controllerMachine>, authoring: LearningAuthoringService): ProjectApplicationView {
  return {
    projects: snapshot.context.projects,
    activeProject: snapshot.context.activeProject,
    projectStatus: snapshot.context.projectStatus,
    projectError: snapshot.context.projectError,
    accessRecoveryAvailable: snapshot.context.accessRecoveryAvailable,
    recoverableLocalCopy: snapshot.context.recoverableLocalCopy,
    editAccess: snapshot.context.editAccess,
    projectName: authoring.selectProjectName(snapshot),
    history: snapshot.context.history,
    importPending: snapshot.matches('processingDocumentChange') && isImportChange(snapshot.context.documentChanges[0]),
    syncStatus: snapshot.context.syncStatus,
    workspace: authoring.selectWorkspaceViewModel(snapshot),
  }
}

/** Skips parent renders when an actor snapshot leaves every projected value unchanged. */
function projectApplicationViewEqual(left: ProjectApplicationView, right: ProjectApplicationView): boolean {
  return sameProjectSummaries(left.projects, right.projects)
    && sameProjectSummary(left.activeProject, right.activeProject)
    && left.projectStatus === right.projectStatus
    && left.projectError === right.projectError
    && left.accessRecoveryAvailable === right.accessRecoveryAvailable
    && left.recoverableLocalCopy === right.recoverableLocalCopy
    && left.editAccess === right.editAccess
    && left.projectName === right.projectName
    && left.history === right.history
    && left.importPending === right.importPending
    && left.syncStatus === right.syncStatus
    && editorWorkspaceViewModelEqual(left.workspace, right.workspace)
}

/** Compares the visible project catalogue by its stable row fields. */
function sameProjectSummaries(
  left: ProjectApplicationView['projects'],
  right: ProjectApplicationView['projects'],
): boolean {
  return left.length === right.length
    && left.every((project, index) => sameProjectSummary(project, right[index] ?? null))
}

/** Compares a displayed project row by its identifier, name, and revision. */
function sameProjectSummary(
  left: ProjectApplicationView['activeProject'],
  right: ProjectApplicationView['activeProject'],
): boolean {
  if (left === null || right === null) return left === right
  return left.id === right.id && left.name === right.name && left.revision === right.revision
}

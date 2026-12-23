import type { Actor, SnapshotFrom } from 'xstate'
import type { CoreProjectApplicationView } from '../../../core/authoring/layout/project-application'
import type { QuizHuntPage } from '../document/quiz-hunt-document-types'
import type { MediaMetadata } from '../../../core/document/content-document-types'
import type { ResourceBdc } from '../../../resources/document/resource-document-types'
import { SectionEditorSession } from '../../../resources/bdcs/section/authoring/section-editor-session'
import { DOCUMENT_UNIT_KEY, bdcUnitKey, mediaUnitKey, pageUnitKey } from '../units/quiz-hunt-unit-types'
import type { QuizHuntDocumentUnit } from '../units/quiz-hunt-unit-types'
import { mediaTypeFromMimeType } from '../../../domain/media/media-resource-service'
import { isQuizHuntImportChange, type createQuizHuntControllerMachine } from './quiz-hunt-controller'
import type { QuizHuntWorkspaceOrganization } from './quiz-hunt-workspace-organization'
import type { QuizHuntWorkspaceView } from './quiz-hunt-workspace'

type QuizHuntSnapshot = SnapshotFrom<ReturnType<typeof createQuizHuntControllerMachine>>

interface QuizHuntProjectView {
  readonly project: CoreProjectApplicationView
  readonly workspace: QuizHuntWorkspaceView
}

/** Owns the project and workspace projections and the editor sessions following them. */
class QuizHuntProjectViewFacade {
  /** Current projection of the project actor. */
  private current: QuizHuntProjectView
  /** Tracks Section editors and selections across targeted updates. */
  public readonly sections = new SectionEditorSession()

  /** Projects the mod-owned scenario entries from their units. */
  private readonly organization: QuizHuntWorkspaceOrganization

  /** Projects the actor's current state before the first view render. */
  public constructor(
    controller: Actor<ReturnType<typeof createQuizHuntControllerMachine>>,
    organization: QuizHuntWorkspaceOrganization,
  ) {
    this.organization = organization
    this.current = selectQuizHuntProjectView(controller.getSnapshot(), organization)
  }

  /** Provides the current unit-based authoring view. */
  public get view(): QuizHuntProjectView { return this.current }

  /** Updates the projection and editors when the actor changes a consumed value. */
  public update(snapshot: QuizHuntSnapshot): boolean {
    const next = selectQuizHuntProjectView(snapshot, this.organization)
    if (sameQuizHuntProjectView(this.current, next)) return false
    for (const bdc of next.workspace.bdcsById.values()) {
      if (bdc.section !== null) this.sections.updateSection(bdc.id, bdc.section)
    }
    this.current = next
    return true
  }
}

/** Connects the project view to the authorship actor and its scenario projection. */
export function createQuizHuntProjectView(
  controller: Actor<ReturnType<typeof createQuizHuntControllerMachine>>,
  organization: QuizHuntWorkspaceOrganization,
) {
  return new QuizHuntProjectViewFacade(controller, organization)
}

/** Projects actor-owned document, session and selection values into the shared frame. */
function selectQuizHuntProjectView(snapshot: QuizHuntSnapshot, organization: QuizHuntWorkspaceOrganization): QuizHuntProjectView {
  const context = snapshot.context
  const units = context.units.units
  const document = units.read(DOCUMENT_UNIT_KEY) as QuizHuntDocumentUnit
  const { chapters, pages, scenarioEntries } = organization.read(units)
  const selectedPage = context.selection.pageId === null
    ? undefined
    : units.read(pageUnitKey(context.selection.pageId)) as QuizHuntPage | undefined
  const bdcIds = new Set([
    ...(selectedPage?.bdcIds ?? []),
    document.settings.successCardBdcId,
    document.settings.failureCardBdcId,
  ])
  const bdcsById = new Map<string, ResourceBdc>([...bdcIds].flatMap((bdcId) => {
    const bdc = units.read(bdcUnitKey(bdcId)) as ResourceBdc | undefined
    return bdc === undefined ? [] : [[bdcId, bdc] as const]
  }))
  const mediaIds = new Set([...bdcsById.values()].flatMap((bdc) => [bdc.question?.mediaId, bdc.card?.mediaId]
    .filter((mediaId): mediaId is string => mediaId !== null && mediaId !== undefined)))
  const mediaById = Object.fromEntries([...mediaIds].flatMap((mediaId) => {
    const media = units.read(mediaUnitKey(mediaId)) as MediaMetadata | undefined
    if (media === undefined) return []
    const type = mediaTypeFromMimeType(media.mimeType)
    return type === null ? [] : [[mediaId, { ...media, type, source: context.mediaSources[mediaId] ?? null }] as const]
  })) as QuizHuntWorkspaceView['mediaById']
  return {
    project: {
      projects: context.projects,
      activeProject: context.activeProject,
      projectName: context.activeProject === null ? null : document.name,
      projectStatus: context.projectStatus,
      projectError: context.projectError,
      accessRecoveryAvailable: context.accessRecoveryAvailable,
      recoverableLocalCopy: context.recoverableLocalCopy,
      editAccess: context.editAccess,
      history: context.history,
      importPending: context.documentChanges.some(isQuizHuntImportChange),
      syncStatus: context.syncStatus,
    },
    workspace: {
      unitIdentity: context.units,
      unitRevision: units.currentRevision,
      documentName: document.name,
      settings: document.settings,
      scenarioEntries,
      chapters,
      pages,
      bdcsById,
      mediaById,
      selection: context.selection,
      historySelection: context.historyRestore?.selection ?? null,
      mediaSources: context.mediaSources,
      importPending: context.documentChanges.some(isQuizHuntImportChange),
      editable: context.activeProject !== null && context.projectStatus === 'active' && context.editAccess === 'active',
      exportBusy: false,
      exportKind: null,
      exportError: null,
      exportNotice: null,
      previewError: null,
      onPreview: () => undefined,
    },
  }
}

/** Skips a project frame render when actor-owned authoring values did not change. */
function sameQuizHuntProjectView(left: QuizHuntProjectView, right: QuizHuntProjectView): boolean {
  return left.project.projects === right.project.projects
    && left.project.activeProject === right.project.activeProject
    && left.project.projectStatus === right.project.projectStatus
    && left.project.projectError === right.project.projectError
    && left.project.accessRecoveryAvailable === right.project.accessRecoveryAvailable
    && left.project.recoverableLocalCopy === right.project.recoverableLocalCopy
    && left.project.editAccess === right.project.editAccess
    && left.project.projectName === right.project.projectName
    && left.project.history === right.project.history
    && left.project.importPending === right.project.importPending
    && left.project.syncStatus === right.project.syncStatus
    && left.workspace.unitIdentity === right.workspace.unitIdentity
    && left.workspace.unitRevision === right.workspace.unitRevision
    && left.workspace.selection === right.workspace.selection
    && left.workspace.historySelection === right.workspace.historySelection
    && left.workspace.mediaSources === right.workspace.mediaSources
    && left.workspace.editable === right.workspace.editable
  }

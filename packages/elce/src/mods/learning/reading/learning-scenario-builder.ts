import type { LearningReadingOrganization, LearningReadingSource } from './learning-reading-organization'
import type {
  SightyGraphView,
  SightyScenarioDefinition,
  SightyViewAction,
  SightyViewGraph,
} from '@codplay/sighty'
import type { SightySceneSourceValue } from '@codplay/sighty'
import { ELCE_EVENTS, ELCE_SCENARIO, ELCE_SCENARIO_HANDLERS } from './learning-reading-events'
import { CHAPTER_TYPE, SCENARIO_ENTRY_KIND } from '../organization/learning-organization-config'
import {
  scenarioChapterAncestors,
  scenarioChapterIdsInOrder,
  scenarioChapterPageIds,
  scenarioParentChapterId,
} from '../organization/learning-scenario-tree'
import type { LearningDocument } from '../document/learning-document'
import { authoredTextToPlainText } from '../../../core/document/rich-text-utils'
import { BDC_TYPE } from '../learning-definition'
import { EVALUATION_RESULT_ACTION } from '../evaluation/learning-evaluation-config'
import type { ScenarioEntry } from '../organization/learning-scenario-entry-types'
import { INITIAL_PROJECT_TEST_STATE } from './learning-test-state-types'
import { findChapter } from '../../../core/document/content-placement-service'
import { learningProfileService } from '../profile/domain/learning-profile-service'
import { buildProfileFormScene } from '../profile/reading/learning-profile-form-scene-builder'
import { buildSummaryEntries, buildSummaryScene } from '../organization/reading/learning-summary-scene-builder'
import { createSummaryMenuScene } from '../organization/reading/summary-menu/summary-menu-scene'
import type { ElceRuntimeData, ElceSceneKey, ElceSlotName, ScenarioBuildOptions } from './learning-scenario-types'
import { learningTestStateService } from './learning-test-state-service'
import { learningProgressionService } from './learning-progression-service'
import { learningLayoutSceneBuilder } from './learning-layout-scene-builder'
import { LearningScenarioActions } from './learning-scenario-actions'
import { pageIdsAllowingEarlyExit } from './learning-page-early-exit'
import { ElceEditorSettingsResolver } from '../../../domain/editor-settings/editor-settings-resolver'
import {
  contentScenePath,
  menuEvent,
  pagePath,
  pagePathFromTable,
  scenarioEntryViewId,
  scenarioEntryViewIdForPage,
} from './learning-scenario-paths'

const editorSettingsResolver = new ElceEditorSettingsResolver()

export type { ScenarioBuildOptions } from './learning-scenario-types'
export {
  closeMenuDrawer,
  markPageFinishedAction,
  navigateScormChapterAction,
  openMenuDrawerAction,
  pageAccessGuard,
  pageExitGuard,
  recordQuestionResultAction,
  refreshEvaluationResultAction,
  refreshPresentationAction,
  resetQuestionScene,
  saveProfileValuesAction,
  submitProfileAction,
} from './learning-scenario-actions'

/** The pages a scenario's view graph starts from. */
type ViewInputs = Readonly<{ pageIds: readonly string[]; firstPageId: string; activeRequestPageId: string | undefined }>

export class LearningScenarioBuilder {
  /** Builds the complete Sighty document graph and its persistent presentation scenes. */
  public build(
    document: LearningDocument,
    scenes: Readonly<Record<string, SightySceneSourceValue>>,
    startPageId?: string,
    options: ScenarioBuildOptions = {},
  ): SightyScenarioDefinition<ElceSceneKey, ElceSlotName> {
    const { pageIds, firstPageId, activeRequestPageId } = this.viewInputs(document, startPageId, options)
    const runtimeData = this.runtimeData(document, firstPageId)
    const sceneCatalog: Record<string, SightySceneSourceValue> = {
      [ELCE_SCENARIO.LAYOUT_SCENE]: learningLayoutSceneBuilder.buildLayoutScene(document),
      ...this.summaryScenes(document, options.mediaSources),
      [ELCE_SCENARIO.PROFILE_FORM_SCENE]: buildProfileFormScene(
        document.id,
        document.data.profile.properties,
        document.data.profile.fieldPropertyIds,
        options.testState?.profileValues ?? {},
      ),
      [ELCE_SCENARIO.PROFILE_COMPLETE_SCENE]: learningLayoutSceneBuilder.createProfileCompleteScene(document.id),
      [ELCE_SCENARIO.TITLE_SCENE]: learningLayoutSceneBuilder.createTitleScene(),
      [ELCE_SCENARIO.NAVIGATION_SCENE]: learningLayoutSceneBuilder.createNavigationScene(
        document.data.summary.showAtRoot && document.data.summary.permanentAccess,
      ),
      [`scene-${ELCE_SCENARIO.EMPTY_PAGE}`]: learningLayoutSceneBuilder.createEmptyPageScene(document.id),
      ...scenes,
    }
    const scenarioActions = new LearningScenarioActions(options)

    return {
      format: 'sighty',
      version: 1,
      id: `${document.id}-scenario`,
      data: runtimeData,
      views: this.rootViewGraph(document, { pageIds, firstPageId, activeRequestPageId }, runtimeData, options),
      scenes: sceneCatalog,
      actions: scenarioActions.actionHandlers(),
      guards: scenarioActions.guardHandlers(),
    }
  }

  /**
   * Resolves the pages the view graph starts from: the first page the reader may open, and the
   * requested page when the reader's profile allows it. `build` and `viewGraph` share it.
   */
  private viewInputs(
    document: LearningReadingSource,
    startPageId: string | undefined,
    options: ScenarioBuildOptions,
    questionBdcByPage = this.questionBdcByPage(document),
  ): ViewInputs {
    const pageIds = this.scenarioPageIds(document)
    const requestedPageId = startPageId !== undefined && pageIds.includes(startPageId) ? startPageId : undefined
    const preferredPageId = this.resolveStartPageId(pageIds, requestedPageId)
    const testState = options.testState ?? INITIAL_PROJECT_TEST_STATE
    const testContext = learningTestStateService.scenarioContextFromTestState(testState)
    const includeReadingConstraints = options.previewAccessMode !== 'author'
    const firstPageId = this.resolveAccessibleStartPageId(
      document,
      pageIds,
      preferredPageId,
      questionBdcByPage,
      testContext,
      includeReadingConstraints,
    )
    const activeRequestPageId = requestedPageId !== undefined
      && learningProgressionService.pageProfileConstraintsAllowAccess(
        document,
        requestedPageId,
        testContext,
        questionBdcByPage,
        includeReadingConstraints,
      )
      ? requestedPageId
      : undefined
    return { pageIds, firstPageId, activeRequestPageId }
  }

  /** Builds the root view graph of the scenario from its resolved inputs and runtime data. */
  private rootViewGraph(
    document: LearningReadingSource,
    inputs: ViewInputs,
    runtimeData: ElceRuntimeData,
    options: ScenarioBuildOptions,
  ): SightyViewGraph<ElceSceneKey, ElceSlotName> {
    const { pageIds, firstPageId, activeRequestPageId } = inputs
    return {
        start: ELCE_SCENARIO.ROOT_VIEW,
        views: {
          [ELCE_SCENARIO.ROOT_VIEW]: {
            action: ELCE_SCENARIO_HANDLERS.REFRESH_PRESENTATION,
            actions: this.createScenarioActions(pageIds, runtimeData.pagePaths),
            view: {
              scene: ELCE_SCENARIO.LAYOUT_SCENE,
              slots: {
                [ELCE_SCENARIO.MENU_SLOT]: this.createMenuSceneSlot(),
                [ELCE_SCENARIO.TITLE_SLOT]: this.createPersistentSceneSlot(
                  ELCE_SCENARIO.TITLE_SCENE,
                  ELCE_SCENARIO.TITLE_SLOT,
                ),
                [ELCE_SCENARIO.NAVIGATION_SLOT]: this.createPersistentSceneSlot(
                  ELCE_SCENARIO.NAVIGATION_SCENE,
                  ELCE_SCENARIO.NAVIGATION_SLOT,
                ),
              },
              views: this.createScenarioViews(document, firstPageId, activeRequestPageId, options),
            },
          },
        },
      }
  }

  /**
   * Builds only the view graph of a document, for a running player to compare with the graph
   * it shows. It reads the same inputs as `build`, so equal documents give equal graphs.
   */
  public viewGraph(
    document: LearningReadingSource,
    startPageId: string | undefined,
    options: ScenarioBuildOptions,
    runtimeData: ElceRuntimeData,
  ): SightyViewGraph<ElceSceneKey, ElceSlotName> {
    const inputs = this.viewInputs(document, startPageId, options, runtimeData.questionBdcByPage)
    return this.rootViewGraph(document, inputs, runtimeData, options)
  }

  /** Maps each page holding a Question to that Question's BDC. */
  private questionBdcByPage(document: LearningReadingSource): Readonly<Record<string, string>> {
    return Object.fromEntries(document.pages.flatMap((page) => {
      const question = page.bdcIds.map((bdcId) => document.bdc(bdcId))
        .find((bdc) => bdc?.type === BDC_TYPE.QUESTION)
      return question === undefined ? [] : [[page.id, question.id]]
    }))
  }

  /**
   * Derives the runtime data the guards and actions read from the document. The host
   * holds it in the Sighty context and refreshes it there when the document changes.
   */
  public runtimeData(document: LearningDocument, previewStartPageId: string): ElceRuntimeData {
    const pageIds = this.scenarioPageIds(document)
    const bdcById = new Map(document.bdcs.map((bdc) => [bdc.id, bdc]))
    const evaluationResultPageIds = document.pages.flatMap((page) => {
      const hasEvaluationResult = page.bdcIds.some((bdcId) => bdcById.get(bdcId)?.type === BDC_TYPE.EVALUATION_RESULT)
      return hasEvaluationResult ? [page.id] : []
    })
    return this.createScenarioRuntimeData({
      document,
      pageIds,
      questionBdcByPage: this.questionBdcByPage(document),
      previewStartPageId,
      evaluationResultPageIds,
      evaluationResultActions: Object.fromEntries(document.bdcs.flatMap((bdc) => bdc.evaluationResult == null
        ? []
        : [[bdc.id, {
          success: bdc.evaluationResult.success.action?.type ?? null,
          failure: bdc.evaluationResult.failure.action?.type ?? null,
        }]])),
    })
  }

  /** Builds the two scenes that list the document's chapters and pages: the root summary and the menu. */
  public summaryScenes(
    document: LearningReadingOrganization,
    mediaSources: ScenarioBuildOptions['mediaSources'],
  ): Readonly<Record<typeof ELCE_SCENARIO.SUMMARY_SCENE | typeof ELCE_SCENARIO.SUMMARY_MENU_SCENE, SightySceneSourceValue>> {
    const { summaryDrawerMotion } = editorSettingsResolver.resolvePlayer().navigation
    return {
      [ELCE_SCENARIO.SUMMARY_SCENE]: buildSummaryScene(document, mediaSources),
      [ELCE_SCENARIO.SUMMARY_MENU_SCENE]: createSummaryMenuScene(document, summaryDrawerMotion),
    }
  }

  /** Builds the serializable reader configuration consumed by exported callbacks. */
  private createScenarioRuntimeData(input: Readonly<{
    document: LearningDocument
    pageIds: readonly string[]
    questionBdcByPage: Readonly<Record<string, string>>
    previewStartPageId: string
    evaluationResultPageIds: readonly string[]
    evaluationResultActions: ElceRuntimeData['evaluationResultActions']
  }>): ElceRuntimeData {
    const { document } = input
    return {
      earlyExitPageIds: pageIdsAllowingEarlyExit(document, new Set(input.pageIds)),
      ...this.organizationData(document),
      questionBdcByPage: input.questionBdcByPage,
      previewStartPageId: input.previewStartPageId,
      evaluationResultPageIds: input.evaluationResultPageIds,
      evaluationResultActions: input.evaluationResultActions,
      bdcTypes: Object.fromEntries(document.bdcs
        .filter((bdc) => bdc.type === BDC_TYPE.QUESTION
          || bdc.type === BDC_TYPE.EVALUATION_RESULT
          || bdc.type === BDC_TYPE.SUMMARY)
        .map((bdc) => [bdc.id, bdc.type])),
    }
  }

  /** Computes navigation and Summary fields from scenario entries and page metadata. */
  public organizationData(document: LearningReadingOrganization) {
    return {
      pageIds: document.scenarioPageIds,
      pagePaths: this.createPagePaths(document, document.scenarioPageIds),
      pageNames: Object.fromEntries(document.pages.map((page) => [page.id, authoredTextToPlainText(page.name)])),
      chapterIds: scenarioChapterIdsInOrder(document.data),
      scenarioEntries: document.data.scenarioEntries,
      pages: Object.fromEntries(document.pages.map((page) => [page.id, {
        chapterId: page.chapterId,
        bdcIds: page.bdcIds,
      }])),
      chapters: Object.fromEntries(document.chapters.map((chapter) => [chapter.id, {
        id: chapter.id,
        name: authoredTextToPlainText(chapter.name),
        type: chapter.type,
        pageIds: chapter.pageIds,
        entries: chapter.entries,
        parentChapterId: scenarioParentChapterId(document.data, chapter.id),
        subtreePageIds: scenarioChapterPageIds(document.data, chapter.id),
        ...(chapter.evaluationThreshold === undefined ? {} : { evaluationThreshold: chapter.evaluationThreshold }),
        ...(chapter.evaluationAttemptLimit === undefined ? {} : { evaluationAttemptLimit: chapter.evaluationAttemptLimit }),
        ...(chapter.evaluationRetryScope === undefined ? {} : { evaluationRetryScope: chapter.evaluationRetryScope }),
      }])),
      summary: {
        title: document.data.summary.title,
        showAtRoot: document.data.summary.showAtRoot,
        endChapterDestination: document.data.summary.endChapterDestination,
        pageContinuationMode: document.data.summary.pageContinuationMode,
        permanentAccess: document.data.summary.permanentAccess,
      },
      profile: {
        fieldPropertyIds: document.data.profile.fieldPropertyIds,
        properties: document.data.profile.properties,
        pageVisibility: Object.fromEntries(document.pages.flatMap((page) => {
          const constraints = learningProfileService.profileVisibilityRulesForPage(document, page.id)
          return constraints.length === 0 ? [] : [[page.id, constraints]]
        })),
        chapterVisibility: Object.fromEntries(document.chapters.flatMap((chapter) => {
          const constraints = learningProfileService.profileVisibilityRulesForChapter(document, chapter.id)
          return constraints.length === 0 ? [] : [[chapter.id, constraints]]
        })),
        readingConstraints: document.data.profile.readingConstraints,
      },
      summaryEntries: buildSummaryEntries(document),
    }
  }

  /** Returns the document order consumed by the content slot and its navigation. */
  private scenarioPageIds(document: LearningReadingSource): readonly string[] {
    return document.scenarioPageIds
  }

  /** Builds the page graph plus the independent summary and profile destinations. */
  private createScenarioViews(
    document: LearningReadingSource,
    firstPageId: string,
    requestedPageId: string | undefined,
    options: ScenarioBuildOptions,
  ): SightyViewGraph<ElceSceneKey, ElceSlotName> {
    const pageIds = this.scenarioPageIds(document)
    const pagePaths = this.createPagePaths(document, pageIds)
    const views: Record<string, SightyGraphView<ElceSceneKey, ElceSlotName>> = Object.fromEntries(
      document.data.scenarioEntries.flatMap((entry) => this.scenarioEntryView(document, entry, firstPageId, pageIds)),
    )
    const collectProfile = learningProfileService.shouldCollectProfile(document.data.profile.fieldPropertyIds, options.testState ?? INITIAL_PROJECT_TEST_STATE)
    const firstPagePath = pagePathFromTable(pagePaths, firstPageId)
    if (pageIds.length === 0) {
      views[ELCE_SCENARIO.EMPTY_ENTRY_VIEW] = {
        view: { slots: { [ELCE_SCENARIO.CONTENT_SLOT]: this.createPageViews(document, [], firstPageId, pageIds) } },
        actions: this.navigationBlockActions(),
      }
    }
    if (document.data.summary.showAtRoot) {
      views[ELCE_SCENARIO.SUMMARY_ENTRY_VIEW] = {
        view: { slots: { [ELCE_SCENARIO.CONTENT_SLOT]: this.createPersistentSceneSlot(ELCE_SCENARIO.SUMMARY_SCENE, ELCE_SCENARIO.CONTENT_SLOT) } },
        actions: {
          [ELCE_EVENTS.NAVIGATION_PREVIOUS]: {},
          [ELCE_EVENTS.NAVIGATION_NEXT]: pageIds.length === 0 ? {} : {
            go: { path: firstPagePath },
            action: ELCE_SCENARIO_HANDLERS.REFRESH_EVALUATION_RESULT,
          },
        },
      }
    }
    if (document.data.profile.fieldPropertyIds.length > 0) {
      views[ELCE_SCENARIO.PROFILE_ENTRY_VIEW] = {
        view: { slots: { [ELCE_SCENARIO.CONTENT_SLOT]: this.createPersistentSceneSlot(ELCE_SCENARIO.PROFILE_FORM_SCENE, ELCE_SCENARIO.CONTENT_SLOT) } },
        actions: this.navigationBlockActions(),
      }
      views[ELCE_SCENARIO.PROFILE_COMPLETE_ENTRY_VIEW] = {
        view: { slots: { [ELCE_SCENARIO.CONTENT_SLOT]: this.createPersistentSceneSlot(ELCE_SCENARIO.PROFILE_COMPLETE_SCENE, ELCE_SCENARIO.CONTENT_SLOT) } },
        actions: this.navigationBlockActions(),
      }
    }

    const start = collectProfile
      ? ELCE_SCENARIO.PROFILE_ENTRY_VIEW
      : requestedPageId === undefined && document.data.summary.showAtRoot
        ? ELCE_SCENARIO.SUMMARY_ENTRY_VIEW
        : pageIds.length === 0
          ? ELCE_SCENARIO.EMPTY_ENTRY_VIEW
          : scenarioEntryViewIdForPage(document, firstPageId)
    return {
      start,
      accessBy: ELCE_SCENARIO_HANDLERS.PAGE_ACCESS,
      exitBy: ELCE_SCENARIO_HANDLERS.PAGE_EXIT,
      actions: {
        [ELCE_EVENTS.PAGE_FINISHED]: { action: ELCE_SCENARIO_HANDLERS.MARK_PAGE_FINISHED },
        [ELCE_EVENTS.QUESTION_ANSWERED]: { action: ELCE_SCENARIO_HANDLERS.RECORD_QUESTION_RESULT },
        [ELCE_EVENTS.PROFILE_CHANGED]: { action: ELCE_SCENARIO_HANDLERS.SAVE_PROFILE_VALUES },
        ...(document.data.profile.fieldPropertyIds.length > 0 ? {
          [ELCE_EVENTS.PROFILE_SUBMIT]: {
            go: { path: contentScenePath(ELCE_SCENARIO.PROFILE_COMPLETE_ENTRY_VIEW) },
            action: ELCE_SCENARIO_HANDLERS.SUBMIT_PROFILE,
          },
        } : {}),
        ...(document.data.summary.showAtRoot ? {
          [ELCE_EVENTS.MENU_SUMMARY]: {
            go: { path: contentScenePath(ELCE_SCENARIO.SUMMARY_ENTRY_VIEW) },
            action: ELCE_SCENARIO_HANDLERS.REFRESH_PRESENTATION,
          },
        } : {}),
      },
      showMode: 'reset',
      onDenied: { path: firstPagePath },
      views,
    }
  }

  /** Creates the Sighty view for one root page or non-empty chapter. */
  private scenarioEntryView(
    document: LearningReadingSource,
    entry: ScenarioEntry,
    firstPageId: string,
    pageIds: readonly string[],
  ): readonly [string, SightyGraphView<ElceSceneKey, ElceSlotName>][] {
    switch (entry.kind) {
      case SCENARIO_ENTRY_KIND.PAGE:
        return [[scenarioEntryViewId(entry), {
          view: {
            slots: {
              [ELCE_SCENARIO.CONTENT_SLOT]: this.createPageViews(document, [entry.pageId], firstPageId, pageIds),
            },
          },
        }]]
      case SCENARIO_ENTRY_KIND.CHAPTER: {
        const chapter = findChapter(document.chapters, entry.chapterId)
        const chapterPageIds = scenarioChapterPageIds(document.data, chapter.id)
        if (chapterPageIds.length === 0) return []
        return [[scenarioEntryViewId(entry), {
          view: {
            slots: {
              [ELCE_SCENARIO.CONTENT_SLOT]: this.createPageViews(document, chapterPageIds, firstPageId, pageIds),
            },
          },
        }]]
      }
    }
  }

  /** Resolves the requested page while keeping document order as fallback. */
  private resolveStartPageId(pageIds: readonly string[], requestedPageId: string | undefined): string {
    if (requestedPageId !== undefined && pageIds.includes(requestedPageId)) return requestedPageId
    return pageIds[0] ?? ELCE_SCENARIO.EMPTY_PAGE
  }

  /** Selects the requested or first profile-unlocked page as a safe route fallback. */
  private resolveAccessibleStartPageId(
    document: LearningReadingSource,
    pageIds: readonly string[],
    preferredPageId: string,
    questionBdcByPage: Readonly<Record<string, string>>,
    testContext: Readonly<Record<string, unknown>>,
    includeReadingConstraints: boolean,
  ): string {
    if (learningProgressionService.pageProfileConstraintsAllowAccess(
      document,
      preferredPageId,
      testContext,
      questionBdcByPage,
      includeReadingConstraints,
    )) return preferredPageId
    return pageIds.find((pageId) => learningProgressionService.pageProfileConstraintsAllowAccess(
      document,
      pageId,
      testContext,
      questionBdcByPage,
      includeReadingConstraints,
    )) ?? preferredPageId
  }

  /** Builds the route table shared by menu actions and presentation refreshes. */
  private createPagePaths(document: LearningReadingOrganization, pageIds: readonly string[]): Readonly<Record<string, string>> {
    return Object.fromEntries([
      ...pageIds.map((pageId) => [pageId, pagePath(document, pageId)]),
      [ELCE_SCENARIO.EMPTY_PAGE, pagePath(document, ELCE_SCENARIO.EMPTY_PAGE)],
    ])
  }

  /** Builds the content graph with one explicit scene view per page. */
  private createPageViews(
    document: LearningReadingSource,
    pageIds: readonly string[],
    requestedPageId?: string,
    scenarioPageIds: readonly string[] = pageIds,
  ): SightyViewGraph<ElceSceneKey, ElceSlotName> {
    const entries: Record<string, SightyGraphView<ElceSceneKey, ElceSlotName>> = Object.fromEntries(pageIds.map((pageId) => {
      const page = document.page(pageId)
      if (page === undefined) throw new Error(`Page introuvable : ${pageId}`)
      return [page.id, {
        view: { scene: `scene-${page.id}` as ElceSceneKey },
        actions: this.createPageNavigationActions(document, page.id, scenarioPageIds),
      }]
    }))
    const firstScenarioPageId = scenarioPageIds[0]
    if (document.data.summary.showAtRoot && firstScenarioPageId !== undefined && pageIds.includes(firstScenarioPageId)) {
      entries[ELCE_SCENARIO.SUMMARY_ENTRY_VIEW] = {
        view: { scene: ELCE_SCENARIO.SUMMARY_SCENE },
        actions: {
          [ELCE_EVENTS.NAVIGATION_PREVIOUS]: {},
          [ELCE_EVENTS.NAVIGATION_NEXT]: {
            go: { path: pagePath(document, firstScenarioPageId) },
            action: ELCE_SCENARIO_HANDLERS.REFRESH_EVALUATION_RESULT,
          },
        },
      }
    }
    const start = requestedPageId !== undefined && pageIds.includes(requestedPageId)
      ? requestedPageId
      : pageIds[0] ?? ELCE_SCENARIO.EMPTY_PAGE
    if (pageIds.length === 0) entries[ELCE_SCENARIO.EMPTY_PAGE] = { view: { scene: `scene-${ELCE_SCENARIO.EMPTY_PAGE}` } }
    return { start, views: entries }
  }

  /** Computes explicit page routes so summary destinations stay outside page order. */
  private createPageNavigationActions(
    document: LearningReadingSource,
    pageId: string,
    pageIds: readonly string[],
  ): Readonly<Record<string, SightyViewAction<ElceSceneKey, ElceSlotName>>> {
    const index = pageIds.indexOf(pageId)
    const previousPageId = index > 0 ? pageIds[index - 1] : undefined
    const nextPageId = index >= 0 ? pageIds[index + 1] : undefined
    const page = document.page(pageId)
    const chapter = page?.chapterId === null || page?.chapterId === undefined
      ? undefined
      : document.chapters.find((candidate) => candidate.id === page.chapterId)
    const pageChapterIds = chapter === undefined
      ? []
      : [...scenarioChapterAncestors(document.data, chapter.id).map((ancestor) => ancestor.id), chapter.id]
    const goesToSummary = pageChapterIds.some((chapterId) => scenarioChapterPageIds(document.data, chapterId).at(-1) === pageId)
      && document.data.summary.endChapterDestination === 'summary'
      && document.data.summary.showAtRoot
    const nextPath = goesToSummary
      ? `${ELCE_SCENARIO.ROOT_VIEW}/${ELCE_SCENARIO.SUMMARY_ENTRY_VIEW}`
      : nextPageId === undefined
        ? undefined
        : pagePath(document, nextPageId)
    const previousPath = previousPageId === undefined
      ? document.data.summary.showAtRoot
        ? `${ELCE_SCENARIO.ROOT_VIEW}/${scenarioEntryViewIdForPage(document, pageId)}/${ELCE_SCENARIO.CONTENT_SLOT}/${ELCE_SCENARIO.SUMMARY_ENTRY_VIEW}`
        : undefined
      : pagePath(document, previousPageId)
    const evaluationResultActions = this.evaluationResultActionRoutes(document, pageId)
    return {
      [ELCE_EVENTS.NAVIGATION_NEXT]: nextPath === undefined ? {} : {
        go: { path: nextPath },
        action: ELCE_SCENARIO_HANDLERS.REFRESH_EVALUATION_RESULT,
      },
      [ELCE_EVENTS.NAVIGATION_PREVIOUS]: previousPath === undefined ? {} : {
        go: { path: previousPath },
        action: ELCE_SCENARIO_HANDLERS.REFRESH_EVALUATION_RESULT,
      },
      ...evaluationResultActions,
    }
  }

  /** Routes configured Result actions: back through the Evaluation chapter's Question pages, or to the root Summary. */
  private evaluationResultActionRoutes(
    document: LearningReadingSource,
    pageId: string,
  ): Readonly<Record<string, SightyViewAction<ElceSceneKey, ElceSlotName>>> {
    const page = document.page(pageId)
    const chapter = page?.chapterId == null
      ? undefined
      : document.chapters.find((candidate) => candidate.id === page.chapterId)
    if (page === undefined || chapter?.type !== CHAPTER_TYPE.EVALUATION) return {}
    const resultBdc = page.bdcIds.flatMap((bdcId) => document.bdc(bdcId) ?? [])
      .find((bdc) => bdc.type === BDC_TYPE.EVALUATION_RESULT && bdc.evaluationResult !== null)
    if (resultBdc?.evaluationResult == null) return {}
    const { failure, success } = resultBdc.evaluationResult
    const menuRoute: Readonly<Record<string, SightyViewAction<ElceSceneKey, ElceSlotName>>> = document.data.summary.showAtRoot
      && (failure.action?.type === EVALUATION_RESULT_ACTION.MENU || success.action?.type === EVALUATION_RESULT_ACTION.MENU)
      ? {
          [ELCE_EVENTS.EVALUATION_RESULT_ACTION]: {
            go: { path: contentScenePath(ELCE_SCENARIO.SUMMARY_ENTRY_VIEW) },
            action: ELCE_SCENARIO_HANDLERS.REFRESH_PRESENTATION,
          },
        }
      : {}
    const firstQuestionPageId = chapter.pageIds.find((chapterPageId) => {
      const questionPage = document.page(chapterPageId)
      return questionPage?.bdcIds.some((bdcId) => document.bdc(bdcId)?.type === BDC_TYPE.QUESTION)
    })
    if (firstQuestionPageId === undefined) return menuRoute
    const go = { path: pagePath(document, firstQuestionPageId) }
    const reset = ['quiz']
    return {
      ...menuRoute,
      ...(resultBdc.evaluationResult.failure.action?.type === EVALUATION_RESULT_ACTION.RETRY ? {
        [ELCE_EVENTS.EVALUATION_RESULT_RETRY]: {
          go,
          reset,
          action: ELCE_SCENARIO_HANDLERS.APPLY_EVALUATION_RESULT_ACTION,
        },
      } : {}),
      ...(resultBdc.evaluationResult.success.action?.type === EVALUATION_RESULT_ACTION.REPLAY ? {
        [ELCE_EVENTS.EVALUATION_RESULT_REPLAY]: {
          go,
          reset,
          action: ELCE_SCENARIO_HANDLERS.APPLY_EVALUATION_RESULT_ACTION,
        },
      } : {}),
    }
  }

  /** Blocks Previous/Next while a non-page destination owns the content slot. */
  private navigationBlockActions(): Readonly<Record<string, SightyViewAction<ElceSceneKey, ElceSlotName>>> {
    return { [ELCE_EVENTS.NAVIGATION_NEXT]: {}, [ELCE_EVENTS.NAVIGATION_PREVIOUS]: {} }
  }

  /** Creates one persistent scene slot under the document layout. */
  private createPersistentSceneSlot(
    sceneKey: ElceSceneKey,
    slotName: ElceSlotName,
  ): SightyViewGraph<ElceSceneKey, ElceSlotName> {
    const viewId = `${slotName}-view`
    return {
      start: viewId,
      views: {
        [viewId]: { view: { scene: sceneKey } },
      },
    }
  }

  /** Mounts the summary menu scene in the layout's persistent menu slot. */
  private createMenuSceneSlot(): SightyViewGraph<ElceSceneKey, ElceSlotName> {
    return this.createPersistentSceneSlot(ELCE_SCENARIO.SUMMARY_MENU_SCENE, ELCE_SCENARIO.MENU_SLOT)
  }

  /** Declares all page routes and presentation events at the document root. */
  private createScenarioActions(
    pageIds: readonly string[],
    pagePaths: Readonly<Record<string, string>>,
  ): Readonly<Record<string, SightyViewAction<ElceSceneKey, ElceSlotName>>> {
    const actions: Record<string, SightyViewAction<ElceSceneKey, ElceSlotName>> = {
      [ELCE_EVENTS.PRESENTATION_REFRESH]: { action: ELCE_SCENARIO_HANDLERS.REFRESH_PRESENTATION },
      [ELCE_EVENTS.MENU_DRAWER_OPEN]: { action: ELCE_SCENARIO_HANDLERS.OPEN_MENU_DRAWER },
      [ELCE_EVENTS.MENU_DRAWER_CLOSE_REQUEST]: { action: ELCE_SCENARIO_HANDLERS.CLOSE_MENU_DRAWER },
    }
    for (const pageId of pageIds) {
      const destination = pagePathFromTable(pagePaths, pageId)
      actions[menuEvent(pageId)] = {
        go: { path: destination },
        action: ELCE_SCENARIO_HANDLERS.REFRESH_EVALUATION_RESULT,
      }
      actions[`${ELCE_EVENTS.PAGE_LINK_PREFIX}${pageId}`] = {
        go: { path: destination },
        action: ELCE_SCENARIO_HANDLERS.REFRESH_EVALUATION_RESULT,
      }
    }
    return actions
  }

  /** Keeps generated identifiers valid as CSS class suffixes. */

}

export const learningScenarioBuilder = new LearningScenarioBuilder()

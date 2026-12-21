import { PAGE_FINISHED_EVENT } from '../../../resources/pages/page-completion/page-completion-events'
import { QUESTION_EVENTS } from '../../../resources/bdcs/question/question-config'
import type { EvaluationResultBranch, EvaluationResultVariable } from '../evaluation/learning-evaluation-config'

export const ELCE_SCENARIO = {
  ROOT_VIEW: 'main',
  LAYOUT_SCENE: 'scene-layout',
  MENU_SCENE: 'scene-menu',
  TITLE_SCENE: 'scene-title',
  NAVIGATION_SCENE: 'scene-navigation',
  MENU_SLOT: 'slot-menu',
  TITLE_SLOT: 'slot-title',
  CONTENT_SLOT: 'slot-content',
  NAVIGATION_SLOT: 'slot-navigation',
  SUMMARY_ENTRY_VIEW: 'summary-root',
  PROFILE_ENTRY_VIEW: 'profile-form',
  SUMMARY_SCENE: 'scene-summary',
  SUMMARY_MENU_SCENE: 'scene-summary-menu',
  SUMMARY_MENU_SLOT: 'slot-summary-menu',
  PROFILE_FORM_SCENE: 'scene-profile-form',
  PROFILE_COMPLETE_SCENE: 'scene-profile-complete',
  PROFILE_COMPLETE_ENTRY_VIEW: 'profile-complete',
  EMPTY_ENTRY_VIEW: 'empty-scenario-entry',
  EMPTY_PAGE: 'empty',
} as const

/** Context key under which Sighty holds the document-derived data read by guards and actions. */
export const ELCE_RUNTIME_DATA_CONTEXT_KEY = 'elceRuntime'

export const ELCE_EVENTS = {
  RUNTIME_INITIALIZE: 'runtime:initialize',
  MENU_PREFIX: 'elce:menu:select:',
  PAGE_LINK_PREFIX: 'elce:page-link:open:',
  MENU_DRAWER_OPEN: 'elce:menu:drawer:open',
  MENU_DRAWER_CLOSE: 'elce:menu:drawer:close',
  MENU_DRAWER_CLOSE_REQUEST: 'elce:menu:drawer:close-request',
  MENU_SUMMARY: 'elce:menu:summary',
  PROFILE_CHANGED: 'elce:profile:changed',
  PROFILE_SUBMIT: 'elce:profile:submit',
  PROFILE_ERROR: 'elce:profile:error',
  NAVIGATION_NEXT: 'elce:navigation:next',
  NAVIGATION_PREVIOUS: 'elce:navigation:previous',
  PAGE_FINISHED: PAGE_FINISHED_EVENT,
  SCENE_END: 'scene:end',
  QUESTION_ANSWERED: QUESTION_EVENTS.ANSWERED,
  QUESTION_RESET: QUESTION_EVENTS.RESET,
  QUESTION_RESTORE: QUESTION_EVENTS.RESTORE,
  EVALUATION_RESULT_SUCCESS: 'elce:evaluation:result:success',
  EVALUATION_RESULT_FAILURE: 'elce:evaluation:result:failure',
  EVALUATION_RESULT_ACTION: 'elce:evaluation:result:action',
  EVALUATION_RESULT_RETRY: 'elce:evaluation:result:retry',
  EVALUATION_RESULT_REPLAY: 'elce:evaluation:result:replay',
  PRESENTATION_REFRESH: 'elce:presentation:refresh',
  PRESENTATION_MENU: 'elce:presentation:menu',
  PRESENTATION_MENU_PAGE_PREFIX: 'elce:presentation:menu-page:',
  PRESENTATION_CHAPTER_TITLE_PREFIX: 'elce:presentation:chapter-title:',
  /** Puts every summary entry in its locked state with one event instead of one event per entry. */
  PRESENTATION_MENU_ALL_LOCKED: 'elce:presentation:menu-all-locked',
  /** Puts every summary entry back in the state its scene is authored with. */
  PRESENTATION_MENU_ALL_AUTHORED: 'elce:presentation:menu-all-authored',
  PRESENTATION_CHAPTER_STATUS_PREFIX: 'elce:presentation:chapter-status:',
  PRESENTATION_TITLE: 'elce:presentation:title',
  PRESENTATION_NAVIGATION_PREVIOUS: 'elce:presentation:navigation-previous',
  PRESENTATION_NAVIGATION_NEXT: 'elce:presentation:navigation-next',
  PRESENTATION_NAVIGATION_STATUS: 'elce:presentation:navigation-status',
  PRESENTATION_MENU_SUMMARY: 'elce:presentation:menu-summary',
} as const

/** Names the per-variable scene event emitted for a completed Evaluation branch. */
export function evaluationResultVariableEventName(branch: EvaluationResultBranch, variable: EvaluationResultVariable): string {
  const branchEvent = branch === 'success' ? ELCE_EVENTS.EVALUATION_RESULT_SUCCESS : ELCE_EVENTS.EVALUATION_RESULT_FAILURE
  return `${branchEvent}:variable:${variable}`
}

export const ELCE_SCENARIO_HANDLERS = {
  REFRESH_PRESENTATION: 'action:elce:refresh-presentation',
  OPEN_MENU_DRAWER: 'action:elce:open-menu-drawer',
  CLOSE_MENU_DRAWER: 'action:elce:close-menu-drawer',
  MARK_PAGE_FINISHED: 'action:elce:mark-page-finished',
  RECORD_QUESTION_RESULT: 'action:elce:record-question-result',
  REFRESH_EVALUATION_RESULT: 'action:elce:refresh-evaluation-result',
  APPLY_EVALUATION_RESULT_ACTION: 'action:elce:apply-evaluation-result-action',
  NAVIGATE_SCORM_CHAPTER: 'action:elce:navigate-scorm-chapter',
  SAVE_PROFILE_VALUES: 'action:elce:save-profile-values',
  SUBMIT_PROFILE: 'action:elce:submit-profile',
  PAGE_ACCESS: 'guard:elce:page-access',
  PAGE_EXIT: 'guard:elce:page-exit',
} as const

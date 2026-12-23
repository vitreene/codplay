import type { QuizHuntResultPage } from './quiz-hunt-workspace'

/** Transient selections that belong to the Quiz Hunt authoring workspace. */
export interface QuizHuntWorkspaceState {
  readonly summarySettingsOpen: boolean
  readonly introductionFolderOpen: boolean
  readonly resultPage: QuizHuntResultPage
  readonly previewError: string | null
}

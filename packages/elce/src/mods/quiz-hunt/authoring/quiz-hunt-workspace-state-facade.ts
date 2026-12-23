import { Store } from '../../../core/state/store'
import type { QuizHuntWorkspaceState } from './quiz-hunt-workspace-state-types'

/** Holds the Quiz Hunt workspace selections and preview status for one mounted editor. */
export function createQuizHuntWorkspaceState(summarySettingsOpen: boolean) {
  return new Store<QuizHuntWorkspaceState>({
    summarySettingsOpen,
    introductionFolderOpen: false,
    resultPage: null,
    previewError: null,
  })
}

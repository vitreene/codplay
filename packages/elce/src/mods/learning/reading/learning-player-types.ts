import type { LearningDocument } from '../document/learning-document'
import type { CodPlayOptions } from 'codplay'
import type { MediaId, PageId } from '../../../core/document/content-document-types'
import type { ProjectTestState } from './learning-test-state-types'
import type { ElceScormProgressSink } from '../../../scorm/scorm-types'
import type { PageSceneCache } from '../../../core/reading/page-scene-cache'
import type { EvaluationResultBranch } from '../evaluation/learning-evaluation-config'
import type { PreviewAccessMode } from './learning-scenario-types'

export type LearningPlayerOptions = Readonly<{
  readonly stage: HTMLElement
  readonly document: LearningDocument
  readonly adminStylesheet?: string
  readonly startPageId?: PageId
  readonly mediaSources?: Readonly<Record<MediaId, string>>
  readonly sceneCache?: PageSceneCache
  readonly frameScheduler?: CodPlayOptions['frameScheduler']
  readonly testState?: ProjectTestState
  readonly previewAccessMode?: PreviewAccessMode
  readonly visitorResumePageId?: PageId
  readonly previewEvaluationResultBranch?: EvaluationResultBranch
  readonly scormSession?: ElceScormProgressSink
  readonly onTestStateChange?: (state: ProjectTestState) => void
  readonly onPageChange?: (pageId: PageId) => void
  readonly onLog?: (message: string, level?: 'info' | 'warn' | 'error') => void
}>

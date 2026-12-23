import type { CardEditCommand } from '../../../resources/bdcs/card/authoring/card-command-types'
import type { QuestionEditCommand } from '../../../resources/bdcs/question/authoring/question-command-types'
import type { SectionContent } from '../../../resources/bdcs/section/domain/section-types'
import type { QuizHuntGroup, QuizHuntSettings } from '../document/quiz-hunt-document-types'

/** Lists every Quiz Hunt authoring command routed through the unit processor. */
export type QuizHuntCommand =
  | Readonly<{ type: 'document.rename'; name: string }>
  | Readonly<{ type: 'chapter.rename'; chapterId: string; name: string }>
  | Readonly<{ type: 'page.rename'; pageId: string; name: string }>
  | Readonly<{ type: 'page.create'; chapterId: string | null; name: string }>
  | Readonly<{ type: 'page.delete'; pageId: string }>
  | Readonly<{ type: 'page.color.set'; pageId: string; colorId: string | null }>
  | Readonly<{ type: 'page.mandatory.set'; pageId: string; mandatory: boolean }>
  | Readonly<{ type: 'group.set'; group: QuizHuntGroup }>
  | Readonly<{ type: 'group.delete'; colorId: string }>
  | Readonly<{ type: 'settings.update'; settings: Partial<Omit<QuizHuntSettings, 'groups' | 'successCardBdcId' | 'failureCardBdcId'>> }>
  | Readonly<{ type: 'section.create'; pageId: string; index: number }>
  | Readonly<{ type: 'section.delete'; bdcId: string }>
  | Readonly<{ type: 'section.update'; bdcId: string; section: SectionContent }>
  | Readonly<{ type: 'bdc.move'; bdcId: string; pageId: string; index: number }>
  | QuestionEditCommand
  | CardEditCommand

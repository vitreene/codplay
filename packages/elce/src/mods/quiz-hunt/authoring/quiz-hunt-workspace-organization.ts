import type { UnitStore } from '../../../core/units/unit-store'
import { unitKindOf } from '../../../core/units/unit-key'
import type { QuizHuntChapter, QuizHuntPage, QuizHuntRootEntry } from '../document/quiz-hunt-document-types'
import { chapterScenarioUnitKey, QUIZ_HUNT_UNIT_KIND, ROOT_SCENARIO_KEY } from '../units/quiz-hunt-unit-types'
import type { QuizHuntChapterUnit } from '../units/quiz-hunt-unit-types'

/** Reads the organization panel only when its scenario, chapters or pages change. */
export class QuizHuntWorkspaceOrganization {
  /** The current store subscription, released on project change or disposal. */
  private stop: (() => void) | undefined
  /** The unit store of the current project. */
  private units: UnitStore | undefined
  /** The latest organization read, shared by successive edits to BDCs. */
  private cached: Readonly<{
    pages: readonly QuizHuntPage[]
    chapters: readonly QuizHuntChapter[]
    scenarioEntries: readonly QuizHuntRootEntry[]
  }> | undefined

  /** Returns the current organization, without traversing it on unrelated edits. */
  public read(units: UnitStore) {
    if (this.units !== units) {
      this.dispose()
      this.units = units
      this.stop = units.onCommit(({ changes }) => {
        if (changes.some(({ key }) => {
          const kind = unitKindOf(key)
          return kind === QUIZ_HUNT_UNIT_KIND.SCENARIO || kind === QUIZ_HUNT_UNIT_KIND.CHAPTER || kind === QUIZ_HUNT_UNIT_KIND.PAGE
        })) this.cached = undefined
      })
    }
    return this.cached ??= {
      pages: units.keysOfKind(QUIZ_HUNT_UNIT_KIND.PAGE).map((key) => units.read(key) as QuizHuntPage),
      chapters: units.keysOfKind(QUIZ_HUNT_UNIT_KIND.CHAPTER).map((key) => {
        const chapter = units.read(key) as QuizHuntChapterUnit
        return { ...chapter, pageIds: units.read(chapterScenarioUnitKey(chapter.id)) as QuizHuntChapter['pageIds'] }
      }),
      scenarioEntries: units.read(ROOT_SCENARIO_KEY) as readonly QuizHuntRootEntry[],
    }
  }

  /** Releases the cached organization and its subscription. */
  public dispose(): void {
    this.stop?.()
    this.stop = undefined
    this.units = undefined
    this.cached = undefined
  }
}

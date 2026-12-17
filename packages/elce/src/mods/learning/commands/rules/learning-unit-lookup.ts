import type { UnitReader } from '../../../../core/units/unit-types'
import { CHAPTER_TYPE } from '../../organization/learning-organization-config'
import type { LearningBdc, LearningChapter, LearningPage } from '../../document/learning-document-types'
import { CATALOG_UNIT_KEY, ROOT_SCENARIO_KEY, bdcUnitKey, chapterScenarioUnitKey, chapterUnitKey, mediaUnitKey, pageUnitKey } from '../../units/learning-unit-types'
import type { LearningCatalogUnit } from '../../units/learning-unit-types'
import type { BdcPlacementLookup } from './bdc-relation-checks'
import type { ScenarioLookup } from './scenario-checks'

/** Lets the checks read pages, BDCs, media, scenario entries and the catalog straight from the units. */
export function createUnitLookup(reader: UnitReader): BdcPlacementLookup & ScenarioLookup {
  return {
    page: (pageId) => reader.read(pageUnitKey(pageId)) as LearningPage | undefined,
    bdc: (bdcId) => reader.read(bdcUnitKey(bdcId)) as LearningBdc | undefined,
    media: (mediaId) => reader.read(mediaUnitKey(mediaId)) as ReturnType<BdcPlacementLookup['media']>,
    pageBelongsToEvaluationChapter: (page) => {
      if (page.chapterId === null) return false
      const chapter = reader.read(chapterUnitKey(page.chapterId)) as Omit<LearningChapter, 'entries'> | undefined
      return chapter?.type === CHAPTER_TYPE.EVALUATION
    },
    isInCatalog: (bdcId) => (reader.read(CATALOG_UNIT_KEY) as LearningCatalogUnit).bdcIds.includes(bdcId),
    isPageInCatalog: (pageId) => (reader.read(CATALOG_UNIT_KEY) as LearningCatalogUnit).pageIds.includes(pageId),
    entriesOf: (parentChapterId) => reader.read(parentChapterId === null ? ROOT_SCENARIO_KEY : chapterScenarioUnitKey(parentChapterId)) as ReturnType<ScenarioLookup['entriesOf']>,
  }
}

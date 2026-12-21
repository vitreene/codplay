import type { LearningDocument } from '../document/learning-document'
import type { UnitKey } from '../../../core/units/unit-types'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import { LEARNING_UNIT_KIND } from '../units/learning-unit-types'
import { CAROUSEL_BDC_TYPE, CAROUSEL_PLAYBACK_MODE } from '../../../resources/bdcs/carousel/carousel-config'
import type { LearningPagePlayback } from './navigation-remote/learning-navigation-remote'
import { LearningSceneDependencyIndex } from './learning-scene-dependency-index'

/** What a document change replaces in the running player. */
export type LearningSceneUpdate = Readonly<{
  /** Pages whose scene is rebuilt (an unchanged cache signature keeps the installed scene). */
  pageIds: readonly string[]
  /** Pages that entered the scenario: their scene and view are added. */
  addedPageIds: readonly string[]
  /** Pages that left the scenario: their view and scene are removed. */
  removedPageIds: readonly string[]
  /** True when a structural change requires rebuilding scenes that list the pages and chapters. */
  summaryScenesChanged: boolean
  /** True when pages, chapters or their order changed: the view graph is compared and updated. */
  structural: boolean
}>

/** Lists the narrated Carousel pages, whose playback the navigation remote binds once at start. */
export function createPlaybackBySceneKey(document: LearningDocument): LearningPagePlayback {
  const bdcById = new Map(document.bdcs.map((bdc) => [bdc.id, bdc]))
  return Object.fromEntries(document.pages.flatMap((page) => {
    const pageBdcs = page.bdcIds.flatMap((bdcId) => bdcById.get(bdcId) ?? [])
    const hasNarratedAvatar = pageBdcs.some((bdc) => bdc.avatar?.take != null)
    const carousel = pageBdcs.find((bdc) => bdc.type === CAROUSEL_BDC_TYPE)?.carousel
    if (!hasNarratedAvatar || carousel == null) return []
    return [[`scene-${page.id}`, { autoStart: carousel.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC }]]
  }))
}

/**
 * Decides whether a set of changed units can be applied to a running player by replacing
 * page scenes, and which ones. A change that touches anything else is structural: the
 * caller rebuilds the whole player (`temp`, removed once structural gestures are handled
 * by view operations).
 */
export class LearningSceneUpdatePlanner {
  /** Returns the scenes to replace, or `undefined` when the change needs a full rebuild. */
  public plan(
    previous: LearningDocument,
    next: LearningDocument,
    unitKeys: readonly UnitKey[],
  ): LearningSceneUpdate | undefined {
    const kinds = new Set(unitKeys.map((key) => unitKindOf(key)))
    if (kinds.has(LEARNING_UNIT_KIND.DOCUMENT)) return undefined
    const contentKeys = unitKeys.filter((key) => [LEARNING_UNIT_KIND.PAGE, LEARNING_UNIT_KIND.BDC, LEARNING_UNIT_KIND.MEDIA].includes(unitKindOf(key) as 'page'))
    const titleOnlyPageKeys = new Set(contentKeys.filter((key) => {
      if (unitKindOf(key) !== LEARNING_UNIT_KIND.PAGE) return false
      const pageId = unitIdOf(key)
      const before = previous.pages.find((page) => page.id === pageId)
      const after = next.pages.find((page) => page.id === pageId)
      return before !== undefined && after !== undefined && before.name !== after.name && sameExceptName(before, after)
    }))
    const titleOnlyChapterKeys = new Set(unitKeys.filter((key) => {
      if (unitKindOf(key) !== LEARNING_UNIT_KIND.CHAPTER) return false
      const chapterId = unitIdOf(key)
      const before = previous.chapters.find((chapter) => chapter.id === chapterId)
      const after = next.chapters.find((chapter) => chapter.id === chapterId)
      return before !== undefined && after !== undefined && before.name !== after.name && sameExceptName(before, after)
    }))
    const sceneContentKeys = contentKeys.filter((key) => !titleOnlyPageKeys.has(key))
    const organizationKeys = unitKeys.filter((key) => !contentKeys.includes(key) && !titleOnlyChapterKeys.has(key))
    const previousPageIds = previous.scenarioPageIds
    const nextPageIds = next.scenarioPageIds
    const nextPageIdSet = new Set(nextPageIds)
    const previousPageIdSet = new Set(previousPageIds)
    const addedPageIds = nextPageIds.filter((pageId) => !previousPageIdSet.has(pageId))
    const removedPageIds = previousPageIds.filter((pageId) => !nextPageIdSet.has(pageId))
    const structural = organizationKeys.length > 0 || addedPageIds.length > 0 || removedPageIds.length > 0
      || previousPageIds.some((pageId, index) => pageId !== nextPageIds[index])
    const previousIndex = new LearningSceneDependencyIndex(previous)
    const nextIndex = new LearningSceneDependencyIndex(next)
    const previousAffected = previousIndex.pageIdsOf(sceneContentKeys)
    const nextAffected = nextIndex.pageIdsOf(sceneContentKeys)
    if (previousAffected === undefined || nextAffected === undefined) return undefined
    const pageIds = new Set([...previousAffected, ...nextAffected, ...addedPageIds].filter((pageId) => nextPageIdSet.has(pageId)))
    for (const key of organizationKeys) {
      const chapterId = unitKindOf(key) === LEARNING_UNIT_KIND.CHAPTER ? unitIdOf(key) : undefined
      if (chapterId === undefined) continue
      for (const page of next.pages) if (page.chapterId === chapterId && nextPageIdSet.has(page.id)) pageIds.add(page.id)
    }
    const summaryScenesChanged = structural
    if (summaryScenesChanged) {
      for (const pageId of nextIndex.summaryPageIds) pageIds.add(pageId)
    }
    const playbackBefore = createPlaybackBySceneKey(previous)
    const playbackAfter = createPlaybackBySceneKey(next)
    const playbackChanged = [...pageIds, ...removedPageIds].some((pageId) => {
      const before = playbackBefore[`scene-${pageId}`]
      const after = playbackAfter[`scene-${pageId}`]
      return before?.autoStart !== after?.autoStart
    })
    if (playbackChanged) return undefined
    return { pageIds: [...pageIds], addedPageIds, removedPageIds, summaryScenesChanged, structural }
  }
}

/** Compares a page or chapter after removing the title field from its shape. */
function sameExceptName<T extends Readonly<{ name: unknown }>>(before: T, after: T): boolean {
  return JSON.stringify({ ...before, name: null }) === JSON.stringify({ ...after, name: null })
}

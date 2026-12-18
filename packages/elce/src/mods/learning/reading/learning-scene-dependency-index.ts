import { BDC_TYPE } from '../learning-definition'
import type { LearningDocument } from '../document/learning-document'
import type { LearningBdc } from '../document/learning-document-types'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import type { UnitKey } from '../../../core/units/unit-types'
import { LEARNING_UNIT_KIND } from '../units/learning-unit-types'

/** Lists the media a BDC reads while its page scene is built. */
export function bdcMediaIds(bdc: LearningBdc): readonly string[] {
  switch (bdc.type) {
    case BDC_TYPE.AVATAR:
      return bdc.avatar?.take == null ? [] : [bdc.avatar.take.audioMediaId]
    case BDC_TYPE.CARD:
      return bdc.card?.mediaId == null ? [] : [bdc.card.mediaId]
    case BDC_TYPE.QUESTION:
      return bdc.question?.mediaId == null ? [] : [bdc.question.mediaId]
    default:
      return []
  }
}

/**
 * Answers, for one document, which page scenes read a given unit. A page scene reads its
 * page, the BDCs of that page and their descendants, and the media those BDCs reference.
 * The index is read-only and rebuilt from the document each time the document changes.
 */
export class LearningSceneDependencyIndex {
  /** Pages of the scenario, the only ones that have a scene. */
  private readonly scenePageIds = new Set<string>()
  /** Page ids of the scenario, keyed by themselves. */
  private readonly pageIdByPage = new Map<string, string>()
  /** Root page of each BDC that belongs to a scenario page. */
  private readonly pageIdsByBdc = new Map<string, string>()
  /** Pages whose scene reads each media. */
  private readonly pageIdsByMedia = new Map<string, Set<string>>()
  /** Pages that hold a Summary BDC. */
  private readonly summaryPageIdSet = new Set<string>()

  /** Indexes the scenario pages of the document, each BDC under its root page. */
  public constructor(document: LearningDocument) {
    const bdcById = new Map(document.bdcs.map((bdc) => [bdc.id, bdc]))
    const rootPageOf = (bdc: LearningBdc): string | undefined => {
      let current = bdc
      while (current.parentBdcId !== null) {
        const parent = bdcById.get(current.parentBdcId)
        if (parent === undefined) return undefined
        current = parent
      }
      return current.pageId ?? undefined
    }
    for (const pageId of document.scenarioPageIds) {
      this.scenePageIds.add(pageId)
      this.pageIdByPage.set(pageId, pageId)
    }
    for (const bdc of document.bdcs) {
      const pageId = rootPageOf(bdc)
      if (pageId === undefined || !this.scenePageIds.has(pageId)) continue
      this.pageIdsByBdc.set(bdc.id, pageId)
      if (bdc.type === BDC_TYPE.SUMMARY) this.summaryPageIdSet.add(pageId)
      for (const mediaId of bdcMediaIds(bdc)) {
        const pageIds = this.pageIdsByMedia.get(mediaId) ?? new Set<string>()
        pageIds.add(pageId)
        this.pageIdsByMedia.set(mediaId, pageIds)
      }
    }
  }

  /** Lists the pages whose scene shows the summary, and so reads the names of every page. */
  public get summaryPageIds(): ReadonlySet<string> {
    return this.summaryPageIdSet
  }

  /**
   * Returns the pages whose scene reads at least one of the keys. A key of a kind that is
   * not read by a single page scene (document, chapter, scenario, catalog) yields `undefined`:
   * its consumers are not indexed, so the caller must treat the change as structural.
   */
  public pageIdsOf(keys: readonly UnitKey[]): ReadonlySet<string> | undefined {
    const pageIds = new Set<string>()
    for (const key of keys) {
      const id = unitIdOf(key)
      switch (unitKindOf(key)) {
        case LEARNING_UNIT_KIND.PAGE: {
          const pageId = id === undefined ? undefined : this.pageIdByPage.get(id)
          if (pageId !== undefined) pageIds.add(pageId)
          break
        }
        case LEARNING_UNIT_KIND.BDC: {
          const pageId = id === undefined ? undefined : this.pageIdsByBdc.get(id)
          if (pageId !== undefined) pageIds.add(pageId)
          break
        }
        case LEARNING_UNIT_KIND.MEDIA:
          for (const pageId of (id === undefined ? undefined : this.pageIdsByMedia.get(id)) ?? []) pageIds.add(pageId)
          break
        default:
          return undefined
      }
    }
    return pageIds
  }
}

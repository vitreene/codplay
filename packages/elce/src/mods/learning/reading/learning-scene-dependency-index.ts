import { BDC_TYPE } from '../learning-definition'
import type { LearningDocument } from '../document/learning-document'
import type { LearningBdc, LearningPage } from '../document/learning-document-types'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import type { ChangeBatch, UnitKey, UnitReader } from '../../../core/units/unit-types'
import { bdcUnitKey, LEARNING_UNIT_KIND, pageUnitKey } from '../units/learning-unit-types'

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

/** Indexes the BDC descendants and media read by each scenario page scene. */
export class LearningSceneDependencyIndex {
  /** Pages represented by scenes in the authored scenario. */
  private scenePageIds: ReadonlySet<string>
  /** Direct children of a BDC, including those outside the scenario. */
  private readonly childrenByParent = new Map<string, Set<string>>()
  /** Root scene page of a BDC, including nested BDCs. */
  private readonly pageByBdc = new Map<string, string>()
  /** Scenario pages whose BDCs refer to each media. */
  private readonly pagesByMedia = new Map<string, Set<string>>()
  /** Current BDC and media dependencies for removing and rebuilding a single page index. */
  private readonly dependenciesByPage = new Map<string, { bdcs: readonly LearningBdc[]; mediaIds: ReadonlySet<string> }>()
  /** Scenario pages that contain a Summary BDC. */
  private readonly summaryPageIdSet = new Set<string>()

  /** Indexes the scenario once, when an initial document or a new scenario is installed. */
  public constructor(document: LearningDocument) {
    this.scenePageIds = new Set(document.scenarioPageIds)
    for (const bdc of document.bdcs) this.addChild(bdc)
    for (const pageId of this.scenePageIds) {
      this.indexPage(pageId, document.page(pageId), (id) => document.bdc(id))
    }
  }

  /** Lists the pages containing a Summary BDC. */
  public get summaryPageIds(): ReadonlySet<string> {
    return this.summaryPageIdSet
  }

  /** Returns the BDCs read by one page, including its descendants. */
  public bdcsOf(pageId: string): readonly LearningBdc[] {
    return this.dependenciesByPage.get(pageId)?.bdcs ?? []
  }

  /** Updates only the affected pages after the unit store applies a content batch. */
  public applyContent(reader: UnitReader, batch: ChangeBatch, nextScenePageIds = this.scenePageIds): ReadonlySet<string> {
    const pageIds = new Set(batch.changes.flatMap(({ key }) => [...(this.pageIdsOf([key]) ?? [])]))
    if (nextScenePageIds !== this.scenePageIds) {
      for (const id of nextScenePageIds) if (!this.scenePageIds.has(id)) pageIds.add(id)
      for (const id of this.scenePageIds) if (!nextScenePageIds.has(id)) pageIds.add(id)
      this.scenePageIds = nextScenePageIds
    }
    const bdc = (id: string) => reader.read(bdcUnitKey(id)) as LearningBdc | undefined
    for (const change of batch.changes) {
      if (unitKindOf(change.key) !== LEARNING_UNIT_KIND.BDC) continue
      const before = change.before as LearningBdc | undefined
      const after = change.after as LearningBdc | undefined
      if (before?.parentBdcId != null && before.parentBdcId !== after?.parentBdcId) {
        this.removeMember(this.childrenByParent, before.parentBdcId, before.id)
      }
      if (after === undefined) continue
      this.addChild(after)
      let root: LearningBdc | undefined = after
      while (root?.parentBdcId != null) root = bdc(root.parentBdcId)
      if (root?.pageId != null && this.scenePageIds.has(root.pageId)) pageIds.add(root.pageId)
    }
    // Clear old links before indexing any new ones: a descendant can move between two pages.
    for (const pageId of pageIds) {
      const previous = this.dependenciesByPage.get(pageId)
      for (const item of previous?.bdcs ?? []) this.pageByBdc.delete(item.id)
      for (const mediaId of previous?.mediaIds ?? []) this.removeMember(this.pagesByMedia, mediaId, pageId)
      this.summaryPageIdSet.delete(pageId)
      this.dependenciesByPage.delete(pageId)
    }
    for (const pageId of pageIds) {
      if (!this.scenePageIds.has(pageId)) continue
      this.indexPage(pageId, reader.read(pageUnitKey(pageId)) as LearningPage | undefined, bdc)
    }
    return pageIds
  }

  /** Returns pages that depend on a key, or undefined for a change to the scenario or document. */
  public pageIdsOf(keys: readonly UnitKey[]): ReadonlySet<string> | undefined {
    const pageIds = new Set<string>()
    for (const key of keys) {
      const id = unitIdOf(key)
      if (id === undefined) return undefined
      switch (unitKindOf(key)) {
        case LEARNING_UNIT_KIND.PAGE:
          if (this.scenePageIds.has(id)) pageIds.add(id)
          break
        case LEARNING_UNIT_KIND.BDC: {
          const pageId = this.pageByBdc.get(id)
          if (pageId !== undefined) pageIds.add(pageId)
          break
        }
        case LEARNING_UNIT_KIND.MEDIA:
          for (const pageId of this.pagesByMedia.get(id) ?? []) pageIds.add(pageId)
          break
        default:
          return undefined
      }
    }
    return pageIds
  }

  /** Records the current tree and media dependencies of one page. */
  private indexPage(pageId: string, page: LearningPage | undefined, readBdc: (id: string) => LearningBdc | undefined): void {
    const bdcs: LearningBdc[] = []
    const mediaIds = new Set<string>()
    const visit = (id: string): void => {
      const bdc = readBdc(id)
      if (bdc === undefined) return
      this.pageByBdc.set(id, pageId)
      bdcs.push(bdc)
      if (bdc.type === BDC_TYPE.SUMMARY) this.summaryPageIdSet.add(pageId)
      for (const mediaId of bdcMediaIds(bdc)) mediaIds.add(mediaId)
      for (const childId of this.childrenByParent.get(id) ?? []) visit(childId)
    }
    for (const bdcId of page?.bdcIds ?? []) visit(bdcId)
    for (const mediaId of mediaIds) {
      const pages = this.pagesByMedia.get(mediaId) ?? new Set<string>()
      pages.add(pageId)
      this.pagesByMedia.set(mediaId, pages)
    }
    this.dependenciesByPage.set(pageId, { bdcs, mediaIds })
  }

  /** Records the parent of a nested BDC. */
  private addChild(bdc: LearningBdc): void {
    if (bdc.parentBdcId === null) return
    const children = this.childrenByParent.get(bdc.parentBdcId) ?? new Set<string>()
    children.add(bdc.id)
    this.childrenByParent.set(bdc.parentBdcId, children)
  }

  /** Removes one reverse link and drops an empty entry. */
  private removeMember(index: Map<string, Set<string>>, id: string, member: string): void {
    const entries = index.get(id)
    entries?.delete(member)
    if (entries?.size === 0) index.delete(id)
  }
}

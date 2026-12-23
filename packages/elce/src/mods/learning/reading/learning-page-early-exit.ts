import type { LearningDocument } from '../document/learning-document'
import type { LearningPage } from '../document/learning-document-types'

/** Resolves the page setting, using inline links as its default value. */
export function pageAllowsEarlyExit(document: Pick<LearningDocument, 'bdcs'>, page: LearningPage): boolean {
  return page.allowEarlyExit ?? pageContainsInlinePageLink(document, page)
}

/** Checks page BDCs and their nested BDC children for an internal page link. */
export function pageContainsInlinePageLink(document: Pick<LearningDocument, 'bdcs'>, page: LearningPage): boolean {
  return new InlinePageLinkIndex(document).pageContains(page)
}

/**
 * Lists the pages of a set that allow early exit, indexing the BDC tree once for all of them:
 * the check of each page then reads its own BDCs instead of scanning the document.
 */
export function pageIdsAllowingEarlyExit(document: LearningDocument, pageIds: ReadonlySet<string>): readonly string[] {
  const index = new InlinePageLinkIndex(document)
  return document.pages
    .filter((page) => pageIds.has(page.id) && (page.allowEarlyExit ?? index.pageContains(page)))
    .map((page) => page.id)
}

/** Indexes the BDC tree of a document: records by id and children by parent. */
class InlinePageLinkIndex {
  /** BDC records by id. */
  private readonly bdcById = new Map<string, LearningDocument['bdcs'][number]>()
  /** Child BDC ids by parent BDC id. */
  private readonly childrenByParent = new Map<string, string[]>()

  /** Indexes every BDC of the document once. */
  public constructor(document: Pick<LearningDocument, 'bdcs'>) {
    for (const bdc of document.bdcs) {
      this.bdcById.set(bdc.id, bdc)
      if (bdc.parentBdcId === null) continue
      const children = this.childrenByParent.get(bdc.parentBdcId) ?? []
      children.push(bdc.id)
      this.childrenByParent.set(bdc.parentBdcId, children)
    }
  }

  /** Tells whether one page's BDCs or their nested children hold a Tiptap page-link label. */
  public pageContains(page: LearningPage): boolean {
    const visited = new Set<string>()
    const visitBdc = (bdcId: string): boolean => {
      if (visited.has(bdcId)) return false
      visited.add(bdcId)
      const bdc = this.bdcById.get(bdcId)
      if (bdc === undefined) return false
      if (containsPageLinkLabel(bdc)) return true
      return (this.childrenByParent.get(bdcId) ?? []).some(visitBdc)
    }
    return page.bdcIds.some(visitBdc)
  }
}

/** Searches a serialized BDC value for a Tiptap page-link label. */
function containsPageLinkLabel(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsPageLinkLabel)
  if (!isRecord(value)) return false
  if (value.type === 'pageLinkLabel') return true
  return Object.values(value).some(containsPageLinkLabel)
}

/** Narrows JSON-compatible model values to plain records. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

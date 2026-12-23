import type { UnitReader } from '../../../core/units/unit-types'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import type { ChangeBatch } from '../../../core/units/unit-types'
import type { UnitStore } from '../../../core/units/unit-store'
import type { QuizHuntDocument, QuizHuntPage } from '../document/quiz-hunt-document-types'
import type { QuizHuntChapterUnit, QuizHuntDocumentUnit } from '../units/quiz-hunt-unit-types'
import { chapterScenarioUnitKey, QUIZ_HUNT_UNIT_KIND } from '../units/quiz-hunt-unit-types'

type BankRole = QuizHuntDocument['chapters'][number]['type'] | null

interface PageRecord {
  readonly page: QuizHuntPage
  readonly role: BankRole
  readonly questionOrder: number | null
}

/** Indexes Quiz Hunt relationships so a command follows references instead of scanning the document. */
export class QuizHuntUnitIndex {
  /** Chapter metadata used to classify page roles. */
  private readonly chapters = new Map<string, QuizHuntChapterUnit>()
  /** Page records in the derived relationship indexes. */
  private readonly pages = new Map<string, PageRecord>()
  /** Page ids grouped by color id. */
  private readonly pageIdsByColor = new Map<string, Set<string>>()
  /** Page ids grouped by normalized authored title. */
  private readonly pageIdsByTitle = new Map<string, Set<string>>()
  /** Counts of finale pages grouped by color id. */
  private readonly finalColorCounts = new Map<string, number>()
  /** Ordered mandatory question positions grouped by color id. */
  private readonly mandatoryQuestionOrders = new Map<string, number[]>()
  /** Stable question-bank position for each page id. */
  private readonly questionOrderByPage = new Map<string, number>()
  /** Media ids referenced by each BDC id. */
  private readonly mediaIdsByBdc = new Map<string, Set<string>>()
  /** BDC ids grouped by referenced media id. */
  private readonly bdcIdsByMedia = new Map<string, Set<string>>()
  /** Direct child BDC ids grouped by parent BDC id. */
  private readonly childBdcIds = new Map<string, Set<string>>()
  /** Parent BDC id for each indexed BDC. */
  private readonly parentBdcById = new Map<string, string>()
  /** Next stable question-bank position assigned to a newly encountered page. */
  private nextQuestionOrder = 0

  /** Builds the derived indexes once when a Quiz Hunt unit store first receives a command. */
  public constructor(reader: UnitReader) {
    for (const key of reader.keysOfKind(QUIZ_HUNT_UNIT_KIND.CHAPTER)) {
      const chapter = reader.read(key) as QuizHuntChapterUnit
      this.chapters.set(chapter.id, chapter)
      if (chapter.type !== 'questions') continue
      const pageIds = reader.read(chapterScenarioUnitKey(chapter.id)) as readonly string[]
      for (const pageId of pageIds) this.questionOrderByPage.set(pageId, this.nextQuestionOrder++)
    }
    for (const key of reader.keysOfKind(QUIZ_HUNT_UNIT_KIND.PAGE)) {
      const page = reader.read(key) as QuizHuntPage
      this.addPage(page)
    }
    for (const key of reader.keysOfKind(QUIZ_HUNT_UNIT_KIND.BDC)) {
      this.addBdc(reader.read(key) as QuizHuntDocument['bdcs'][number])
    }
  }

  /** Connects the indexes to later command, Undo, Redo and server patch commits. */
  public observe(store: UnitStore): void {
    store.onCommit((batch) => this.applyBatch(batch, store))
  }

  /** Lists pages assigned to one color, including pages in either bank. */
  public pagesWithColor(colorId: string): readonly string[] {
    return [...(this.pageIdsByColor.get(colorId) ?? [])]
  }

  /** Lists pages sharing an authored title in question-bank order where available. */
  public pagesMatchingTitle(name: string): readonly QuizHuntPage[] {
    const key = pageTitleKey(name)
    return [...(this.pageIdsByTitle.get(key) ?? [])]
      .flatMap((pageId) => {
        const record = this.pages.get(pageId)
        return record === undefined ? [] : [record]
      })
      .sort((first, second) => (first.questionOrder ?? Number.MAX_SAFE_INTEGER) - (second.questionOrder ?? Number.MAX_SAFE_INTEGER))
      .map((record) => record.page)
  }

  /** Lists the direct BDC children of one BDC. */
  public childrenOf(bdcId: string): readonly string[] {
    return [...(this.childBdcIds.get(bdcId) ?? [])]
  }

  /** Lists BDC units that refer to one media unit. */
  public bdcsReferencingMedia(mediaId: string): readonly string[] {
    return [...(this.bdcIdsByMedia.get(mediaId) ?? [])]
  }

  /** Checks the configured extra target against the indexes plus changes in the active transaction. */
  public isExtraTriggerCandidate(
    pageId: string,
    document: QuizHuntDocumentUnit,
    overrides: ReadonlyMap<string, QuizHuntPage | null> = new Map(),
  ): boolean {
    const page = overrides.has(pageId) ? overrides.get(pageId) : this.pages.get(pageId)?.page
    if (page === undefined || page === null || page.chapterId === null || this.chapters.get(page.chapterId)?.type !== 'questions') return false
    const colorId = page.colorId
    if (colorId === null || !document.settings.groups.some((group) => group.id === colorId)) return false
    if (!this.hasFinalColor(colorId, overrides)) return false

    const order = this.questionOrderByPage.get(page.id)
    if (order === undefined) return false
    const mandatoryOrders = this.mandatoryQuestionOrders.get(colorId) ?? []
    const counts = this.mandatoryDeltas(colorId, page.id, overrides)
    const mandatoryBefore = lowerBound(mandatoryOrders, order) + counts.before
    const mandatoryTotal = mandatoryOrders.length + counts.total
    return page.mandatory ? mandatoryBefore < 4 : mandatoryTotal < 4
  }

  /** Applies a committed unit batch to only the indexes whose owning units changed. */
  private applyBatch(batch: ChangeBatch, reader: UnitReader): void {
    const changes = batch.changes
    changes.filter((change) => unitKindOf(change.key) === QUIZ_HUNT_UNIT_KIND.CHAPTER)
      .forEach((change) => this.updateChapter(unitIdOf(change.key)!, change.after as QuizHuntChapterUnit | undefined))
    changes.filter((change) => unitKindOf(change.key) === QUIZ_HUNT_UNIT_KIND.PAGE)
      .forEach((change) => this.updatePage(unitIdOf(change.key)!, change.after as QuizHuntPage | undefined))
    changes.filter((change) => unitKindOf(change.key) === QUIZ_HUNT_UNIT_KIND.BDC)
      .forEach((change) => this.updateBdc(unitIdOf(change.key)!, reader.read(change.key) as QuizHuntDocument['bdcs'][number] | undefined))
  }

  /** Adds or removes one chapter role used to classify page indexes. */
  private updateChapter(chapterId: string, chapter: QuizHuntChapterUnit | undefined): void {
    if (chapter === undefined) this.chapters.delete(chapterId)
    else this.chapters.set(chapterId, chapter)
  }

  /** Replaces one page's entries in the color, title, finale and mandatory indexes. */
  private updatePage(pageId: string, page: QuizHuntPage | undefined): void {
    const previous = this.pages.get(pageId)
    if (previous !== undefined) this.removePage(previous)
    if (page !== undefined) this.addPage(page)
  }

  /** Adds one page's indexed properties, retaining its stable question order across Undo and Redo. */
  private addPage(page: QuizHuntPage): void {
    const role = page.chapterId === null ? null : this.chapters.get(page.chapterId)?.type ?? null
    let questionOrder = this.questionOrderByPage.get(page.id) ?? null
    if (role === 'questions' && questionOrder === null) {
      questionOrder = this.nextQuestionOrder++
      this.questionOrderByPage.set(page.id, questionOrder)
    }
    const record = { page, role, questionOrder }
    this.pages.set(page.id, record)
    this.addToIndex(this.pageIdsByTitle, pageTitleKey(page.name), page.id)
    if (page.colorId !== null) this.addToIndex(this.pageIdsByColor, page.colorId, page.id)
    if (role === 'finals' && page.colorId !== null) this.increment(this.finalColorCounts, page.colorId, 1)
    if (role === 'questions' && page.colorId !== null && page.mandatory && questionOrder !== null) {
      this.insertMandatoryOrder(page.colorId, questionOrder)
    }
  }

  /** Removes one page's indexed properties while retaining its stable order key for Redo. */
  private removePage(record: PageRecord): void {
    const { page, role, questionOrder } = record
    this.pages.delete(page.id)
    this.removeFromIndex(this.pageIdsByTitle, pageTitleKey(page.name), page.id)
    if (page.colorId !== null) this.removeFromIndex(this.pageIdsByColor, page.colorId, page.id)
    if (role === 'finals' && page.colorId !== null) this.increment(this.finalColorCounts, page.colorId, -1)
    if (role === 'questions' && page.colorId !== null && page.mandatory && questionOrder !== null) {
      this.removeMandatoryOrder(page.colorId, questionOrder)
    }
  }

  /** Adds a BDC's media and child references. */
  private addBdc(bdc: QuizHuntDocument['bdcs'][number]): void {
    const mediaIds = new Set([bdc.question?.mediaId, bdc.card?.mediaId, bdc.avatar?.take?.audioMediaId].filter((mediaId): mediaId is string => mediaId != null))
    this.mediaIdsByBdc.set(bdc.id, mediaIds)
    for (const mediaId of mediaIds) this.addToIndex(this.bdcIdsByMedia, mediaId, bdc.id)
    if (bdc.parentBdcId !== null) this.addToIndex(this.childBdcIds, bdc.parentBdcId, bdc.id)
    if (bdc.parentBdcId !== null) this.parentBdcById.set(bdc.id, bdc.parentBdcId)
  }

  /** Replaces the media and child references owned by one BDC. */
  private updateBdc(bdcId: string, bdc: QuizHuntDocument['bdcs'][number] | undefined): void {
    for (const mediaId of this.mediaIdsByBdc.get(bdcId) ?? []) this.removeFromIndex(this.bdcIdsByMedia, mediaId, bdcId)
    this.mediaIdsByBdc.delete(bdcId)
    const parentBdcId = this.parentBdcById.get(bdcId)
    if (parentBdcId !== undefined) this.removeFromIndex(this.childBdcIds, parentBdcId, bdcId)
    this.parentBdcById.delete(bdcId)
    if (bdc !== undefined) this.addBdc(bdc)
  }

  /** Adjusts final-color counts for page overrides made before the commit listener runs. */
  private hasFinalColor(colorId: string, overrides: ReadonlyMap<string, QuizHuntPage | null>): boolean {
    let count = this.finalColorCounts.get(colorId) ?? 0
    for (const [pageId, page] of overrides) {
      const previous = this.pages.get(pageId)
      if (previous?.role === 'finals' && previous.page.colorId === colorId) count -= 1
      if (page !== null && page !== undefined && this.roleOf(page) === 'finals' && page.colorId === colorId) count += 1
    }
    return count > 0
  }

  /** Counts mandatory question changes before and across one color's ordered pages. */
  private mandatoryDeltas(
    colorId: string,
    targetPageId: string,
    overrides: ReadonlyMap<string, QuizHuntPage | null>,
  ): Readonly<{ total: number; before: number }> {
    const targetOrder = this.questionOrderByPage.get(targetPageId) ?? Number.MAX_SAFE_INTEGER
    let total = 0
    let before = 0
    for (const [pageId, page] of overrides) {
      const previous = this.pages.get(pageId)
      const order = this.questionOrderByPage.get(pageId) ?? Number.MAX_SAFE_INTEGER
      const oldMandatory = previous?.role === 'questions' && previous.page.colorId === colorId && previous.page.mandatory
      const nextMandatory = page !== null && page !== undefined && this.roleOf(page) === 'questions'
        && page.colorId === colorId && page.mandatory
      const delta = Number(nextMandatory) - Number(oldMandatory)
      total += delta
      if (order < targetOrder) before += delta
    }
    return { total, before }
  }

  /** Resolves a page's bank role from its owning chapter. */
  private roleOf(page: QuizHuntPage): BankRole {
    return page.chapterId === null ? null : this.chapters.get(page.chapterId)?.type ?? null
  }

  /** Inserts a mandatory question position in ascending bank order. */
  private insertMandatoryOrder(colorId: string, order: number): void {
    const orders = this.mandatoryQuestionOrders.get(colorId) ?? []
    const position = lowerBound(orders, order)
    if (orders[position] === order) return
    orders.splice(position, 0, order)
    this.mandatoryQuestionOrders.set(colorId, orders)
  }

  /** Removes a mandatory question position and drops its empty color index. */
  private removeMandatoryOrder(colorId: string, order: number): void {
    const orders = this.mandatoryQuestionOrders.get(colorId)
    if (orders === undefined) return
    const position = lowerBound(orders, order)
    if (orders[position] !== order) return
    orders.splice(position, 1)
    if (orders.length === 0) this.mandatoryQuestionOrders.delete(colorId)
  }

  /** Adds one id to a keyed inverse index. */
  private addToIndex(index: Map<string, Set<string>>, key: string, value: string): void {
    const values = index.get(key) ?? new Set<string>()
    values.add(value)
    index.set(key, values)
  }

  /** Removes one id from a keyed inverse index and drops empty entries. */
  private removeFromIndex(index: Map<string, Set<string>>, key: string, value: string): void {
    const values = index.get(key)
    values?.delete(value)
    if (values?.size === 0) index.delete(key)
  }

  /** Adjusts one color count and removes zero-count entries. */
  private increment(index: Map<string, number>, key: string, amount: number): void {
    const count = (index.get(key) ?? 0) + amount
    if (count === 0) index.delete(key)
    else index.set(key, count)
  }
}

/** Finds one page title's normalized key. */
function pageTitleKey(name: string): string {
  return name.trim().toLocaleLowerCase('fr')
}

/** Finds the insertion point for one numeric order in an ascending list. */
function lowerBound(values: readonly number[], target: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (values[middle]! < target) low = middle + 1
    else high = middle
  }
  return low
}

import type { ChangeBatch, UnitReader } from '../../../core/units/unit-types'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import { authoredTextToPlainText } from '../../../core/document/rich-text-utils'
import { CAROUSEL_BDC_TYPE, CAROUSEL_PLAYBACK_MODE } from '../../../resources/bdcs/carousel/carousel-config'
import { BDC_TYPE } from '../learning-definition'
import type { LearningBdc, LearningDocumentData, LearningPage } from '../document/learning-document-types'
import type { LearningDocument } from '../document/learning-document'
import { scenarioChapterAncestors, scenarioChapterPageIds, scenarioPageIdsInOrder } from '../organization/learning-scenario-tree'
import { learningProfileService } from '../profile/domain/learning-profile-service'
import { learningReaderProjectionService } from '../profile/reading/learning-reader-projection-service'
import { LearningUnitProjection } from '../units/learning-unit-projection'
import { bdcUnitKey, LEARNING_UNIT_KIND, pageUnitKey } from '../units/learning-unit-types'
import type { LearningPagePlayback } from './navigation-remote/learning-navigation-remote'
import { LearningSceneDependencyIndex } from './learning-scene-dependency-index'
import type { LearningReadingSource } from './learning-reading-organization'
import type { ElceRuntimeData } from './learning-scenario-types'
import type { ProjectTestState } from './learning-test-state-types'
import { learningScenarioBuilder } from './learning-scenario-builder'
import { learningTestStateService } from './learning-test-state-service'
import { pageAllowsEarlyExit } from './learning-page-early-exit'

type ScenarioTree = Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'>
type PageContent = Readonly<{ page: LearningPage; bdcs: readonly LearningBdc[] }>

/** Lists narrated pages for the navigation remote bound when the player opens. */
export function createPlaybackBySceneKey(document: LearningDocument): LearningPagePlayback {
  return Object.fromEntries(document.pages.flatMap((page) => {
    const playback = pagePlayback(page, (id) => document.bdc(id))
    return playback === undefined ? [] : [[`scene-${page.id}`, playback]]
  }))
}

/** Reads the navigation remote configuration of a single page. */
function pagePlayback(page: LearningPage, readBdc: LearningDocument['bdc']) {
  const pageBdcs = page.bdcIds.flatMap((id) => readBdc(id) ?? [])
  const hasNarratedAvatar = pageBdcs.some((bdc) => bdc.avatar?.take != null)
  const carousel = pageBdcs.find((bdc) => bdc.type === CAROUSEL_BDC_TYPE)?.carousel
  return !hasNarratedAvatar || carousel == null
    ? undefined
    : { autoStart: carousel.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC }
}

/** Maintains the visible scenario and projects only the pages whose units a patch touches. */
export class LearningSceneUpdatePlanner {
  /** Settings and identity at the start of the preview session. */
  private readonly initial: LearningDocument
  /** Assembles chapter metadata with its ordered scenario entries. */
  private readonly projection = new LearningUnitProjection()
  /** The authored tree, kept separately from the tree filtered for reading. */
  private tree: ScenarioTree
  /** Authored scenario membership, updated only for structural changes. */
  private scenarioPageIds: ReadonlySet<string>
  /** BDC hierarchy and media dependencies of authored pages. */
  private readonly dependencies: LearningSceneDependencyIndex
  /** Content of the projected pages, including their BDC descendants. */
  private readonly pages = new Map<string, PageContent>()
  /** BDCs read by navigation and evaluation routes. */
  private readonly bdcs = new Map<string, LearningBdc>()
  /** Reader organization filled from scenario and page metadata. */
  private source: LearningReadingSource
  /** Pages visible under the installed profile. */
  private readonly visiblePageIds: Set<string>
  /** Pages allowing early exit in the current runtime context. */
  private readonly exitPageIds: Set<string>

  /** Indexes the authored snapshot and the player projection once at opening. */
  public constructor(
    initial: LearningDocument,
    projected: LearningDocument,
    data: ElceRuntimeData,
  ) {
    this.initial = initial
    this.tree = initial.data
    this.scenarioPageIds = new Set(initial.scenarioPageIds)
    this.dependencies = new LearningSceneDependencyIndex(initial)
    const projectedDependencies = new LearningSceneDependencyIndex(projected)
    this.visiblePageIds = new Set(projected.scenarioPageIds)
    this.exitPageIds = new Set(data.earlyExitPageIds)
    for (const page of projected.pages) this.pages.set(page.id, { page, bdcs: projectedDependencies.bdcsOf(page.id) })
    for (const bdc of projected.bdcs) this.bdcs.set(bdc.id, bdc)
    this.source = this.readingSource(projected.data, projected.scenarioPageIds)
  }

  /** Derives the scene and navigation operations represented by one committed unit batch. */
  public plan(
    reader: UnitReader,
    batch: ChangeBatch,
    testState: ProjectTestState,
    current: ElceRuntimeData,
    playback: LearningPagePlayback,
  ) {
    const { initial } = this
    const changes = batch.changes
    if (changes.some(({ key }) => key === 'document')) return undefined
    const namedPages = new Set<string>()
    const namedChapters = new Set<string>()
    const changedChapters = new Set<string>()
    const sceneChanges = changes.filter(({ key, before, after }) => {
      const kind = unitKindOf(key)
      if (kind === LEARNING_UNIT_KIND.PAGE && onlyNameChanged(before as LearningPage, after as LearningPage)) {
        namedPages.add(unitIdOf(key)!)
        return false
      }
      if (kind === LEARNING_UNIT_KIND.CHAPTER) {
        const id = unitIdOf(key)!
        if (onlyNameChanged(before as LearningChapterUnitName, after as LearningChapterUnitName)) {
          namedChapters.add(id)
          return false
        }
        changedChapters.add(id)
      }
      return true
    })
    const changedTree = sceneChanges.some(({ key }) => {
      const kind = unitKindOf(key)
      return kind === LEARNING_UNIT_KIND.SCENARIO || kind === LEARNING_UNIT_KIND.CHAPTER
    })
    const nextTree = changedTree || namedChapters.size > 0 ? this.projection.readScenarioTree(reader) : this.tree
    const readPage = (id: string) => reader.read(pageUnitKey(id)) as LearningPage | undefined
    const readBdc = (id: string) => reader.read(bdcUnitKey(id)) as LearningBdc | undefined
    const readChapter = (id: string) => nextTree.chapters.find((chapter) => chapter.id === id)
    const nextScenario = changedTree ? new Set(scenarioPageIdsInOrder(nextTree)) : this.scenarioPageIds
    const affected = new Set(this.dependencies.applyContent(reader, { changes: sceneChanges }, nextScenario))
    const { profile } = initial.data
    const collectsProfile = learningProfileService.shouldCollectProfile(profile.fieldPropertyIds, testState)
    // Attachment to a different chapter can change both inherited visibility and evaluation presentation.
    if (changedTree) {
      for (const chapter of nextTree.chapters) {
        const oldAncestors = scenarioChapterAncestors(this.tree, chapter.id).map(({ id }) => id)
        const ancestors = scenarioChapterAncestors(nextTree, chapter.id).map(({ id }) => id)
        const oldType = this.tree.chapters.find(({ id }) => id === chapter.id)?.type
        if (oldType !== chapter.type || !sameIds(oldAncestors, ancestors)) {
          changedChapters.add(chapter.id)
          for (const id of scenarioChapterPageIds(nextTree, chapter.id)) affected.add(id)
        }
      }
      for (const change of changes) {
        if (unitKindOf(change.key) !== LEARNING_UNIT_KIND.SCENARIO) continue
        const id = unitIdOf(change.key)!
        if (readChapter(id)?.type === 'evaluation' || this.tree.chapters.some((chapter) => chapter.id === id && chapter.type === 'evaluation')) {
          changedChapters.add(id)
        }
      }
    }

    const readScenarioPage = (id: string) => nextScenario.has(id) ? readPage(id) : undefined
    const consultationChapters = new Set(changedChapters)
    const answerPages = new Set<string>()
    for (const { key, before, after } of sceneChanges) {
      if (unitKindOf(key) === LEARNING_UNIT_KIND.PAGE) {
        const prior = before as LearningPage | undefined
        const next = after as LearningPage | undefined
        if (prior?.chapterId != null) consultationChapters.add(prior.chapterId)
        if (next?.chapterId != null) consultationChapters.add(next.chapterId)
        answerPages.add(unitIdOf(key)!)
      }
      if (unitKindOf(key) === LEARNING_UNIT_KIND.BDC) {
        const prior = before as LearningBdc | undefined
        const next = after as LearningBdc | undefined
        for (const bdc of [prior, next]) {
          if (bdc?.type !== BDC_TYPE.QUESTION || bdc.pageId === null) continue
          answerPages.add(bdc.pageId)
          const page = readPage(bdc.pageId)
          if (page?.chapterId != null) consultationChapters.add(page.chapterId)
        }
      }
    }
    if (!learningTestStateService.acceptsUnitChanges(testState, answerPages, consultationChapters, readScenarioPage, readBdc, readChapter)) return undefined

    const lookup = { data: { ...nextTree, profile }, chapters: nextTree.chapters, bdc: readBdc, page: readPage }
    const planPage = (page: LearningPage): PageContent => {
      const bdcs = this.dependencies.bdcsOf(page.id)
      return collectsProfile ? { page, bdcs } : learningReaderProjectionService.projectPageContent(
        lookup, page, bdcs, testState.profileValues, testState.profileEnabled, this.visiblePageIds,
      )
    }
    const pageUpdates = new Map<string, PageContent | undefined>()
    const added = new Set<string>()
    const removed = new Set<string>()
    for (const id of affected) {
      const authored = readScenarioPage(id)
      const content = authored === undefined ? undefined : planPage(authored)
      const visible = content !== undefined && (collectsProfile || content.page.bdcIds.length > 0)
      if (visible && !this.visiblePageIds.has(id)) added.add(id)
      if (!visible && this.visiblePageIds.has(id)) removed.add(id)
      pageUpdates.set(id, visible ? content : undefined)
      if ((visible && content !== undefined ? pagePlayback(content.page, readBdc)?.autoStart : undefined) !== playback[`scene-${id}`]?.autoStart) return undefined
    }

    // Finalize visibility before projecting text that contains links between the changed pages.
    for (const id of removed) this.visiblePageIds.delete(id)
    for (const id of added) this.visiblePageIds.add(id)
    if (!collectsProfile && (added.size > 0 || removed.size > 0)) {
      for (const [id, content] of pageUpdates) {
        if (content !== undefined) pageUpdates.set(id, planPage(readScenarioPage(id)!))
      }
    }

    const projectName = (name: LearningPage['name']) => collectsProfile
      ? name
      : learningReaderProjectionService.projectName(name, profile, testState.profileValues, readPage, this.visiblePageIds)
    for (const id of namedPages) {
      const existing = pageUpdates.has(id) ? pageUpdates.get(id) : this.pages.get(id)
      const name = readPage(id)?.name
      if (existing !== undefined && name !== undefined) pageUpdates.set(id, { ...existing, page: { ...existing.page, name: projectName(name) } })
    }

    const contentData = this.updatePageData(current, pageUpdates)
    const structural = changedTree || added.size > 0 || removed.size > 0
    if (structural) {
      const organization = collectsProfile
        ? { ...nextTree, retainedChapterIds: new Set(nextTree.chapters.map(({ id }) => id)) }
        : learningReaderProjectionService.projectOrganization(nextTree, this.visiblePageIds, projectName, profile, testState.profileEnabled)
      this.source = this.readingSource({
        ...this.source.data,
        chapters: organization.chapters,
        scenarioEntries: organization.scenarioEntries,
        profile: collectsProfile ? profile : {
          ...profile,
          readingConstraints: profile.readingConstraints.filter(({ target }) => organization.retainedChapterIds.has(target.id)),
        },
      }, [...nextScenario].filter((id) => this.visiblePageIds.has(id)))
    } else if (namedChapters.size > 0) {
      const chapters = this.source.chapters.map((chapter) => {
        if (!namedChapters.has(chapter.id)) return chapter
        const authored = readChapter(chapter.id)
        return authored === undefined ? chapter : { ...chapter, name: projectName(authored.name) }
      })
      this.source = this.readingSource({ ...this.source.data, chapters }, this.source.scenarioPageIds)
    }
    this.tree = nextTree
    this.scenarioPageIds = nextScenario

    const currentTitles = new Map([...namedPages].flatMap((id) => {
      const page = pageUpdates.get(id)?.page
      return page === undefined ? [] : [[id, page.name] as const]
    }))
    const chapterTitles = namedChapters.size === 0 ? new Map<string, LearningPage['name']>()
      : new Map(this.source.chapters.flatMap(({ id, name }) => namedChapters.has(id) ? [[id, name] as const] : []))
    const titleData = !structural && (currentTitles.size > 0 || chapterTitles.size > 0) ? {
      pageNames: { ...contentData.pageNames, ...Object.fromEntries([...currentTitles].map(([id, name]) => [id, authoredTextToPlainText(name)])) },
      chapters: { ...contentData.chapters, ...Object.fromEntries([...chapterTitles].map(([id, name]) =>
        [id, { ...contentData.chapters[id]!, name: authoredTextToPlainText(name) }])) },
      summaryEntries: contentData.summaryEntries.map((entry) => {
        const title = (entry.kind === 'page' ? currentTitles : chapterTitles).get(entry.id)
        return title === undefined ? entry : { ...entry, title }
      }),
    } : undefined
    const runtimeData = structural ? { ...contentData, ...learningScenarioBuilder.organizationData(this.source) }
      : titleData === undefined ? contentData : { ...contentData, ...titleData }
    const sceneIds = new Set([...affected, ...added])
    if (structural) {
      for (const id of this.dependencies.summaryPageIds) if (this.visiblePageIds.has(id)) sceneIds.add(id)
    }
    const pages = [...sceneIds].flatMap((id) => this.visiblePageIds.has(id) ? this.pages.get(id) ?? [] : [])
    const summaryBackgroundChanged = changes.some(({ key }) =>
      unitKindOf(key) === LEARNING_UNIT_KIND.MEDIA && unitIdOf(key) === initial.data.summary.backgroundMediaId)
    return {
      source: this.source, pages, added, removed, runtimeData,
      graphChanged: structural || runtimeData.questionBdcByPage !== current.questionBdcByPage
        || runtimeData.evaluationResultActions !== current.evaluationResultActions,
      summaryScenesChanged: structural,
      summaryBackgroundChanged,
    }
  }

  /** Projects navigation fields touched by page content and keeps untouched runtime data by reference. */
  private updatePageData(current: ElceRuntimeData, updates: ReadonlyMap<string, PageContent | undefined>): ElceRuntimeData {
    const pageRows = new Map<string, ElceRuntimeData['pages'][string] | undefined>()
    const questions = new Map<string, string | undefined>()
    const types = new Map<string, string | undefined>()
    const outcomes = new Map<string, ElceRuntimeData['evaluationResultActions'][string] | undefined>()
    const resultPageChanges = new Map<string, boolean>()
    const exits = new Map<string, boolean>()
    for (const [id, content] of updates) {
      const old = this.pages.get(id)
      for (const bdc of old?.bdcs ?? []) this.bdcs.delete(bdc.id)
      const page = content?.page
      if (content === undefined) this.pages.delete(id)
      else this.pages.set(id, content)
      const row = current.pages[id]
      if (page === undefined ? row !== undefined : row === undefined || row.chapterId !== page.chapterId || !sameIds(row.bdcIds, page.bdcIds)) {
        pageRows.set(id, page === undefined ? undefined : { chapterId: page.chapterId, bdcIds: page.bdcIds })
      }
      const question = content?.bdcs.find((bdc) => bdc.type === BDC_TYPE.QUESTION && page?.bdcIds.includes(bdc.id))
      if (question?.id !== current.questionBdcByPage[id]) questions.set(id, question?.id)
      const result = content?.bdcs.some((bdc) => bdc.type === BDC_TYPE.EVALUATION_RESULT && page?.bdcIds.includes(bdc.id)) ?? false
      if (result !== (old?.bdcs.some((bdc) => bdc.type === BDC_TYPE.EVALUATION_RESULT && old.page.bdcIds.includes(bdc.id)) ?? false)) resultPageChanges.set(id, result)
      const exit = content === undefined ? false : pageAllowsEarlyExit(content, content.page)
      if (exit !== this.exitPageIds.has(id)) {
        exits.set(id, exit)
        if (exit) this.exitPageIds.add(id)
        else this.exitPageIds.delete(id)
      }
      for (const bdc of old?.bdcs ?? []) {
        if (current.bdcTypes[bdc.id] !== undefined) types.set(bdc.id, undefined)
        if (current.evaluationResultActions[bdc.id] !== undefined) outcomes.set(bdc.id, undefined)
      }
    }
    for (const content of updates.values()) for (const bdc of content?.bdcs ?? []) {
      this.bdcs.set(bdc.id, bdc)
      if (bdc.type === BDC_TYPE.QUESTION || bdc.type === BDC_TYPE.SUMMARY || bdc.type === BDC_TYPE.EVALUATION_RESULT) {
        if (current.bdcTypes[bdc.id] === bdc.type) types.delete(bdc.id)
        else types.set(bdc.id, bdc.type)
      }
      if (bdc.evaluationResult != null) {
        const actions = {
          success: bdc.evaluationResult.success.action?.type ?? null,
          failure: bdc.evaluationResult.failure.action?.type ?? null,
        }
        const previous = current.evaluationResultActions[bdc.id]
        if (previous?.success === actions.success && previous.failure === actions.failure) outcomes.delete(bdc.id)
        else outcomes.set(bdc.id, actions)
      }
    }
    if (pageRows.size + questions.size + types.size + outcomes.size + resultPageChanges.size + exits.size === 0) return current
    return {
      ...current,
      pages: patchedRecord(current.pages, pageRows),
      questionBdcByPage: patchedRecord(current.questionBdcByPage, questions),
      bdcTypes: patchedRecord(current.bdcTypes, types),
      evaluationResultActions: patchedRecord(current.evaluationResultActions, outcomes),
      evaluationResultPageIds: patchedIds(current.evaluationResultPageIds, resultPageChanges),
      earlyExitPageIds: patchedIds(current.earlyExitPageIds, exits),
    }
  }

  /** Provides the graph builders with organization and direct access to the projected content. */
  private readingSource(data: LearningReadingSource['data'], scenarioPageIds: readonly string[]): LearningReadingSource {
    const pages = this.pages
    return {
      id: data.id,
      data,
      get pages() { return [...pages.values()].map(({ page }) => page) },
      chapters: data.chapters,
      scenarioPageIds,
      page: (id) => pages.get(id)?.page,
      bdc: (id) => this.bdcs.get(id),
    }
  }
}

type LearningChapterUnitName = Readonly<{ name: LearningPage['name'] }>

/** Compares page or chapter fields independently of the title. */
function onlyNameChanged(before: LearningChapterUnitName | undefined, after: LearningChapterUnitName | undefined): boolean {
  return before !== undefined && after !== undefined
    && JSON.stringify(before.name) !== JSON.stringify(after.name)
    && JSON.stringify({ ...before, name: null }) === JSON.stringify({ ...after, name: null })
}

/** Compares identifiers in their authored order. */
function sameIds(before: readonly string[], after: readonly string[]): boolean {
  return before.length === after.length && before.every((id, index) => id === after[index])
}

/** Updates only the entries present in the patch. */
function patchedRecord<Value>(previous: Readonly<Record<string, Value>>, patch: ReadonlyMap<string, Value | undefined>) {
  if (patch.size === 0) return previous
  const next = { ...previous }
  for (const [id, value] of patch) {
    if (value === undefined) delete next[id]
    else next[id] = value
  }
  return next
}

/** Applies membership changes to the runtime's list of identifiers. */
function patchedIds(previous: readonly string[], patch: ReadonlyMap<string, boolean>): readonly string[] {
  return patch.size === 0 ? previous : [
    ...previous.filter((id) => patch.get(id) !== false),
    ...[...patch].flatMap(([id, included]) => included ? [id] : []),
  ]
}

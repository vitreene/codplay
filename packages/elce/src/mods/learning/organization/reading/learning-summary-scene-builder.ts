import type { LearningPage } from '../../document/learning-document-types'
import type { LearningReadingOrganization } from '../../reading/learning-reading-organization'
import type { PersoDoc, SceneDoc, StoryDoc } from 'codplay/scene/types'
import { ELCE_EVENTS } from '../../reading/learning-reading-events'
import type { ElceTextValue } from '../../../../resources/document/rich-text-types'
import { plainTextFromValue } from '../../inline-text/learning-inline-text-value'
import { createInlineTextSceneParts, wrapInlineTextSceneParts } from '../../inline-text/learning-inline-text-scene'
import { SCENARIO_ENTRY_KIND } from '../learning-organization-config'
import { scenarioChapterPageIds } from '../learning-scenario-tree'
import type { ScenarioEntry } from '../learning-scenario-entry-types'
import type { AdditionalBdcBuild } from '../../../../resources/pages/additional-bdc-types'

export type SummaryScope = Readonly<{ kind: 'root' }> | Readonly<{ kind: 'chapter'; chapterId: string }>
export type SummaryChapterReadingStatus = 'locked' | 'read' | 'partial' | 'unread'

interface InlineMarkupProjection {
  readonly markup: string
  readonly persos: readonly PersoDoc<string>[]
}

/** Serializable projection input shared with the summary-menu plugin model builder. */
export type SummaryTreeEntry =
  | Readonly<{ kind: 'page'; entry: SummaryEntry }>
  | Readonly<{ kind: 'chapter'; id: string; title: ElceTextValue; entry?: SummaryEntry; children: readonly SummaryTreeEntry[] }>

/** Builds the dedicated root-summary CodPlay scene. */
export function buildSummaryScene(
  document: LearningReadingOrganization,
  mediaSources: Readonly<Record<string, string>> = {},
): SceneDoc<string> {
  const summary = document.data.summary
  const prefix = `${document.id}:summary:root`
  const scope: SummaryScope = { kind: 'root' }
  const foldChapters = summary.displayMode === 'chapters'
  const entries = buildSummaryEntries(document, scope, { includeChapterContents: foldChapters })
  const summaryTree = createSummaryTree(document, entries, scope)
  const entryProjection = createRootEntryListMarkup(prefix, summaryTree, {
    showChapterStatus: true,
    groupTopLevelPages: true,
    foldChapters,
  })
  const descriptionProjection = createInlineMarkup(summary.description, `${prefix}-description`, 'p', 'elce-summary__description')
  const entryPersos = entries.map((entry) => createEntryPerso(prefix, entry))
  const chapterStatusPersos = summaryChapterIds(summaryTree)
    .filter((chapterId) => !entries.some((entry) => entry.kind === 'chapter' && entry.id === chapterId))
    .map((chapterId) => createChapterStatusPerso(prefix, chapterId))
  const chapterStatusEvents = summaryChapterIds(summaryTree).flatMap((chapterId) => chapterStatusEventsFor(chapterId))
  const chapterTitleEvents = summaryChapterIds(summaryTree)
    .map((chapterId) => `${ELCE_EVENTS.PRESENTATION_CHAPTER_TITLE_PREFIX}${chapterId}`)
  const story: StoryDoc<string> = {
    id: 'main',
    initial: { move: '@root' },
    listen: [...new Set([
      ELCE_EVENTS.MENU_SUMMARY,
      ...entries.map((entry) => `${ELCE_EVENTS.PRESENTATION_MENU_PAGE_PREFIX}${entry.pageId}`),
      ...chapterStatusEvents,
      ...chapterTitleEvents,
      ...entries.map((entry) => menuEvent(entry.pageId)),
    ])].map((eventName) => ({ on: eventName })),
    persos: [
      {
        id: `${prefix}-root`,
        type: 'layout',
        initial: {
          move: '@root',
          className: 'elce-summary elce-summary--root',
          markup: createSummaryMarkup(prefix, descriptionProjection.markup, entryProjection.markup),
        },
      },
      ...entryProjection.persos,
      ...descriptionProjection.persos,
      ...chapterStatusPersos,
      ...entryPersos,
      ...(summary.backgroundMediaId !== null && mediaSources[summary.backgroundMediaId] !== undefined
        ? [createBackgroundImage(prefix, mediaSources[summary.backgroundMediaId]!)]
        : []),
    ],
  }
  return { id: `${document.id}-root-summary-scene`, stories: { main: story } }
}

/** Builds the embedded, list-only Summary BDC through the page's existing additional-BDC slot. */
export function buildSummaryBdcScene(
  document: LearningReadingOrganization,
  page: LearningPage,
  bdcId: string,
  appearanceClassName: string,
): AdditionalBdcBuild {
  const scope: SummaryScope = page.chapterId === null
    ? { kind: 'root' }
    : { kind: 'chapter', chapterId: page.chapterId }
  const prefix = `${document.id}:summary:${page.id}:${bdcId}`
  const mountPartId = `${page.id}:${bdcId}:summary:mount`
  const storyId = `${page.id}-${bdcId}-summary`
  const entries = buildSummaryEntries(document, scope)
  const tree = createSummaryTree(document, entries, scope)
  const projection = createRootEntryListMarkup(prefix, tree, { showChapterStatus: true, groupTopLevelPages: false })
  const returnTarget = `${prefix}:return-to-main`
  const markup = `<section id="${prefix}-root" class="elce-summary elce-summary--embedded ${appearanceClassName}" aria-label="Sommaire">
    <ol id="${prefix}-entries" class="elce-summary__entries">${projection.markup}</ol>
    ${document.data.summary.showAtRoot ? `<!-- data-part="${returnTarget}" -->` : ''}
  </section>`
  const entryPersos = entries.map((entry) => createEntryPerso(prefix, entry))
  const chapterStatusPersos = summaryChapterIds(tree)
    .filter((chapterId) => !entries.some((entry) => entry.kind === 'chapter' && entry.id === chapterId))
    .map((chapterId) => createChapterStatusPerso(prefix, chapterId))
  const chapterTitleEvents = summaryChapterIds(tree)
    .map((chapterId) => `${ELCE_EVENTS.PRESENTATION_CHAPTER_TITLE_PREFIX}${chapterId}`)
  const story: StoryDoc<string> = {
    id: storyId,
    listen: [...new Set([
      ...entries.map((entry) => `${ELCE_EVENTS.PRESENTATION_MENU_PAGE_PREFIX}${entry.pageId}`),
      ...entries.map((entry) => menuEvent(entry.pageId)),
      ...summaryChapterIds(tree).flatMap((chapterId) => chapterStatusEventsFor(chapterId)),
      ...chapterTitleEvents,
      ...(document.data.summary.showAtRoot ? [ELCE_EVENTS.MENU_SUMMARY] : []),
    ])].map((eventName) => ({ on: eventName })),
    persos: [
      {
        id: `${storyId}-root`,
        type: 'layout',
        initial: { move: { target: mountPartId }, className: `elce-summary elce-summary--embedded ${appearanceClassName}`, markup },
      },
      ...projection.persos,
      ...chapterStatusPersos,
      ...entryPersos,
      ...(document.data.summary.showAtRoot ? [createReturnToMainSummaryPerso(prefix, returnTarget)] : []),
    ],
  }
  return { mountPartId, mountMarkup: `<!-- data-part="${mountPartId}" -->`, stories: [story] }
}

export type SummaryEntry = Readonly<{
  readonly id: string
  readonly title: ElceTextValue
  readonly pageId: string
  readonly kind: 'chapter' | 'page'
  readonly parentChapterId: string | null
}>

export type SummaryEntryProjectionOptions = Readonly<{
  readonly includeChapterContents?: boolean
}>

/** Builds flat click targets while preserving depth-first scenario order. */
export function buildSummaryEntries(
  document: LearningReadingOrganization,
  scope: SummaryScope = { kind: 'root' },
  options: SummaryEntryProjectionOptions = {},
): readonly SummaryEntry[] {
  const pages = new Map(document.pages.map((page) => [page.id, page]))
  const entries: SummaryEntry[] = []
  const chapters = new Map(document.chapters.map((chapter) => [chapter.id, chapter]))
  const includeChapterContents = document.data.summary.displayMode === 'chapters' && options.includeChapterContents === true
  const chapterTargetPageIds = includeChapterContents
    ? new Set(document.chapters.flatMap((chapter) => {
      const pageId = scenarioChapterPageIds(document.data, chapter.id)[0]
      return pageId === undefined ? [] : [pageId]
    }))
    : new Set<string>()
  const visit = (scenarioEntries: readonly ScenarioEntry[], parentChapterId: string | null, depth: number): void => {
    for (const scenarioEntry of scenarioEntries) {
      switch (scenarioEntry.kind) {
        case SCENARIO_ENTRY_KIND.PAGE: {
          const page = pages.get(scenarioEntry.pageId)
          if ((document.data.summary.displayMode === 'pages'
            || includeChapterContents && parentChapterId !== null && !chapterTargetPageIds.has(scenarioEntry.pageId))
            && page !== undefined) {
            entries.push({ id: page.id, title: page.name, pageId: page.id, kind: 'page', parentChapterId })
          }
          break
        }
        case SCENARIO_ENTRY_KIND.CHAPTER: {
          const chapter = chapters.get(scenarioEntry.chapterId)
          if (chapter === undefined) break
          if (document.data.summary.displayMode === 'chapters' && (depth === 0 || includeChapterContents)) {
            const pageId = scenarioChapterPageIds(document.data, chapter.id)[0]
            if (pageId !== undefined) entries.push({ id: chapter.id, title: chapter.name, pageId, kind: 'chapter', parentChapterId })
          }
          visit(chapter.entries, chapter.id, depth + 1)
          break
        }
      }
    }
  }
  visit(scenarioEntriesForScope(document, scope), scope.kind === 'root' ? null : scope.chapterId, 0)
  return entries
}

/** Builds the presentation tree from ordered entries and their retained click targets. */
export function createSummaryTree(
  document: LearningReadingOrganization,
  entries: readonly SummaryEntry[],
  scope: SummaryScope,
): readonly SummaryTreeEntry[] {
  const chapters = new Map(document.chapters.map((chapter) => [chapter.id, chapter]))
  const pages = new Map(entries.filter((entry) => entry.kind === 'page').map((entry) => [entry.pageId, entry]))
  const chapterEntries = new Map(entries.filter((entry) => entry.kind === 'chapter').map((entry) => [entry.id, entry]))
  const visit = (scenarioEntries: readonly ScenarioEntry[]): readonly SummaryTreeEntry[] => scenarioEntries.flatMap<SummaryTreeEntry>((scenarioEntry) => {
    switch (scenarioEntry.kind) {
      case SCENARIO_ENTRY_KIND.PAGE: {
        const page = pages.get(scenarioEntry.pageId)
        return page === undefined ? [] : [{ kind: 'page', entry: page }]
      }
      case SCENARIO_ENTRY_KIND.CHAPTER: {
        const chapter = chapters.get(scenarioEntry.chapterId)
        if (chapter === undefined) return []
        const children = visit(chapter.entries)
        const entry = chapterEntries.get(chapter.id)
        if (entry === undefined && children.length === 0) return []
        return [{ kind: 'chapter', id: chapter.id, title: chapter.name, ...(entry === undefined ? {} : { entry }), children }]
      }
    }
  })
  return visit(scenarioEntriesForScope(document, scope))
}

/** Starts summary projection at the root or the host chapter, without including ancestors. */
function scenarioEntriesForScope(document: LearningReadingOrganization, scope: SummaryScope): readonly ScenarioEntry[] {
  if (scope.kind === 'root') return document.data.scenarioEntries
  const chapter = document.chapters.find((candidate) => candidate.id === scope.chapterId)
  if (chapter === undefined) throw new Error(`Le chapitre de portée du Sommaire est absent : ${scope.chapterId}`)
  return chapter.entries
}

/** Returns all retained chapter identifiers in their visible tree order. */
function summaryChapterIds(entries: readonly SummaryTreeEntry[]): readonly string[] {
  return entries.flatMap((entry) => entry.kind === 'page' ? [] : [entry.id, ...summaryChapterIds(entry.children)])
}

/** Writes the semantic summary frame and stable entry hosts. */
function createSummaryMarkup(
  prefix: string,
  descriptionMarkup: string,
  entries: string,
): string {
  return `<main id="${prefix}-root" class="elce-summary elce-summary--root" aria-label="Sommaire du document">
    <div id="${prefix}-background-host" class="elce-summary__background-host"><!-- data-part="${prefix}:background" --></div>
    <div id="${prefix}-content" class="elce-summary__content">
      ${descriptionMarkup}
      <ol id="${prefix}-entries" class="elce-summary__entries">${entries}</ol>
    </div>
  </main>`
}

/** Formats the public page route used by menu buttons. */
function menuEvent(pageId: string): string {
  return `${ELCE_EVENTS.MENU_PREFIX}${pageId}`
}

/** Creates one explicitly identified list row and CodPlay entry target. */
function createEntryMarkup(prefix: string, entry: SummaryEntry): string {
  const rowId = `${prefix}-row-${entry.id}`
  const partId = `${prefix}:entry:${entry.id}`
  return `<li id="${rowId}" class="elce-summary__entry" data-chapter-id="${entry.parentChapterId ?? ''}"><!-- data-part="${partId}" --></li>`
}

/** Writes the ordered summary tree with chapter links or page links as configured. */
function createRootEntryListMarkup(
  prefix: string,
  entries: readonly SummaryTreeEntry[],
  options: Readonly<{ showChapterStatus: boolean; groupTopLevelPages: boolean; foldChapters?: boolean }> = {
    showChapterStatus: true,
    groupTopLevelPages: true,
  },
): InlineMarkupProjection {
  const persos: PersoDoc<string>[] = []
  const renderEntry = (entry: SummaryTreeEntry, depth: number): string => {
    if (entry.kind === 'page') {
      const pageMarkup = createEntryMarkup(prefix, entry.entry)
      if (depth > 0 || !options.groupTopLevelPages) return pageMarkup
      return `<li id="${prefix}-chapter-row-${entry.entry.id}" class="elce-summary__chapter-row elce-summary__chapter-row--standalone"><span id="${prefix}-chapter-spacer-${entry.entry.id}" class="elce-summary__chapter-spacer" aria-hidden="true"></span><ol id="${prefix}-chapter-pages-${entry.entry.id}" class="elce-summary__chapter-pages">${pageMarkup}</ol></li>`
    }
    if (entry.entry === undefined) persos.push(createChapterTitlePerso(prefix, entry.id, entry.title))
    const heading = entry.entry === undefined
      ? `<h2 id="${prefix}-chapter-heading-${entry.id}" class="elce-summary__chapter-title${options.showChapterStatus ? ' elce-summary__chapter-title--with-status' : ''}">${options.showChapterStatus ? createChapterStatusHostMarkup(prefix, entry.id) : ''}<!-- data-part="${prefix}:chapter-title:${entry.id}" --></h2>`
      : `<h2 id="${prefix}-chapter-heading-${entry.id}" class="elce-summary__chapter-title"><!-- data-part="${prefix}:entry:${entry.entry.id}" --></h2>`
    const childMarkup = entry.children.map((child) => renderEntry(child, depth + 1)).join('')
    const childListId = `${prefix}-chapter-pages-${entry.id}`
    const childList = childMarkup.length === 0 ? '' : `<ol id="${childListId}" class="elce-summary__chapter-pages">${childMarkup}</ol>`
    const foldedChildren = options.foldChapters === true && childMarkup.length > 0
      ? `<details id="${prefix}-chapter-disclosure-${entry.id}" class="elce-summary__chapter-disclosure"><summary id="${prefix}-chapter-toggle-${entry.id}" aria-label="Afficher ou masquer le contenu de ${escapeHtmlText(plainTextFromValue(entry.title))}" aria-controls="${childListId}"></summary>${childList}</details>`
      : childList
    const rowClassName = [
      depth === 0 ? 'elce-summary__chapter-row' : 'elce-summary__chapter-row elce-summary__chapter-row--nested',
      options.foldChapters === true && childMarkup.length > 0 ? 'elce-summary__chapter-row--foldable' : '',
    ].filter(Boolean).join(' ')
    return `<li id="${prefix}-chapter-row-${entry.id}" class="${rowClassName}">${heading}${foldedChildren}</li>`
  }
  const markup = entries.map((entry) => renderEntry(entry, 0)).join('')
  return { markup, persos }
}

/** Creates the title perso that receives in-place chapter renames. */
function createChapterTitlePerso(prefix: string, chapterId: string, title: ElceTextValue): PersoDoc<string> {
  return {
    id: `${prefix}-chapter-title-${chapterId}`,
    type: 'tag',
    initial: {
      tag: 'span',
      content: plainTextFromValue(title),
      move: { target: `${prefix}:chapter-title:${chapterId}` },
    },
    actions: { [`${ELCE_EVENTS.PRESENTATION_CHAPTER_TITLE_PREFIX}${chapterId}`]: {} },
  }
}

/** Creates the optional action that opens the configured main summary route. */
function createReturnToMainSummaryPerso(prefix: string, target: string): PersoDoc<string> {
  return {
    id: `${prefix}-return-to-main-summary`,
    type: 'tag',
    initial: {
      tag: 'button',
      content: 'Retour au Sommaire principal',
      className: 'elce-summary__return-to-main',
      attr: { type: 'button' },
      move: { target },
    },
    emit: { click: { event: { name: ELCE_EVENTS.MENU_SUMMARY, visibility: 'public' } } },
  }
}

/** Creates the status icon mount point beside a static chapter heading. */
function createChapterStatusHostMarkup(prefix: string, chapterId: string): string {
  return `<span id="${prefix}-chapter-status-host-${chapterId}" class="elce-summary__chapter-status-host"><!-- data-part="${prefix}:chapter-status:${chapterId}" --></span>`
}

/** Creates the chapter status icon whose label and state follow reader progress. */
function createChapterStatusPerso(prefix: string, chapterId: string): PersoDoc<string> {
  return {
    id: `${prefix}-chapter-status-${chapterId}`,
    type: 'tag',
    initial: {
      tag: 'span',
      content: '',
      className: 'elce-summary__chapter-status',
      attr: { 'data-reading-status': 'unread', role: 'img', 'aria-label': 'Non lu' },
      move: { target: `${prefix}:chapter-status:${chapterId}` },
    },
    actions: createChapterStatusActions(chapterId),
  }
}

/** Maps every chapter reading state to a stable private presentation event. */
function chapterStatusEventsFor(chapterId: string): readonly string[] {
  return (['locked', 'read', 'partial', 'unread'] as const)
    .map((status) => summaryChapterStatusEvent(chapterId, status))
}

/** Formats the private event used to update one chapter's visible state. */
export function summaryChapterStatusEvent(chapterId: string, status: SummaryChapterReadingStatus): string {
  return `${ELCE_EVENTS.PRESENTATION_CHAPTER_STATUS_PREFIX}${chapterId}:${status}`
}

/** Keeps chapter state actions on the existing presentation event circuit. */
function createChapterStatusActions(
  chapterId: string,
  chapterTitle?: string,
  pageId?: string,
): NonNullable<PersoDoc<string>['actions']> {
  const label = (status: string): string => chapterTitle === undefined ? status : `${chapterTitle}, ${status.toLocaleLowerCase('fr-FR')}`
  const attrs = (status: SummaryChapterReadingStatus) => ({
    ...(pageId === undefined ? {} : {
      href: '#',
      'data-page-id': pageId,
      'data-active': 'false',
      'data-locked': String(status === 'locked'),
      'aria-disabled': String(status === 'locked'),
    }),
    'data-reading-status': status,
    'aria-label': label(status === 'locked' ? 'Verrouillé' : status === 'read' ? 'Lu' : status === 'partial' ? 'Lu partiellement' : 'Non lu'),
  })
  return {
    [summaryChapterStatusEvent(chapterId, 'locked')]: { attr: attrs('locked') },
    [summaryChapterStatusEvent(chapterId, 'read')]: { attr: attrs('read') },
    [summaryChapterStatusEvent(chapterId, 'partial')]: { attr: attrs('partial') },
    [summaryChapterStatusEvent(chapterId, 'unread')]: { attr: attrs('unread') },
    [ELCE_EVENTS.PRESENTATION_MENU_ALL_LOCKED]: { attr: attrs('locked') },
    [ELCE_EVENTS.PRESENTATION_MENU_ALL_AUTHORED]: { attr: attrs('unread') },
  }
}

/** Lists the attributes one menu or summary entry shows for its page state; every presentation site shares them. */
export function menuPageStateAttributes(
  page: Readonly<{ id: string; title: string; active: boolean; allowed: boolean }>,
): Readonly<Record<string, string | boolean>> {
  return {
    'data-page-id': page.id,
    'data-active': String(page.active),
    'data-locked': String(!page.allowed),
    'aria-label': page.allowed ? page.title : `${page.title}, verrouillé`,
    'aria-disabled': String(!page.allowed),
    disabled: !page.allowed,
  }
}

/** Creates a root summary link on the existing Sighty page event. */
function createEntryPerso(prefix: string, entry: SummaryEntry): PersoDoc<string> {
  const chapter = entry.kind === 'chapter'
  const title = plainTextFromValue(entry.title)
  const className = `elce-summary__entry-link elce-summary__entry-link--${entry.kind}`
  const stateEvent = `${ELCE_EVENTS.PRESENTATION_MENU_PAGE_PREFIX}${entry.pageId}`
  return {
    id: `${prefix}-link-${entry.id}`,
    type: 'tag',
    initial: {
      tag: 'a',
      content: title,
      className,
      attr: {
        href: '#',
        'data-page-id': entry.pageId,
        'data-locked': 'false',
        'data-active': 'false',
        ...(entry.kind === 'chapter' ? { 'data-reading-status': 'unread' } : {}),
        'aria-disabled': 'false',
        // Same label as the unread presentation state, so a chapter nobody read needs no event.
        'aria-label': chapter ? `${title}, non lu` : title,
      },
      move: { target: `${prefix}:entry:${entry.id}` },
    },
    emit: {
      click: {
        preventDefault: true,
        event: { name: `${ELCE_EVENTS.MENU_PREFIX}${entry.pageId}`, visibility: 'public' },
      },
    },
    actions: {
      [stateEvent]: {
        attr: {
          'data-active': 'false',
          'data-locked': 'false',
          'aria-disabled': 'false',
          'aria-label': title,
          disabled: false,
        },
      },
      ...(chapter
        ? {
          [`${ELCE_EVENTS.PRESENTATION_CHAPTER_TITLE_PREFIX}${entry.id}`]: {},
          ...createChapterStatusActions(entry.id, title, entry.pageId),
        }
        : {
          [ELCE_EVENTS.PRESENTATION_MENU_ALL_LOCKED]: {
            attr: menuPageStateAttributes({ id: entry.pageId, title, active: false, allowed: false }),
          },
          [ELCE_EVENTS.PRESENTATION_MENU_ALL_AUTHORED]: {
            attr: menuPageStateAttributes({ id: entry.pageId, title, active: false, allowed: true }),
          },
        }),
    },
  }
}

/** Places a decorative image behind the viewport summary content. */
function createBackgroundImage(prefix: string, source: string): PersoDoc<string> {
  return {
    id: `${prefix}-background-image`,
    type: 'img',
    initial: {
      src: source,
      alt: '',
      className: 'elce-summary__background-image',
      move: { target: `${prefix}:background` },
    },
  }
}

/** Creates safe static markup or ordered CodPlay targets for one text value. */
function createInlineMarkup(
  value: ElceTextValue,
  id: string,
  tag: string,
  className?: string,
): InlineMarkupProjection {
  if (plainTextFromValue(value).length === 0) return { markup: '', persos: [] }
  if (typeof value === 'string') {
    const classAttribute = className === undefined ? '' : ` class="${escapeHtmlText(className)}"`
    return { markup: `<${tag} id="${escapeHtmlText(id)}"${classAttribute}>${escapeHtmlText(value)}</${tag}>`, persos: [] }
  }
  const parts = createInlineTextSceneParts(value, id)
  return { markup: wrapInlineTextSceneParts(parts, id, tag, className), persos: parts.persos }
}

/** Escapes author text before embedding it in CodPlay scene markup. */
function escapeHtmlText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

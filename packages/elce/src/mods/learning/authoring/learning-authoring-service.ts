import type { SnapshotFrom } from 'xstate'
import { BDC_TYPE } from '../learning-definition'
import { PAGE_TYPE } from '../learning-definition'
import { CHAPTER_TYPE } from '../organization/learning-organization-config'
import type { MediaType } from '../../../core/media/media-config'
import type { ElceCatalogContents } from '../../../core/catalog/catalog-types'
import { createLearningAnchorDropService } from '../anchoring/learning-anchor-drop-service'
import { mediaTypeFromMimeType } from '../../../domain/media/media-resource-service'
import type { LearningBdc, LearningChapter, LearningDocumentData, LearningPage } from '../document/learning-document-types'
import { learningControllerMachine } from './learning-controller-machine'
import {
  CATALOG_UNIT_KEY,
  DOCUMENT_UNIT_KEY,
  LEARNING_UNIT_KIND,
  ROOT_SCENARIO_KEY,
  chapterScenarioUnitKey,
  bdcUnitKey,
  chapterUnitKey,
  mediaUnitKey,
  pageUnitKey,
} from '../units/learning-unit-types'
import type { LearningCatalogUnit, LearningChapterUnit, LearningDocumentUnit } from '../units/learning-unit-types'
import type { ScenarioEntry } from '../organization/learning-scenario-entry-types'
import { scenarioPageIdsInOrder } from '../organization/learning-scenario-tree'
import type { CatalogTabType } from './learning-authoring-config'
import type { ElceAppContext } from '../../../app/controller/controller-types'
import type { LearningSelection, SectionSelection } from './learning-selection-service'
import type { LearningDocumentCommandService } from '../commands/learning-document-command-service'
import type { MediaMetadata, MediaId } from '../../../core/document/content-document-types'
import type { ResourceDocumentData } from '../../../resources/document/resource-document-types'
import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'

type EditorSnapshot = Pick<SnapshotFrom<typeof learningControllerMachine>, 'context'>

/** Holds only the page, chapter, and document labels displayed by the Scenario region. */
export interface ScenarioViewModel {
  readonly documentName: string
  readonly summaryTitle: LearningDocumentUnit['summary']['title']
  readonly profileProperties: LearningDocumentUnit['profile']['properties']
  readonly scenarioTree: Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'>
  readonly scenarioPageIds: readonly string[]
  readonly scenarioPages: readonly LearningPage[]
  readonly catalogPageIds: readonly string[]
  readonly pageById: ReadonlyMap<string, LearningPage>
  readonly selectedPageId: LearningSelection['selectedPageId']
  readonly selectedChapterId: LearningSelection['selectedChapterId']
  readonly selectedPage: LearningPage | undefined
  readonly selectedChapter: LearningChapter | undefined
}

/** Holds selection and transient editor inputs without assembling the document. */
export interface EditorWorkspaceViewModel {
  readonly selectedPageId: LearningSelection['selectedPageId']
  readonly selectedChapterId: LearningSelection['selectedChapterId']
  readonly selectedCarouselCardBdcId: LearningSelection['selectedCarouselCardBdcId']
  readonly catalogTab: CatalogTabType
  readonly mediaSources: ElceAppContext['mediaSources']
  readonly mediaSourceKey: string
}

/** Holds the selected chapter and the labels needed by its settings form. */
export interface ChapterSettingsViewModel {
  readonly chapter: LearningChapter | undefined
  readonly profileProperties: LearningDocumentUnit['profile']['properties']
  readonly scenarioPages: readonly LearningPage[]
}

/** Holds only the selected page, its BDC tree, scenario labels and settings used by its editors. */
export interface LearningPageEditorViewModel {
  readonly documentUnit: LearningDocumentUnit
  readonly appearanceDocument: ResourceDocumentData
  readonly selectedPageId: LearningSelection['selectedPageId']
  readonly selectedCarouselCardBdcId: LearningSelection['selectedCarouselCardBdcId']
  readonly historyRestore: Readonly<{ selection: SectionSelection | null }> | null
  readonly selectedPage: LearningPage | undefined
  readonly selectedPageBdcs: readonly LearningBdc[]
  readonly bdcById: ReadonlyMap<string, LearningBdc>
  readonly scenarioPages: readonly LearningPage[]
  readonly pageChapter: LearningChapterUnit | undefined
  readonly pageHasQuestion: boolean
  readonly pageHasCarousel: boolean
  readonly pageHasContent: boolean
  readonly mediaMetadataById: ReadonlyMap<MediaId, MediaMetadata>
  readonly mediaById: Readonly<Record<MediaId, Readonly<{ name: string; type: MediaType; source: string | null }>>>
  readonly mediaSources: ElceAppContext['mediaSources']
  readonly unitKeys: readonly string[]
}

/** Holds the catalogue entries and current page handles used by the right panel. */
export interface LearningCatalogViewModel {
  readonly catalogContents: ElceCatalogContents
  readonly selectedPageBdcIds: readonly string[]
  readonly unitKeys: readonly string[]
}

/** Holds only the target and inherited appearance values shown by the Style panel. */
export interface LearningAppearanceViewModel {
  readonly documentAppearance: LearningDocumentUnit['appearance']
  readonly customAppearanceColors: LearningDocumentUnit['customAppearanceColors']
  readonly appearanceDocument: ResourceDocumentData
  readonly targetPage: LearningPage | undefined
  readonly targetBdc: LearningBdc | undefined
  readonly pageBdcTree: readonly LearningBdc[]
  readonly pageIndex: number
  readonly unitKeys: readonly string[]
}

/** Holds the Summary, profile and scenario units used by the profile settings panel. */
export interface LearningSummaryProfileViewModel {
  readonly summary: LearningDocumentUnit['summary']
  readonly profile: LearningDocumentUnit['profile']
  readonly scenarioTree: Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'>
  readonly scenarioPageIds: readonly string[]
  readonly scenarioPages: readonly LearningPage[]
  readonly medias: readonly MediaMetadata[]
  readonly unitKeys: readonly string[]
}

export interface LearningPageBdcAvailability {
  readonly canCreateAvatar: boolean
  readonly canCreateQuestion: boolean
  readonly canCreateSection: boolean
  readonly canCreateEvaluationResult: boolean
  readonly canCreateSummary: boolean
  readonly canCreateCarousel: boolean
  readonly canCreateStandaloneCard: boolean
  readonly canCreateStatisticalGraph: boolean
}

/** Owns the Learning authoring projection and creation rules used by its views. */
export class LearningAuthoringService {
  private readonly documentCommands: Pick<LearningDocumentCommandService, 'childBdcIdsOf'>
  private readonly anchorDropService = createLearningAnchorDropService()

  public constructor(documentCommands: Pick<LearningDocumentCommandService, 'childBdcIdsOf'>) {
    this.documentCommands = documentCommands
  }

  /** Reads the Scenario's document labels, ordered entries, pages, and chapters directly from their units. */
  public selectScenarioViewModel(snapshot: EditorSnapshot): ScenarioViewModel {
    const { context } = snapshot
    const units = context.units.units
    const document = units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
    const scenarioTree = readScenarioTree(units)
    const scenarioPageIds = scenarioPageIdsInOrder(scenarioTree)
    const catalog = units.read(CATALOG_UNIT_KEY) as LearningCatalogUnit
    const pageById = new Map<string, LearningPage>(units.keysOfKind(LEARNING_UNIT_KIND.PAGE).flatMap((key) => {
      const page = units.read(key) as LearningPage | undefined
      return page === undefined ? [] : [[page.id, page] as const]
    }))
    const selectedPageId = context.selection.selectedPageId
    const selectedChapterId = context.selection.selectedChapterId

    return {
      documentName: document.name,
      summaryTitle: document.summary.title,
      profileProperties: document.profile.properties,
      scenarioTree,
      scenarioPageIds,
      scenarioPages: scenarioPageIds.flatMap((pageId) => {
        const page = pageById.get(pageId)
        return page === undefined ? [] : [page]
      }),
      catalogPageIds: catalog.pageIds,
      pageById,
      selectedPageId,
      selectedChapterId,
      selectedPage: (selectedPageId === null ? undefined : pageById.get(selectedPageId)) ?? pageById.values().next().value,
      selectedChapter: selectedChapterId === null ? undefined : scenarioTree.chapters.find((chapter) => chapter.id === selectedChapterId),
    }
  }

  /** Selects only editor selection, history, catalog-tab and media-source state. */
  public selectWorkspaceViewModel(snapshot: EditorSnapshot): EditorWorkspaceViewModel {
    const { context } = snapshot
    return {
      selectedPageId: context.selection.selectedPageId,
      selectedChapterId: context.selection.selectedChapterId,
      selectedCarouselCardBdcId: context.selection.selectedCarouselCardBdcId,
      catalogTab: context.composition.catalogTab,
      mediaSources: context.mediaSources,
      mediaSourceKey: Object.keys(context.mediaSources).sort().join('|'),
    }
  }

  /** Reads only reusable catalogue entries and the selected page's placement handles. */
  public selectCatalogViewModel(snapshot: EditorSnapshot): LearningCatalogViewModel {
    const { context } = snapshot
    const units = context.units.units
    const document = units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
    const catalog = units.read(CATALOG_UNIT_KEY) as LearningCatalogUnit
    const catalogBdcs = catalog.bdcIds.flatMap((bdcId) => {
      const bdc = units.read(bdcUnitKey(bdcId)) as LearningBdc | undefined
      return bdc === undefined ? [] : [bdc]
    })
    const medias = units.keysOfKind(LEARNING_UNIT_KIND.MEDIA).flatMap((key) => {
      const media = units.read(key) as MediaMetadata | undefined
      return media === undefined ? [] : [media]
    })
    const selectedPage = context.selection.selectedPageId === null
      ? undefined
      : units.read(pageUnitKey(context.selection.selectedPageId)) as LearningPage | undefined

    return {
      catalogContents: this.anchorDropService.catalogContents({
        id: document.id,
        pages: [],
        catalogPageIds: catalog.pageIds,
        bdcs: catalogBdcs,
        catalogBdcIds: catalog.bdcIds,
        medias,
        appearance: document.appearance,
      }),
      selectedPageBdcIds: selectedPage?.bdcIds ?? [],
      unitKeys: [CATALOG_UNIT_KEY, ...catalog.bdcIds.map(bdcUnitKey), ...(selectedPage === undefined ? [] : [pageUnitKey(selectedPage.id)])],
    }
  }

  /** Selects one appearance target and only the BDCs and page it inherits from. */
  public selectAppearanceViewModel(snapshot: EditorSnapshot, requestedTarget: AppearanceTarget): LearningAppearanceViewModel {
    const units = snapshot.context.units.units
    const document = units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
    const targetPage = requestedTarget.kind === 'page'
      ? units.read(pageUnitKey(requestedTarget.pageId)) as LearningPage | undefined
      : undefined
    const targetBdc = requestedTarget.kind === 'bdc'
      ? units.read(bdcUnitKey(requestedTarget.bdcId)) as LearningBdc | undefined
      : undefined
    const target = requestedTarget.kind === 'page' && targetPage === undefined
      || requestedTarget.kind === 'bdc' && targetBdc === undefined
      ? { kind: 'document' as const }
      : requestedTarget
    const inheritedBdcs: LearningBdc[] = []
    let currentBdc = targetBdc
    while (currentBdc !== undefined) {
      inheritedBdcs.push(currentBdc)
      currentBdc = currentBdc.parentBdcId === null
        ? undefined
        : units.read(bdcUnitKey(currentBdc.parentBdcId)) as LearningBdc | undefined
    }
    const inheritedPageId = target.kind === 'page'
      ? targetPage?.id
      : inheritedBdcs.find((bdc) => bdc.pageId !== null)?.pageId
    const inheritedPage = inheritedPageId == null
      ? undefined
      : targetPage?.id === inheritedPageId
        ? targetPage
        : units.read(pageUnitKey(inheritedPageId)) as LearningPage | undefined
    const pageBdcTree: LearningBdc[] = []
    const pendingBdcIds = [...(target.kind === 'page' ? targetPage?.bdcIds ?? [] : [])]
    const pageBdcById = new Map<string, LearningBdc>()
    while (pendingBdcIds.length > 0) {
      const bdcId = pendingBdcIds.pop()
      if (bdcId === undefined || pageBdcById.has(bdcId)) continue
      const bdc = units.read(bdcUnitKey(bdcId)) as LearningBdc | undefined
      if (bdc === undefined) continue
      pageBdcById.set(bdc.id, bdc)
      pendingBdcIds.push(...this.documentCommands.childBdcIdsOf(bdc))
    }
    pageBdcTree.push(...pageBdcById.values())
    const appearanceBdcs = [...new Map([...inheritedBdcs, ...pageBdcTree].map((bdc) => [bdc.id, bdc])).values()]
    const appearanceDocument: ResourceDocumentData = {
      id: document.id,
      pages: inheritedPage === undefined ? [] : [inheritedPage],
      catalogPageIds: [],
      bdcs: appearanceBdcs,
      catalogBdcIds: [],
      medias: [],
      appearance: document.appearance,
    }
    const pageIndex = inheritedPage === undefined
      ? -1
      : units.keysOfKind(LEARNING_UNIT_KIND.PAGE).indexOf(pageUnitKey(inheritedPage.id))

    return {
      documentAppearance: document.appearance,
      customAppearanceColors: document.customAppearanceColors,
      appearanceDocument,
      targetPage: target.kind === 'page' ? targetPage : undefined,
      targetBdc: target.kind === 'bdc' ? targetBdc : undefined,
      pageBdcTree,
      pageIndex,
      unitKeys: [
        DOCUMENT_UNIT_KEY,
        ...(inheritedPage === undefined ? [] : [pageUnitKey(inheritedPage.id)]),
        ...appearanceBdcs.map((bdc) => bdcUnitKey(bdc.id)),
      ],
    }
  }

  /** Reads the Summary, profile and scenario values shown by the open profile settings panel. */
  public selectSummaryProfileViewModel(snapshot: EditorSnapshot): LearningSummaryProfileViewModel {
    const units = snapshot.context.units.units
    const document = units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
    const scenarioTree = readScenarioTree(units)
    const scenarioPageIds = scenarioPageIdsInOrder(scenarioTree)
    const scenarioPages = scenarioPageIds.flatMap((pageId) => {
      const page = units.read(pageUnitKey(pageId)) as LearningPage | undefined
      return page === undefined ? [] : [page]
    })
    const mediaKeys = units.keysOfKind(LEARNING_UNIT_KIND.MEDIA)

    return {
      summary: document.summary,
      profile: document.profile,
      scenarioTree,
      scenarioPageIds,
      scenarioPages,
      medias: mediaKeys.flatMap((key) => {
        const media = units.read(key) as MediaMetadata | undefined
        return media === undefined ? [] : [media]
      }),
      unitKeys: [
        DOCUMENT_UNIT_KEY,
        CATALOG_UNIT_KEY,
        ROOT_SCENARIO_KEY,
        ...scenarioTree.chapters.flatMap((chapter) => [chapterUnitKey(chapter.id), chapterScenarioUnitKey(chapter.id)]),
        ...units.keysOfKind(LEARNING_UNIT_KIND.PAGE),
        ...units.keysOfKind(LEARNING_UNIT_KIND.BDC),
        ...mediaKeys,
      ],
    }
  }

  /** Reads the project title from its owning document unit. */
  public selectProjectName(snapshot: EditorSnapshot): string {
    return (snapshot.context.units.units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit).name
  }

  /** Reads the selected chapter and its text-field context without assembling the document. */
  public selectChapterSettingsViewModel(snapshot: EditorSnapshot): ChapterSettingsViewModel {
    const { context } = snapshot
    const units = context.units.units
    const document = units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
    const scenarioTree = readScenarioTree(units)
    const scenarioPageIds = scenarioPageIdsInOrder(scenarioTree)
    const scenarioPages = scenarioPageIds.flatMap((pageId) => {
      const page = units.read(`${LEARNING_UNIT_KIND.PAGE}:${pageId}`) as LearningPage | undefined
      return page === undefined ? [] : [page]
    })
    const selectedChapter = context.selection.selectedChapterId === null
      ? undefined
      : scenarioTree.chapters.find((chapter) => chapter.id === context.selection.selectedChapterId)

    return { chapter: selectedChapter, profileProperties: document.profile.properties, scenarioPages }
  }

  /** Reads only the selected page's units and the page labels its text fields can link to. */
  public selectPageEditorViewModel(snapshot: EditorSnapshot): LearningPageEditorViewModel {
    const { context } = snapshot
    const units = context.units.units
    const documentUnit = units.read(DOCUMENT_UNIT_KEY) as LearningDocumentUnit
    const scenarioTree = readScenarioTree(units)
    const scenarioPageIds = scenarioPageIdsInOrder(scenarioTree)
    const scenarioPages = scenarioPageIds.flatMap((pageId) => {
      const page = units.read(pageUnitKey(pageId)) as LearningPage | undefined
      return page === undefined ? [] : [page]
    })
    const selectedPage = (context.selection.selectedPageId === null
      ? undefined
      : units.read(pageUnitKey(context.selection.selectedPageId)) as LearningPage | undefined)
      ?? units.keysOfKind(LEARNING_UNIT_KIND.PAGE).flatMap((key) => {
        const page = units.read(key) as LearningPage | undefined
        return page === undefined ? [] : [page]
      })[0]
    const pageChapter = selectedPage?.chapterId == null
      ? undefined
      : units.read(chapterUnitKey(selectedPage.chapterId)) as LearningChapterUnit | undefined
    const selectedPageBdcs = selectedPage?.bdcIds.flatMap((bdcId) => {
      const bdc = units.read(bdcUnitKey(bdcId)) as LearningBdc | undefined
      if (bdc === undefined) return []
      switch (bdc.type) {
        case BDC_TYPE.AVATAR:
          return bdc.avatar == null ? [] : [bdc]
        case BDC_TYPE.SECTION:
          return bdc.section === null ? [] : [bdc]
        case BDC_TYPE.QUESTION:
          return bdc.question === null ? [] : [bdc]
        case BDC_TYPE.EVALUATION_RESULT:
          return bdc.evaluationResult == null ? [] : [bdc]
        case BDC_TYPE.CAROUSEL:
          return bdc.carousel == null ? [] : [bdc]
        case BDC_TYPE.CARD:
          return bdc.card == null ? [] : [bdc]
        case BDC_TYPE.STATISTICAL_GRAPH:
          return bdc.statisticalGraph == null ? [] : [bdc]
        case BDC_TYPE.SUMMARY:
          return [bdc]
        default:
          return []
      }
    }) ?? []
    const bdcById = new Map<string, LearningBdc>()
    const pending = [...selectedPageBdcs]
    while (pending.length > 0) {
      const bdc = pending.pop()
      if (bdc === undefined || bdcById.has(bdc.id)) continue
      bdcById.set(bdc.id, bdc)
      for (const childId of this.documentCommands.childBdcIdsOf(bdc)) {
        const child = units.read(bdcUnitKey(childId)) as LearningBdc | undefined
        if (child !== undefined) pending.push(child)
      }
    }
    const mediaMetadataById = new Map<MediaId, MediaMetadata>([...bdcById.values()].flatMap((bdc) => {
      const mediaId = mediaIdOfBdc(bdc)
      if (mediaId === null) return []
      const media = units.read(mediaUnitKey(mediaId)) as MediaMetadata | undefined
      return media === undefined ? [] : [[media.id, media] as const]
    }))
    const mediaSources = context.mediaSources
    const mediaById = Object.fromEntries([...mediaMetadataById.values()].flatMap((media) => {
      const type = mediaTypeFromMimeType(media.mimeType)
      return type === null ? [] : [[media.id, { name: media.name, type, source: mediaSources[media.id] ?? null }]]
    }))
    const pageList = selectedPage === undefined ? [] : [selectedPage]
    const bdcs = [...bdcById.values()]
    const medias = [...mediaMetadataById.values()]
    const appearanceDocument: ResourceDocumentData = {
      id: documentUnit.id,
      pages: pageList,
      catalogPageIds: [],
      bdcs,
      catalogBdcIds: [],
      medias,
      appearance: documentUnit.appearance,
    }
    const unitKeys = [
      DOCUMENT_UNIT_KEY,
      ROOT_SCENARIO_KEY,
      ...scenarioTree.chapters.flatMap((chapter) => [
        chapterUnitKey(chapter.id),
        chapterScenarioUnitKey(chapter.id),
      ]),
      ...scenarioPages.map((page) => pageUnitKey(page.id)),
      ...(selectedPage === undefined ? [] : [pageUnitKey(selectedPage.id)]),
      ...(pageChapter === undefined ? [] : [chapterUnitKey(pageChapter.id)]),
      ...bdcs.map((bdc) => bdcUnitKey(bdc.id)),
      ...medias.map((media) => mediaUnitKey(media.id)),
    ]

    return {
      documentUnit,
      appearanceDocument,
      selectedPageId: context.selection.selectedPageId,
      selectedCarouselCardBdcId: context.selection.selectedCarouselCardBdcId,
      historyRestore: context.historyRestore === null
        ? null
        : { selection: context.historyRestore.selection.sectionSelection },
      selectedPage,
      selectedPageBdcs,
      bdcById,
      scenarioPages,
      pageChapter,
      pageHasQuestion: selectedPageBdcs.some((bdc) => bdc.type === BDC_TYPE.QUESTION),
      pageHasCarousel: selectedPageBdcs.some((bdc) => bdc.type === BDC_TYPE.CAROUSEL),
      pageHasContent: selectedPageBdcs.some((bdc) => bdc.type !== BDC_TYPE.AVATAR),
      mediaMetadataById,
      mediaById,
      mediaSources,
      unitKeys: [...new Set(unitKeys)],
    }
  }

  /** Computes the existing Learning page-type and chapter creation whitelist. */
  public pageBdcAvailability(view: LearningPageEditorViewModel): LearningPageBdcAvailability {
    const page = view.selectedPage
    const isFlux = page?.type === PAGE_TYPE.FLUX
    const isDiapo = page?.type === PAGE_TYPE.DIAPO
    const isEvaluationChapter = page?.chapterId !== null
      && page?.chapterId !== undefined
      && view.pageChapter?.type === CHAPTER_TYPE.EVALUATION

    return {
      canCreateAvatar: isDiapo && view.pageHasCarousel && !view.selectedPageBdcs.some((bdc) => bdc.type === BDC_TYPE.AVATAR),
      canCreateQuestion: (isFlux || isDiapo)
        && !view.pageHasQuestion
        && (!isDiapo || !view.pageHasContent),
      canCreateSection: isFlux,
      canCreateEvaluationResult: (isFlux || isDiapo)
        && isEvaluationChapter
        && (!isDiapo || !view.pageHasContent),
      canCreateSummary: isFlux || (isDiapo && !view.pageHasContent),
      canCreateCarousel: isFlux || (isDiapo && !view.pageHasContent && !view.pageHasCarousel),
      canCreateStandaloneCard: isFlux || (isDiapo && !view.pageHasContent),
      canCreateStatisticalGraph: isFlux || (isDiapo && !view.pageHasContent),
    }
  }

  /** Delegates BDC move admission to the Learning document command service. */
  public canMoveBdcToPage(snapshot: EditorSnapshot, bdcId: string, pageId: string, index: number): boolean {
    const units = snapshot.context.units.units
    const page = units.read(pageUnitKey(pageId)) as LearningPage | undefined
    const bdc = units.read(bdcUnitKey(bdcId)) as LearningBdc | undefined
    return page !== undefined && bdc !== undefined && bdc.parentBdcId === null && Number.isInteger(index)
  }
}

/** Compares root editor inputs without comparing any document values. */
export function editorWorkspaceViewModelEqual(left: EditorWorkspaceViewModel, right: EditorWorkspaceViewModel): boolean {
  return left.selectedPageId === right.selectedPageId
    && left.selectedChapterId === right.selectedChapterId
    && left.selectedCarouselCardBdcId === right.selectedCarouselCardBdcId
    && left.catalogTab === right.catalogTab
    && left.mediaSourceKey === right.mediaSourceKey
    && sameMediaSources(left.mediaSources, right.mediaSources)
}

/** Compares source URLs by value so duplicate registration does not refresh the editor. */
function sameMediaSources(
  left: ElceAppContext['mediaSources'],
  right: ElceAppContext['mediaSources'],
): boolean {
  const leftMediaIds = Object.keys(left)
  const rightMediaIds = Object.keys(right)
  return leftMediaIds.length === rightMediaIds.length
    && leftMediaIds.every((mediaId) => left[mediaId] === right[mediaId])
}

/** Reads the ordered scenario units used to derive page labels. */
function readScenarioTree(units: EditorSnapshot['context']['units']['units']): Pick<LearningDocumentData, 'chapters' | 'scenarioEntries'> {
  const scenarioEntries = units.read(ROOT_SCENARIO_KEY) as readonly ScenarioEntry[]
  const chapters = units.keysOfKind(LEARNING_UNIT_KIND.CHAPTER).flatMap((key) => {
    const chapter = units.read(key) as LearningChapterUnit | undefined
    if (chapter === undefined) return []
    return [{
      ...chapter,
      entries: units.read(chapterScenarioUnitKey(chapter.id)) as LearningChapter['entries'],
    }]
  })
  return { scenarioEntries, chapters }
}

/** Returns the media unit directly referenced by one BDC, when it has one. */
function mediaIdOfBdc(bdc: LearningBdc): MediaId | null {
  switch (bdc.type) {
    case BDC_TYPE.QUESTION:
      return bdc.question?.mediaId ?? null
    case BDC_TYPE.CARD:
      return bdc.card?.mediaId ?? null
    case BDC_TYPE.AVATAR:
      return bdc.avatar?.take?.audioMediaId ?? null
    default:
      return null
  }
}

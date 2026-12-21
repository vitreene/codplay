import { on, type Handle, type RemixNode } from 'remix/component'

import { UserRound, Activity, BadgeCheck, ClipboardCheck, FileText, Folder, Images, List, ListChecks, RectangleHorizontal } from 'lucide-static'
import { BDC_TYPE } from '../learning-definition'
import { CHAPTER_TYPE_CONFIG } from '../organization/learning-organization-config'
import { CATALOG_REFERENCE } from '../../../core/catalog/catalog-config'
import { BDC_ORDER } from '../../../core/document/content-location'
import type { LearningBdc, LearningPage } from '../document/learning-document-types'
import type { LearningEditorFacade } from './learning-editor-facade'
import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'
import type { LearningPageEditorViewModel } from './learning-authoring-service'
import { LearningEditorContextProvider } from '../composition/learning-editor-context'
import { renderLucideIcon } from '../../../core/authoring/lucide-static-icon'
import { getLearningPageTypeIcon } from './learning-page-type-icon'
import type { RemixRenderHandle } from '../../../app/remix/remix-render-handle'
import { renderRemixSectionEditor } from '../../../resources/bdcs/section/authoring/section-editor-remix-view'
import type { SectionEditorData } from '../../../resources/bdcs/section/authoring/section-editor-remix-view'
import { SectionEditorSession } from '../../../resources/bdcs/section/authoring/section-editor-session'
import { createLearningSectionTextFeature } from '../profile/authoring/learning-section-text-feature'
import type { ResourceTextFieldFeature } from '../../../core/authoring/resource-text-field-feature'
import type { LearningTextFieldFeature } from '../inline-text/learning-inline-text-field'
import { LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES } from '../profile/authoring/learning-profile-text-field-attributes'
import { createLearningPresetBuilder } from '../learning-presets'
import { appearanceClassNameForTarget } from '../../../builders/scene-style/appearance-class-names'
import { createAppearanceTargetStyleSheet } from '../../../player/appearance-scene-style-sheet'
import { renderQuestionEditor } from '../../../resources/bdcs/question/authoring/question-editor.tsx'
import { renderRemixEvaluationResultEditor } from './learning-evaluation-result-editor'
import { renderRemixCardEditor } from '../../../resources/bdcs/card/authoring/remix-card-editor'
import { RemixAvatarEditor } from '../../../resources/bdcs/avatar/authoring/remix-avatar-editor'
import { RemixCarouselEditor } from '../../../resources/bdcs/carousel/authoring/remix-carousel-editor'
import { mediaTypeFromMimeType } from '../../../domain/media/media-resource-service'
import { renderRemixStatisticalGraphEditor } from '../../../resources/bdcs/statistical-graph/authoring/remix-statistical-graph-editor'
import { renderAppearanceTrigger } from '../../../core/authoring/appearance-trigger'
import { renderPageEditorView } from '../../../core/authoring/page/page-editor-view'
import { installOutsideMenuDismissal } from '../../../core/authoring/menus/outside-menu-dismissal'
import { createLearningTextFieldFeature } from '../inline-text/learning-inline-text-field'
import { renderSummaryBdcEditor } from '../../../resources/bdcs/summary/authoring/summary-bdc-editor'
import { RelevantUnitChanges } from '../../../core/units/relevant-unit-changes'
import { bdcUnitKey } from '../units/learning-unit-types'
import type { LearningChapterUnit } from '../units/learning-unit-types'

interface LearningPageEditorProps {
  readonly onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void
}

const chapterTypeIcons = {
  folder: Folder,
  'clipboard-check': ClipboardCheck,
} as const

/** Renders the selected page and all of its BDC editors in Remix. */
export function LearningPageEditor(handle: Handle<LearningPageEditorProps>) {
  const { controller, actions } = handle.context.get(LearningEditorContextProvider)
  if (controller === null || actions === null) return () => null

  const current = { view: actions.authoring.selectPageEditorViewModel(controller.getSnapshot()) }
  const sectionSession = new SectionEditorSession()
  const sectionData = { data: createSectionEditorData(current.view) }
  const presetBuilder = createLearningPresetBuilder()
  let draggedBdcId: string | null = null
  let dropTargetId: string | null = null
  let editingAnchorBdcId: string | null = null
  let isAddContentMenuOpen = false
  let trashAnimationToken = 0
  let trashAnimationTimer: ReturnType<typeof setTimeout> | undefined
  let stopRelevantChanges = (): void => undefined

  /** Replaces the page projection and follows only the units used by that page. */
  const refreshPageView = (snapshot: Parameters<typeof actions.authoring.selectPageEditorViewModel>[0]): void => {
    const nextView = actions.authoring.selectPageEditorViewModel(snapshot)
    if (pageEditorViewModelEqual(current.view, nextView)) return
    const previousRestore = current.view.historyRestore
    current.view = nextView
    sectionData.data = createSectionEditorData(nextView)
    for (const bdc of nextView.selectedPageBdcs) {
      if (bdc.type === BDC_TYPE.SECTION && bdc.section !== null) {
        sectionSession.updateSection(bdc.id, bdc.section, new Map([...nextView.bdcById.values()].flatMap((candidate) =>
          candidate.type === BDC_TYPE.LIST && candidate.list != null && candidate.parentBdcId === bdc.id
            ? [[candidate.id, candidate.list] as const]
            : [])))
      }
    }
    stopRelevantChanges()
    const relevantChanges = new RelevantUnitChanges(controller, [], () => refreshPageView(controller.getSnapshot()), nextView.unitKeys)
    stopRelevantChanges = () => relevantChanges.stop()
    if (!handle.signal.aborted) void handle.update().then(() => {
      const restore = current.view.historyRestore
      if (restore === null || restore === previousRestore || restore.selection === null) return
      sectionSession.restoreSelection(restore.selection)
    })
  }

  /** Updates transient visibility for the selected page's add-content menu. */
  const updateAddContentMenuOpen = (isOpen: boolean): void => {
    if (isAddContentMenuOpen === isOpen) return
    isAddContentMenuOpen = isOpen
    if (!handle.signal.aborted) void handle.update()
  }

  const updateDropTarget = (targetId: string | null): void => {
    if (dropTargetId === targetId) return
    dropTargetId = targetId
    if (!handle.signal.aborted) void handle.update()
  }
  const animateTrashDropSuccess = (): void => {
    trashAnimationToken += 1
    if (trashAnimationTimer !== undefined) clearTimeout(trashAnimationTimer)
    if (!handle.signal.aborted) void handle.update()
    trashAnimationTimer = setTimeout(() => {
      trashAnimationTimer = undefined
      trashAnimationToken = 0
      if (!handle.signal.aborted) void handle.update()
    }, 420)
  }
  const setEditingAnchorBdc = (bdcId: string | null): void => {
    editingAnchorBdcId = bdcId
    if (handle.signal.aborted) return
    void handle.update().then(() => {
      if (bdcId === null || handle.signal.aborted) return
      document.getElementById(`elce-anchor-card-editor-${bdcId}`)?.scrollIntoView({ block: 'nearest' })
    })
  }

  handle.queueTask(() => {
    const removeAddContentMenuDismissal = installOutsideMenuDismissal({
      getRoot: () => {
        const pageId = current.view.selectedPage?.id
        return pageId === undefined ? null : document.getElementById(`elce-page-bdc-add-${pageId}`)
      },
      isOpen: () => isAddContentMenuOpen,
      onDismiss: () => updateAddContentMenuOpen(false),
    })
    const relevantChanges = new RelevantUnitChanges(controller, [], () => refreshPageView(controller.getSnapshot()), current.view.unitKeys)
    stopRelevantChanges = () => relevantChanges.stop()
    const subscription = controller.subscribe((snapshot) => {
      const selection = snapshot.context.selection
      const historySelection = snapshot.context.historyRestore?.selection.sectionSelection ?? null
      const previousHistorySelection = current.view.historyRestore?.selection ?? null
      if (selection.selectedPageId === current.view.selectedPageId
        && selection.selectedCarouselCardBdcId === current.view.selectedCarouselCardBdcId
        && historySelection === previousHistorySelection
        && samePageEditorMediaSources(current.view.mediaSources, snapshot.context.mediaSources)) return
      refreshPageView(snapshot)
    })
    handle.signal.addEventListener('abort', () => {
      subscription.unsubscribe()
      stopRelevantChanges()
      removeAddContentMenuDismissal()
      sectionSession.destroy()
      if (trashAnimationTimer !== undefined) clearTimeout(trashAnimationTimer)
    }, { once: true })
  })

  return () => renderPageEditor(current.view, actions, {
    actions,
    handle,
    current,
    sectionSession,
    sectionData,
    presetBuilder,
    draggedBdcId: () => draggedBdcId,
    setDraggedBdcId: (bdcId) => { draggedBdcId = bdcId },
    dropTargetId: () => dropTargetId,
    updateDropTarget,
    trashAnimationToken: () => trashAnimationToken,
    animateTrashDropSuccess,
    hasBdc: (bdcId) => controller.getSnapshot().context.units.units.has(bdcUnitKey(bdcId)),
    editingAnchorBdcId,
    setEditingAnchorBdc,
    isAddContentMenuOpen: () => isAddContentMenuOpen,
    updateAddContentMenuOpen,
    onOpenAppearanceTarget: handle.props.onOpenAppearanceTarget,
    canMoveBdcToPage: (bdcId, pageId, index) => actions.authoring.canMoveBdcToPage(controller.getSnapshot(), bdcId, pageId, index),
  })
}

interface PageEditorRenderState {
  readonly actions: LearningEditorFacade
  readonly handle: RemixRenderHandle
  readonly current: { view: LearningPageEditorViewModel }
  readonly sectionSession: SectionEditorSession
  readonly sectionData: { data: SectionEditorData }
  readonly presetBuilder: ReturnType<typeof createLearningPresetBuilder>
  readonly draggedBdcId: () => string | null
  readonly setDraggedBdcId: (bdcId: string | null) => void
  readonly dropTargetId: () => string | null
  readonly updateDropTarget: (targetId: string | null) => void
  readonly trashAnimationToken: () => number
  readonly animateTrashDropSuccess: () => void
  readonly hasBdc: (bdcId: string) => boolean
  readonly editingAnchorBdcId: string | null
  readonly setEditingAnchorBdc: (bdcId: string | null) => void
  readonly isAddContentMenuOpen: () => boolean
  readonly updateAddContentMenuOpen: (isOpen: boolean) => void
  readonly onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void
  readonly canMoveBdcToPage: (bdcId: string, pageId: string, index: number) => boolean
}

/** Selects only the document and presentation values consumed by the Section editor. */
function createSectionEditorData(view: LearningPageEditorViewModel): SectionEditorData {
  return {
    bdcById: view.bdcById,
    selectedPageId: view.selectedPage?.id ?? null,
    historySelection: view.historyRestore?.selection ?? null,
    mediaSources: view.mediaSources,
    mediaMetadataById: view.mediaMetadataById,
    mediaById: view.mediaById,
  }
}

/** Renders the page title, author commands, and ordered BDC sequence. */
function renderPageEditor(view: LearningPageEditorViewModel, actions: LearningEditorFacade, state: PageEditorRenderState): RemixNode {
  const page = view.selectedPage
  const textFieldFeature = createLearningTextFieldFeature(
    view.documentUnit.profile.properties,
    view.scenarioPages,
  )
  const availability = actions.authoring.pageBdcAvailability(view)

  const addSection = (): void => {
    if (availability.canCreateSection && page !== undefined) actions.createSection(page.id, page.bdcIds.length)
    state.updateAddContentMenuOpen(false)
  }
  const addQuestion = (): void => {
    if (page !== undefined && availability.canCreateQuestion) {
      actions.createQuestion(page.id, page.bdcIds.length)
    }
    state.updateAddContentMenuOpen(false)
  }
  /** Adds one list-only Summary BDC at the end of the selected page. */
  const addSummary = (): void => {
    if (page !== undefined && availability.canCreateSummary) actions.createSummary(page.id, page.bdcIds.length)
    state.updateAddContentMenuOpen(false)
  }
  const addEvaluationResult = (): void => {
    if (page !== undefined && availability.canCreateEvaluationResult) {
      actions.createEvaluationResult(page.id, page.bdcIds.length)
    }
    state.updateAddContentMenuOpen(false)
  }
  const addCarousel = (): void => {
    if (page !== undefined && availability.canCreateCarousel) {
      actions.createCarousel(page.id, page.bdcIds.length)
    }
    state.updateAddContentMenuOpen(false)
  }
  const addStandaloneCard = (): void => {
    if (page !== undefined && availability.canCreateStandaloneCard) actions.createStandaloneCard(page.id)
    state.updateAddContentMenuOpen(false)
  }
  const addStatisticalGraph = (): void => {
    if (page !== undefined && availability.canCreateStatisticalGraph) {
      actions.createStatisticalGraph(page.id, page.bdcIds.length)
    }
    state.updateAddContentMenuOpen(false)
  }

  return renderPageEditorView({
    page,
    sequence: view.selectedPageBdcs.map((bdc) => {
      const navigation = bdcNavigationPresentation(bdc)
      return {
        bdcId: bdc.id,
        index: page?.bdcIds.indexOf(bdc.id) ?? -1,
        navigationIcon: renderLucideIcon(navigation.icon, `elce-page-bdc-navigation-icon-${bdc.id}`),
        navigationLabel: navigation.label,
      }
    }),
    dropTarget: state.dropTargetId(),
    trashAnimationToken: state.trashAnimationToken(),
    addContentMenu: [
      renderCreateButton('elce-section-create', 'Ajouter un bloc texte', 'Texte', FileText, !availability.canCreateSection, addSection),
      renderCreateButton('elce-question-create', 'Ajouter un bloc quiz', 'Quiz', ListChecks, !availability.canCreateQuestion, addQuestion),
      renderCreateButton('elce-avatar-create', 'Ajouter un Avatar', 'Avatar', UserRound, !availability.canCreateAvatar, () => { if (page !== undefined && availability.canCreateAvatar) actions.createAvatar(page.id, page.bdcIds.length); state.updateAddContentMenuOpen(false) }),
      renderCreateButton('elce-carousel-create', 'Ajouter un bloc Carousel', 'Carousel', Images, !availability.canCreateCarousel, addCarousel),
      page === undefined ? null : renderCreateButton('elce-card-create', 'Ajouter une carte', 'Carte', RectangleHorizontal, !availability.canCreateStandaloneCard, addStandaloneCard),
      page === undefined ? null : renderCreateButton('elce-statistical-graph-create', 'Ajouter un graphe', 'Graphe', Activity, !availability.canCreateStatisticalGraph, addStatisticalGraph),
      availability.canCreateEvaluationResult
        ? renderCreateButton('elce-evaluation-result-create', 'Ajouter un bloc résultat', 'Résultat', BadgeCheck, false, addEvaluationResult)
        : null,
      page === undefined ? null : renderCreateButton('elce-summary-create', 'Ajouter un sommaire', 'Sommaire', List, !availability.canCreateSummary, addSummary),
    ],
    isAddContentMenuOpen: state.isAddContentMenuOpen(),
    onToggleAddContentMenu: () => state.updateAddContentMenuOpen(!state.isAddContentMenuOpen()),
    chapterTitle: view.pageChapter === undefined ? null : renderPageChapterTitle(view.pageChapter, actions, textFieldFeature),
    textFieldFeature,
    renderPageTypeMark: (currentPage) => renderLucideIcon(
      getLearningPageTypeIcon(currentPage.type),
      `elce-page-type-icon-${currentPage.id}`,
    ),
    onRenamePage: (pageId, name) => actions.renamePage(pageId, name),
    onOpenAppearanceTarget: state.onOpenAppearanceTarget,
    renderBdcEditor: (bdcId) => {
      if (page === undefined) return null
      const bdc = view.selectedPageBdcs.find((candidate) => candidate.id === bdcId)
      return bdc === undefined ? null : renderBdcEditor(bdc, page, view, actions, state, textFieldFeature)
    },
    onStartBdcDrag: (event, bdcId) => beginBdcDrag(event, bdcId, state),
    onEndBdcDrag: () => endBdcDrag(state),
    onDragOverBdcNavigationItem: (event, bdcId, index) => dragOverBdcNavigationItem(event, bdcId, index, state),
    onDropBdcNavigationItem: (event, bdcId, index) => dropBdcNavigationItem(event, bdcId, index, state),
    onDragOverBdcTrash: (event) => dragOverBdcTrash(event, state),
    onDropBdcTrash: (event) => dropBdcOnTrash(event, state),
    onDragOverBdcCatalog: (event) => dragOverBdcCatalog(event, state),
    onDropBdcCatalog: (event) => dropBdcOnCatalog(event, state),
    onDragOverSeparator: (event, targetId, index) => dragOverBdcSeparator(event, targetId, index, state),
    onDragLeaveDropTarget: (event) => dragLeaveBdcSeparator(event, state),
    onDropBdc: (event, index) => dropBdc(event, index, state),
  })
}

/** Renders one labeled author command for the page's add-content menu. */
function renderCreateButton(
  id: string,
  label: string,
  visibleLabel: string,
  icon: Parameters<typeof renderLucideIcon>[0],
  disabled: boolean,
  run: () => void,
): RemixNode {
  return <button
    id={id}
    className="elce-add-content-action"
    type="button"
    aria-label={label}
    title={label}
    disabled={disabled}
    mix={on<HTMLButtonElement, 'click'>('click', run)}
  >
    {renderLucideIcon(icon, `${id}-icon`)}
    <span
      id={`${id}-label`}
      className="elce-add-content-action__label"
    >
      {visibleLabel}
    </span>
  </button>
}

/** Renders the containing chapter and selected page titles with inline editing. */
function renderPageChapterTitle(chapter: LearningChapterUnit, actions: LearningEditorFacade, textFieldFeature: ResourceTextFieldFeature): RemixNode {
  return <h2
    id="elce-work-area-chapter-title"
    className="elce-work-area-chapter-title"
    role="heading"
    aria-level={2}
  >
    {renderChapterTypeMark(chapter)}
    {textFieldFeature.render({
      id: `elce-chapter-title-${chapter.id}`,
      className: 'elce-inline-title-input',
      ariaLabel: CHAPTER_TYPE_CONFIG[chapter.type].titleLabel,
      placeholder: CHAPTER_TYPE_CONFIG[chapter.type].editTitleLabel,
      value: chapter.name,
      required: true,
      onChange: (name) => actions.renameChapter(chapter.id, name),
    })}
  </h2>
}

/** Renders a chapter type icon and any configured visible label. */
function renderChapterTypeMark(chapter: LearningChapterUnit): RemixNode {
  const presentation = CHAPTER_TYPE_CONFIG[chapter.type]
  const icon = chapterTypeIcons[presentation.icon]
  return <span
    id={`elce-chapter-type-mark-${chapter.id}`}
    className="elce-chapter-type-mark"
  >
    {renderLucideIcon(icon, `elce-chapter-type-icon-${chapter.id}`)}
    {presentation.label === null ? null : <span
      id={`elce-chapter-type-label-${chapter.id}`}
    >
      {presentation.label}
    </span>}
  </span>
}

/** Returns the type icon and visible name used by one page BDC navigation point. */
function bdcNavigationPresentation(bdc: LearningBdc): Readonly<{
  icon: Parameters<typeof renderLucideIcon>[0]
  label: string
}> {
  switch (bdc.type) {
    case BDC_TYPE.SECTION:
      return { icon: FileText, label: 'Texte' }
    case BDC_TYPE.QUESTION:
      return { icon: ListChecks, label: 'Quiz' }
    case BDC_TYPE.EVALUATION_RESULT:
      return { icon: BadgeCheck, label: 'Résultat' }
    case BDC_TYPE.CAROUSEL:
      return { icon: Images, label: 'Carousel' }
    case BDC_TYPE.AVATAR:
      return { icon: UserRound, label: 'Avatar' }
    case BDC_TYPE.CARD:
      return { icon: RectangleHorizontal, label: 'Carte' }
    case BDC_TYPE.STATISTICAL_GRAPH:
      return { icon: Activity, label: 'Graphe' }
    case BDC_TYPE.SUMMARY:
      return { icon: List, label: 'Sommaire' }
    default:
      return { icon: FileText, label: 'Bloc' }
  }
}

/** Renders one BDC with its native Remix editor and established action facade. */
function renderBdcEditor(
  bdc: LearningBdc,
  page: LearningPage,
  view: LearningPageEditorViewModel,
  actions: LearningEditorFacade,
  state: PageEditorRenderState,
  textFieldFeature: LearningTextFieldFeature,
): RemixNode {
  const linkablePages = view.scenarioPages
  const listBdcs = [...view.bdcById.values()].filter((candidate) => candidate.type === BDC_TYPE.LIST)
  const listBdcContents = Object.fromEntries([...view.bdcById.values()].flatMap((candidate) =>
    candidate.type === BDC_TYPE.LIST && candidate.list != null && candidate.parentBdcId === bdc.id
      ? [[candidate.id, candidate.list] as const]
      : []))
  switch (bdc.type) {
    case BDC_TYPE.AVATAR:
      return bdc.avatar == null ? null : <RemixAvatarEditor
        bdcId={bdc.id} content={bdc.avatar}
        audioSource={bdc.avatar.take === null ? undefined : view.mediaSources[bdc.avatar.take.audioMediaId]}
        onInsert={(audio, timeline) => actions.importAvatarTake(bdc.id, audio, timeline)}
        onUpdate={(content) => actions.updateAvatar(bdc.id, content)}
        onOpenAppearanceTarget={state.onOpenAppearanceTarget}
      />
    case BDC_TYPE.SECTION:
      return renderRemixSectionEditor(bdc, page, state.sectionData.data, actions, {
        session: state.sectionSession,
        selectedAnchorBdcId: state.editingAnchorBdcId,
        onEditAnchorBdc: state.setEditingAnchorBdc,
        onCloseAnchorBdc: () => state.setEditingAnchorBdc(null),
        onOpenAppearanceTarget: state.onOpenAppearanceTarget,
        textFeature: createLearningSectionTextFeature(view.documentUnit.profile.properties, linkablePages, {
          createDefaultList: () => actions.createDefaultList(),
          listEditorActions: actions.createListEditorActions(),
          onInsertListBdc: (listBdcId, content, markup, list) => actions.insertListBdc(bdc.id, listBdcId, content, list, markup),
          onUpdateListBdc: (listBdcId, list) => actions.updateListBdc(listBdcId, list),
        }),
        textFieldFeature,
        textFieldAttributes: LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES,
        presetBuilder: state.presetBuilder,
        appearanceForBdc: (anchorBdcId) => {
          const target = { kind: 'bdc', bdcId: anchorBdcId } as const
          return {
            className: appearanceClassNameForTarget(state.current.view.appearanceDocument, target, (targetBdc) =>
              targetBdc.type === BDC_TYPE.EVALUATION_RESULT ? 'card-text-short' : undefined),
            styleSheet: createAppearanceTargetStyleSheet(state.current.view.appearanceDocument, target),
          }
        },
        handle: state.handle,
        current: state.sectionData,
      })
    case BDC_TYPE.QUESTION: {
      if (bdc.question === null) return null
      const mediaId = bdc.question.mediaId
      const media = mediaId === null
        ? null
        : view.mediaMetadataById.get(mediaId) ?? null
      return renderQuestionEditor({
        bdcId: bdc.id,
        question: bdc.question,
        media,
        mediaType: media === null ? null : mediaTypeFromMimeType(media.mimeType),
        mediaSource: mediaId === null ? null : view.mediaSources[mediaId] ?? null,
        actions: actions.createQuestionEditorActions(bdc.id),
        canDelete: false,
        textFieldAttributes: LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES,
        textFieldFeature,
        onCatalogReference: (reference) => actions.attachQuestionMediaReference(bdc.id, reference),
        onOpenAppearanceTarget: state.onOpenAppearanceTarget,
      })
    }
    case BDC_TYPE.EVALUATION_RESULT: {
      if (bdc.evaluationResult === null || bdc.evaluationResult === undefined) return null
      const successCard = view.bdcById.get(bdc.evaluationResult.success.cardBdcId)
      const failureCard = view.bdcById.get(bdc.evaluationResult.failure.cardBdcId)
      if (successCard === undefined || failureCard === undefined) return null
      const cardEditorActions = actions.createCardEditorActions()
      return renderRemixEvaluationResultEditor(
        bdc.id,
        bdc.evaluationResult,
        { success: successCard, failure: failureCard },
        (evaluationResult) => actions.updateEvaluationResult(bdc.id, evaluationResult),
        (cardBdcId, field, value) => cardEditorActions.setCardText(cardBdcId, field, value),
        state.onOpenAppearanceTarget,
        textFieldFeature,
        view.documentUnit.summary.showAtRoot,
        actions.createEvaluationResultEditorActions(),
      )
    }
    case BDC_TYPE.SUMMARY:
      return renderSummaryBdcEditor({
        bdcId: bdc.id,
        displayMode: view.documentUnit.summary.displayMode,
        onDisplayModeChange: (displayMode) => actions.updateSummarySettings({
          ...view.documentUnit.summary,
          displayMode,
        }),
      })
    case BDC_TYPE.CAROUSEL: {
      if (bdc.carousel === null || bdc.carousel === undefined) return null
      const views = bdc.carousel.cards.flatMap((entry) => {
        const child = view.bdcById.get(entry.bdcId)
        return child === undefined ? [] : [child]
      })
      return <RemixCarouselEditor
        bdcId={bdc.id}
        content={bdc.carousel}
        avatar={view.selectedPageBdcs.find((candidate) => candidate.type === BDC_TYPE.AVATAR)}
        onAssociateWord={(cardBdcId, avatarBdcId, wordIndex, startAtMs) => actions.associateCarouselWord(bdc.id, cardBdcId, avatarBdcId, wordIndex, startAtMs)}
        onReturnBdcToCatalog={(childBdcId) => state.actions.returnBdcToCatalog(childBdcId)}
        bdcs={views}
        selectedCardBdcId={view.selectedCarouselCardBdcId}
        mediaById={view.mediaById}
        textFieldAttributes={LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES}
        textFieldFeature={textFieldFeature}
        listBdcs={listBdcs}
        onOpenAppearanceTarget={state.onOpenAppearanceTarget}
        createStatisticalGraphActions={(childBdcId, graph) => actions.createStatisticalGraphEditorActions(childBdcId, graph)}
        actions={actions.createCarouselEditorActions(
          bdc.id,
          bdc.carousel,
          views,
          view.documentUnit.revelationDefaults,
        )}
      />
    }
    case BDC_TYPE.CARD:
      return renderRemixCardEditor(
        bdc,
        view.mediaById,
        actions.createCardEditorActions(),
        undefined,
        state.onOpenAppearanceTarget,
        LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES,
        textFieldFeature,
        listBdcContents,
      )
    case BDC_TYPE.STATISTICAL_GRAPH:
      if (bdc.statisticalGraph == null) return null
      return renderRemixStatisticalGraphEditor(
        bdc,
        actions.createStatisticalGraphEditorActions(bdc.id, bdc.statisticalGraph),
        undefined,
        undefined,
        renderAppearanceTrigger({
          id: `elce-statistical-graph-style-${bdc.id}`,
          target: { kind: 'bdc', bdcId: bdc.id },
          label: 'Ouvrir le style du graphe',
          onOpen: state.onOpenAppearanceTarget,
        }),
        LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES,
        textFieldFeature,
      )
    default:
      return null
  }
}

/** Starts a native drag for one direct page BDC. */
function beginBdcDrag(event: DragEvent, bdcId: string, state: PageEditorRenderState): void {
  const transfer = event.dataTransfer
  if (transfer === null) return
  state.setDraggedBdcId(bdcId)
  transfer.effectAllowed = 'move'
  transfer.setData(BDC_ORDER.MIME_TYPE, bdcId)
}

/** Resolves a before/after insertion index from the half of a rail icon under the pointer. */
function bdcNavigationDropPosition(
  event: DragEvent,
  bdcId: string,
  targetIndex: number,
  state: PageEditorRenderState,
): Readonly<{ index: number; targetId: string }> | null {
  const page = state.current.view.selectedPage
  const localDraggedBdcId = state.draggedBdcId()
  const transfer = event.dataTransfer
  const isCatalogBdcDrag = transfer !== null
    && transfer.effectAllowed === 'move'
    && Array.from(transfer.types).includes(CATALOG_REFERENCE.MIME_TYPE)
  const catalogDraggedBdcId = isCatalogBdcDrag && transfer !== null ? catalogBdcIdFromTransfer(transfer) : null
  const draggedBdcId = localDraggedBdcId ?? catalogDraggedBdcId
  const target = event.currentTarget
  if (page === undefined || (draggedBdcId === null && !isCatalogBdcDrag) || draggedBdcId === bdcId) return null
  if (page.bdcIds[targetIndex] !== bdcId) return null
  if (!(target instanceof HTMLElement)) return null

  const sourceIndex = draggedBdcId === null ? -1 : page.bdcIds.indexOf(draggedBdcId)
  if (localDraggedBdcId !== null && sourceIndex < 0) return null
  const bounds = target.getBoundingClientRect()
  const position = event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
  const targetInsertionIndex = targetIndex + (position === 'after' ? 1 : 0)
  const index = sourceIndex >= 0 && sourceIndex < targetInsertionIndex
    ? targetInsertionIndex - 1
    : targetInsertionIndex
  if (sourceIndex === index) return null
  if (draggedBdcId !== null
    && !state.canMoveBdcToPage(draggedBdcId, page.id, index)) return null
  return { index, targetId: `elce-page-bdc-navigation-drop-${bdcId}-${position}` }
}

/** Highlights an icon's insertion edge for a catalog drop or page BDC move. */
function dragOverBdcNavigationItem(
  event: DragEvent,
  bdcId: string,
  targetIndex: number,
  state: PageEditorRenderState,
): void {
  if (event.dataTransfer === null) return
  const target = bdcNavigationDropPosition(event, bdcId, targetIndex, state)
  if (target === null) return
  event.preventDefault()
  event.stopPropagation()
  event.dataTransfer.dropEffect = 'move'
  state.updateDropTarget(target.targetId)
}

/** Moves a dragged page BDC before or after the activated rail icon. */
function dropBdcNavigationItem(
  event: DragEvent,
  bdcId: string,
  targetIndex: number,
  state: PageEditorRenderState,
): void {
  const target = bdcNavigationDropPosition(event, bdcId, targetIndex, state)
  if (target !== null) dropBdc(event, target.index, state)
}

/** Accepts only a direct BDC from the selected page as a trash drop target. */
function dragOverBdcTrash(event: DragEvent, state: PageEditorRenderState): void {
  const page = state.current.view.selectedPage
  const bdcId = state.draggedBdcId()
  if (event.dataTransfer === null || page === undefined || bdcId === null || !page.bdcIds.includes(bdcId)) return
  event.preventDefault()
  event.stopPropagation()
  event.dataTransfer.dropEffect = 'move'
  state.updateDropTarget(`elce-page-bdc-trash-${page.id}-drop`)
}

/** Deletes the dragged direct page BDC through its existing typed editor action. */
function dropBdcOnTrash(event: DragEvent, state: PageEditorRenderState): void {
  const page = state.current.view.selectedPage
  const bdcId = state.draggedBdcId()
  const bdc = state.current.view.selectedPageBdcs.find((candidate) => candidate.id === bdcId)
  if (event.dataTransfer === null || page === undefined || bdcId === null || bdc === undefined
    || !page.bdcIds.includes(bdcId)) {
    state.updateDropTarget(null)
    return
  }
  event.preventDefault()
  event.stopPropagation()
  if (deletePageBdc(bdc, state) && !state.hasBdc(bdcId)) state.animateTrashDropSuccess()
  endBdcDrag(state)
}

/** Accepts only a direct BDC from the selected page as a catalog drop target. */
function dragOverBdcCatalog(event: DragEvent, state: PageEditorRenderState): void {
  const page = state.current.view.selectedPage
  const bdcId = state.draggedBdcId()
  if (event.dataTransfer === null || page === undefined || bdcId === null || !page.bdcIds.includes(bdcId)) return
  event.preventDefault()
  event.stopPropagation()
  event.dataTransfer.dropEffect = 'move'
  state.updateDropTarget(`elce-page-bdc-catalog-${page.id}-drop`)
}

/** Returns the dragged direct page BDC to its catalog by its existing command. */
function dropBdcOnCatalog(event: DragEvent, state: PageEditorRenderState): void {
  const page = state.current.view.selectedPage
  const bdcId = state.draggedBdcId()
  if (event.dataTransfer === null || page === undefined || bdcId === null || !page.bdcIds.includes(bdcId)) {
    state.updateDropTarget(null)
    return
  }
  event.preventDefault()
  event.stopPropagation()
  state.actions.returnBdcToCatalog(bdcId)
  endBdcDrag(state)
}

/** Routes deletion through the same resource command used by each BDC editor. */
function deletePageBdc(bdc: LearningBdc, state: PageEditorRenderState): boolean {
  switch (bdc.type) {
    case BDC_TYPE.AVATAR:
      state.actions.deleteAvatar(bdc.id)
      return true
    case BDC_TYPE.SECTION:
      state.actions.deleteSection(bdc.id)
      return true
    case BDC_TYPE.QUESTION:
      if (bdc.question == null) return false
      state.actions.createQuestionEditorActions(bdc.id).deleteQuestion()
      return true
    case BDC_TYPE.EVALUATION_RESULT:
      if (bdc.evaluationResult == null) return false
      state.actions.deleteEvaluationResult(bdc.id)
      return true
    case BDC_TYPE.CAROUSEL:
      if (bdc.carousel == null) return false
      state.actions.createCarouselEditorActions(
        bdc.id,
        bdc.carousel,
        bdc.carousel.cards.flatMap((entry) => {
          const child = state.current.view.bdcById.get(entry.bdcId)
          return child === undefined ? [] : [child]
        }),
        state.current.view.documentUnit.revelationDefaults,
      ).deleteCarousel()
      return true
    case BDC_TYPE.CARD:
      state.actions.deleteCard(bdc.id)
      return true
    case BDC_TYPE.STATISTICAL_GRAPH:
      state.actions.deleteStatisticalGraph(bdc.id)
      return true
    case BDC_TYPE.SUMMARY:
      state.actions.deleteSummaryBdc(bdc.id)
      return true
    default:
      return false
  }
}

/** Highlights a page separator only while a BDC is being dragged. */
function dragOverBdcSeparator(event: DragEvent, targetId: string, index: number, state: PageEditorRenderState): void {
  const transfer = event.dataTransfer
  if (transfer === null) return
  const localBdcId = state.draggedBdcId()
  const isCatalogBdc = transfer.effectAllowed === 'move'
    && Array.from(transfer.types).includes(CATALOG_REFERENCE.MIME_TYPE)
  if (localBdcId === null && !isCatalogBdc) return
  const page = state.current.view.selectedPage
  if (page === undefined) return
  if (localBdcId !== null && !state.canMoveBdcToPage(localBdcId, page.id, index)) return
  event.preventDefault()
  event.stopPropagation()
  transfer.dropEffect = 'move'
  state.updateDropTarget(targetId)
}

/** Clears an insertion highlight when the pointer leaves its separator. */
function dragLeaveBdcSeparator(event: DragEvent, state: PageEditorRenderState): void {
  const currentTarget = event.currentTarget
  if (currentTarget instanceof Node && event.relatedTarget instanceof Node && currentTarget.contains(event.relatedTarget)) return
  state.updateDropTarget(null)
}

/** Moves the dragged BDC through the existing facade at the selected index. */
function dropBdc(event: DragEvent, index: number, state: PageEditorRenderState): void {
  const bdcId = state.draggedBdcId() ?? catalogBdcIdFromTransfer(event.dataTransfer)
  const page = state.current.view.selectedPage
  if (bdcId === null || page === undefined) {
    state.updateDropTarget(null)
    return
  }
  if (!state.canMoveBdcToPage(bdcId, page.id, index)) {
    event.preventDefault()
    event.stopPropagation()
    state.updateDropTarget(null)
    return
  }
  event.preventDefault()
  event.stopPropagation()
  state.actions.moveBdc(bdcId, page.id, index)
  endBdcDrag(state)
}

/** Reads one unique BDC reference from a catalogue drag payload. */
function catalogBdcIdFromTransfer(transfer: DataTransfer | null): string | null {
  if (transfer === null || !Array.from(transfer.types).includes(CATALOG_REFERENCE.MIME_TYPE)) return null
  try {
    const reference: unknown = JSON.parse(transfer.getData(CATALOG_REFERENCE.MIME_TYPE))
    if (typeof reference !== 'object' || reference === null) return null
    const value = reference as { kind?: unknown; bdcId?: unknown }
    return value.kind === CATALOG_REFERENCE.BDC && typeof value.bdcId === 'string' ? value.bdcId : null
  } catch {
    return null
  }
}

/** Clears the transient BDC drag source and its highlighted separator. */
function endBdcDrag(state: PageEditorRenderState): void {
  state.setDraggedBdcId(null)
  state.updateDropTarget(null)
}

/** Compares a selected-page projection without comparing or assembling the document. */
function pageEditorViewModelEqual(left: LearningPageEditorViewModel, right: LearningPageEditorViewModel): boolean {
  return left.documentUnit === right.documentUnit
    && left.selectedPageId === right.selectedPageId
    && left.selectedCarouselCardBdcId === right.selectedCarouselCardBdcId
    && left.historyRestore?.selection === right.historyRestore?.selection
    && left.selectedPage === right.selectedPage
    && left.pageChapter === right.pageChapter
    && sameReferences(left.selectedPageBdcs, right.selectedPageBdcs)
    && sameReferences(left.scenarioPages, right.scenarioPages)
    && sameBdcMap(left.bdcById, right.bdcById)
    && sameMediaMap(left.mediaMetadataById, right.mediaMetadataById)
    && samePageEditorMediaSources(left.mediaSources, right.mediaSources)
    && sameReferences(left.unitKeys, right.unitKeys)
}

/** Compares each member of two short, stable-reference arrays. */
function sameReferences<Value>(left: readonly Value[], right: readonly Value[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

/** Compares BDC values by their stable IDs and unit-owned references. */
function sameBdcMap(left: ReadonlyMap<string, LearningBdc>, right: ReadonlyMap<string, LearningBdc>): boolean {
  return left.size === right.size && [...left].every(([id, bdc]) => right.get(id) === bdc)
}

/** Compares media metadata by its unit-owned references. */
function sameMediaMap(left: LearningPageEditorViewModel['mediaMetadataById'], right: LearningPageEditorViewModel['mediaMetadataById']): boolean {
  return left.size === right.size && [...left].every(([id, media]) => right.get(id) === media)
}

/** Compares registered media URLs by value. */
function samePageEditorMediaSources(
  left: LearningPageEditorViewModel['mediaSources'],
  right: LearningPageEditorViewModel['mediaSources'],
): boolean {
  const leftIds = Object.keys(left)
  const rightIds = Object.keys(right)
  return leftIds.length === rightIds.length && leftIds.every((id) => left[id] === right[id])
}

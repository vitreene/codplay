import { on, type Handle, type RemixNode } from 'remix/component'
import { UserRound, Activity, BadgeCheck, ClipboardCheck, FileText, Folder, Images, List, ListChecks, RectangleHorizontal } from 'lucide-static'
import { BDC_TYPE } from './learning-authoring-config'
import { CHAPTER_TYPE_CONFIG } from '../organization/learning-organization-config'
import type { LearningBdc } from '../document/learning-document-types'
import type { LearningEditorFacade } from './learning-editor-facade'
import type { AppearanceTarget } from '../../../domain/appearance/appearance-target-types'
import type { LearningPageEditorViewModel } from './learning-authoring-service'
import { LearningEditorContextProvider } from '../composition/learning-editor-context'
import { renderLucideIcon } from '../../../core/authoring/lucide-static-icon'
import type { ResourceTextFieldFeature } from '../../../core/authoring/resource-text-field-feature'
import { renderPageEditorView } from '../../../core/authoring/page/page-editor-view'
import { createLearningTextFieldFeature } from '../inline-text/learning-inline-text-field'
import type { LearningChapterUnit } from '../units/learning-unit-types'
import { createPageEditorInteraction } from '../../../core/authoring/page/page-editor-interaction-facade'
import { createLearningPageEditorFacade } from './learning-page-editor-facade'
import { renderLearningBdcEditor } from './learning-bdc-editor'
import type { PageEditorRenderState } from './learning-page-editor-types'
import {
  beginBdcDrag,
  dragOverBdcNavigationItem,
  dropBdcNavigationItem,
  dragOverBdcTrash,
  dropBdcOnTrash,
  dragOverBdcCatalog,
  dropBdcOnCatalog,
  dragOverBdcSeparator,
  dragLeaveBdcSeparator,
  dropBdc,
  endBdcDrag,
} from './learning-page-drag-facade'

interface LearningPageEditorProps {
  readonly onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void
}

const chapterTypeIcons = { folder: Folder, 'clipboard-check': ClipboardCheck } as const

/** Renders the selected page and subscribes the view to the page editor facade. */
export function LearningPageEditor(handle: Handle<LearningPageEditorProps>) {
  const { controller, actions } = handle.context.get(LearningEditorContextProvider)
  if (controller === null || actions === null) return () => null
  const editor = createLearningPageEditorFacade(controller, actions, () => handle.update(), handle.signal)
  const interaction = createPageEditorInteraction(() => {
    if (!handle.signal.aborted) void handle.update()
  })
  /** Expands an anchor editor and scrolls it into view after the render. */
  const setEditingAnchorBdc = (bdcId: string | null): void => {
    editor.editingAnchorBdcId = bdcId
    if (handle.signal.aborted) return
    void handle.update().then(() => {
      if (bdcId === null || handle.signal.aborted) return
      document.getElementById(`elce-anchor-card-editor-${bdcId}`)?.scrollIntoView({ block: 'nearest' })
    })
  }
  handle.queueTask(() => {
    editor.start(() => interaction.view.addMenuOpen, () => interaction.setAddMenuOpen(false))
    handle.signal.addEventListener('abort', () => interaction.destroy(), { once: true })
  })
  return () => renderPageEditor(editor.view, actions, {
    actions,
    handle,
    editor,
    draggedBdcId: () => interaction.view.draggedBdcId,
    setDraggedBdcId: interaction.setDraggedBdcId,
    dropTargetId: () => interaction.view.dropTargetId,
    updateDropTarget: interaction.setDropTarget,
    trashAnimationToken: () => interaction.view.trashAnimationToken,
    animateTrashDropSuccess: interaction.animateTrashDrop,
    hasBdc: editor.hasBdc,
    editingAnchorBdcId: editor.editingAnchorBdcId,
    setEditingAnchorBdc,
    isAddContentMenuOpen: () => interaction.view.addMenuOpen,
    updateAddContentMenuOpen: interaction.setAddMenuOpen,
    onOpenAppearanceTarget: handle.props.onOpenAppearanceTarget,
    canMoveBdcToPage: editor.canMoveBdc,
  })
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
      state.editor.pageTypeIcon(currentPage.type),
      `elce-page-type-icon-${currentPage.id}`,
    ),
    onRenamePage: (pageId, name) => actions.renamePage(pageId, name),
    onOpenAppearanceTarget: state.onOpenAppearanceTarget,
    renderBdcEditor: (bdcId) => {
      if (page === undefined) return null
      const bdc = view.selectedPageBdcs.find((candidate) => candidate.id === bdcId)
      return bdc === undefined ? null : renderLearningBdcEditor(bdc, page, view, actions, state, textFieldFeature)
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

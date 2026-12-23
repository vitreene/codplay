import type { Actor } from 'xstate'
import { BDC_TYPE } from '../learning-definition'
import type { LearningBdc } from '../document/learning-document-types'
import type { LearningEditorFacade } from './learning-editor-facade'
import type { LearningPageEditorViewModel } from './learning-authoring-service'
import type { learningControllerMachine } from './learning-controller-machine'
import { SectionEditorSession } from '../../../resources/bdcs/section/authoring/section-editor-session'
import type { SectionEditorData } from '../../../resources/bdcs/section/authoring/section-editor-remix-view'
import { createLearningSectionTextFeature } from '../profile/authoring/learning-section-text-feature'
import { createLearningPresetBuilder } from '../learning-presets'
import { appearanceClassNameForTarget } from '../../../builders/scene-style/appearance-class-names'
import { createAppearanceTargetStyleSheet } from '../../../player/appearance-scene-style-sheet'
import { RelevantUnitChanges } from '../../../core/units/relevant-unit-changes'
import { installOutsideMenuDismissal } from '../../../core/authoring/menus/outside-menu-dismissal'
import { bdcUnitKey } from '../units/learning-unit-types'
import { getLearningPageTypeIcon } from './learning-page-type-icon'

/** Keeps the page projection, relevant unit subscriptions, and Section editing session together. */
class LearningPageEditorFacade {
  /** Projection from the actor units the selected page uses. */
  private currentView: LearningPageEditorViewModel
  /** Stable adapter read by the mounted Section editor during an update. */
  public readonly sectionData: { data: SectionEditorData }
  /** Tracks Section editors and selections across targeted unit updates. */
  public readonly sectionSession = new SectionEditorSession()
  /** Builds anchored Card previews from the Learning presets. */
  public readonly presetBuilder = createLearningPresetBuilder()
  /** Subscription scoped to the units in the current page projection. */
  private relevantChanges: RelevantUnitChanges | null = null
  /** Anchor editor currently expanded on the page. */
  public editingAnchorBdcId: string | null = null

  /** Actor that owns the current Learning document and selection. */
  private readonly controller: Actor<typeof learningControllerMachine>
  /** Supplies the existing document intents and page projections. */
  private readonly actions: LearningEditorFacade
  /** Renders after applying a selected-page update. */
  private readonly update: () => Promise<unknown>
  /** Ends subscriptions when the page editor unmounts. */
  private readonly signal: AbortSignal

  /** Receives the existing actor and facade for this page view. */
  public constructor(
    controller: Actor<typeof learningControllerMachine>,
    actions: LearningEditorFacade,
    update: () => Promise<unknown>,
    signal: AbortSignal,
  ) {
    this.controller = controller
    this.actions = actions
    this.update = update
    this.signal = signal
    this.currentView = actions.authoring.selectPageEditorViewModel(controller.getSnapshot())
    this.sectionData = { data: createSectionEditorData(this.currentView) }
  }

  /** Reads the current page data without assembling the document. */
  public get view(): LearningPageEditorViewModel { return this.currentView }

  /** Returns the icon for the given Learning page format. */
  public readonly pageTypeIcon = getLearningPageTypeIcon

  /** Checks whether a BDC is still present in the actor after a delete command. */
  public readonly hasBdc = (id: string): boolean => this.controller.getSnapshot().context.units.units.has(bdcUnitKey(id))

  /** Checks whether the requested BDC placement is accepted by Learning. */
  public readonly canMoveBdc = (id: string, pageId: string, index: number): boolean =>
    this.actions.authoring.canMoveBdcToPage(this.controller.getSnapshot(), id, pageId, index)

  /** Composes Learning's Section text and embedded List editing ports. */
  public sectionTextFeature(bdcId: string) {
    return createLearningSectionTextFeature(this.view.documentUnit.profile.properties, this.view.scenarioPages, {
      createDefaultList: () => this.actions.createDefaultList(),
      listEditorActions: this.actions.createListEditorActions(),
      onInsertListBdc: (listBdcId, content, markup, list) => this.actions.insertListBdc(bdcId, listBdcId, content, list, markup),
      onUpdateListBdc: (listBdcId, list) => this.actions.updateListBdc(listBdcId, list),
    })
  }

  /** Projects the appearance of an anchored BDC from the latest page units. */
  public readonly appearanceForBdc = (bdcId: string) => {
    const target = { kind: 'bdc', bdcId } as const
    const document = this.view.appearanceDocument
    return {
      className: appearanceClassNameForTarget(document, target, (bdc) =>
        bdc.type === BDC_TYPE.EVALUATION_RESULT ? 'card-text-short' : undefined),
      styleSheet: createAppearanceTargetStyleSheet(document, target),
    }
  }

  /** Follows selection and page units until the Remix handle aborts. */
  public start(isMenuOpen: () => boolean, dismissMenu: () => void): void {
    const dismissOutside = installOutsideMenuDismissal({
      getRoot: () => {
        const pageId = this.view.selectedPage?.id
        return pageId === undefined ? null : document.getElementById(`elce-page-bdc-add-${pageId}`)
      },
      isOpen: isMenuOpen,
      onDismiss: dismissMenu,
    })
    this.followUnits()
    const subscription = this.controller.subscribe((snapshot) => {
      const selection = snapshot.context.selection
      const historySelection = snapshot.context.historyRestore?.selection.sectionSelection ?? null
      const view = this.view
      if (selection.selectedPageId === view.selectedPageId
        && selection.selectedCarouselCardBdcId === view.selectedCarouselCardBdcId
        && historySelection === (view.historyRestore?.selection ?? null)
        && samePageEditorMediaSources(view.mediaSources, snapshot.context.mediaSources)) return
      this.refresh(snapshot)
    })
    this.signal.addEventListener('abort', () => {
      subscription.unsubscribe()
      this.relevantChanges?.stop()
      dismissOutside()
      this.sectionSession.destroy()
    }, { once: true })
  }

  /** Updates projection and editor sessions before notifying the view. */
  private refresh(snapshot: Parameters<LearningEditorFacade['authoring']['selectPageEditorViewModel']>[0]): void {
    const next = this.actions.authoring.selectPageEditorViewModel(snapshot)
    if (pageEditorViewModelEqual(this.view, next)) return
    const previousRestore = this.view.historyRestore
    this.currentView = next
    this.sectionData.data = createSectionEditorData(next)
    for (const bdc of next.selectedPageBdcs) {
      if (bdc.type === BDC_TYPE.SECTION && bdc.section !== null) {
        this.sectionSession.updateSection(bdc.id, bdc.section, new Map([...next.bdcById.values()].flatMap((candidate) =>
          candidate.type === BDC_TYPE.LIST && candidate.list != null && candidate.parentBdcId === bdc.id
            ? [[candidate.id, candidate.list] as const]
            : [])))
      }
    }
    this.followUnits()
    if (!this.signal.aborted) void this.update().then(() => {
      const restore = this.view.historyRestore
      if (restore === null || restore === previousRestore || restore.selection === null) return
      this.sectionSession.restoreSelection(restore.selection)
    })
  }

  /** Subscribes only to the exact keys consumed by the installed page projection. */
  private followUnits(): void {
    this.relevantChanges?.stop()
    this.relevantChanges = new RelevantUnitChanges(this.controller, [], () => this.refresh(this.controller.getSnapshot()), this.view.unitKeys)
  }
}

/** Creates the authoring owner scoped to one mounted Learning page editor. */
export function createLearningPageEditorFacade(
  controller: Actor<typeof learningControllerMachine>,
  actions: LearningEditorFacade,
  update: () => Promise<unknown>,
  signal: AbortSignal,
) {
  return new LearningPageEditorFacade(controller, actions, update, signal)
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

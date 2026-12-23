import type { ChapterId, PageId } from '../../../core/document/content-document-types'
import type { UnitReader } from '../../../core/units/unit-types'
import { unitIdOf } from '../../../core/units/unit-key'
import { BDC_TYPE } from '../learning-definition'
import type { LearningBdc } from '../document/learning-document-types'
import type { LearningDocumentCommand } from '../commands/learning-document-command-types'
import type { SectionSelection } from '../../../resources/bdcs/section/authoring/section-selection-types'
import {
  bdcUnitKey,
  chapterUnitKey,
  LEARNING_UNIT_KIND,
  pageUnitKey,
} from '../units/learning-unit-types'

export type { SectionSelection } from '../../../resources/bdcs/section/authoring/section-selection-types'

export interface LearningSelection {
  readonly selectedPageId: PageId | null
  readonly selectedChapterId: ChapterId | null
  readonly selectedCarouselCardBdcId: string | null
  readonly sectionSelection: SectionSelection | null
}

/** Owns editor selection rules by reading only the units relevant to the selection. */
export class LearningSelectionService {
  /** Creates the initial page selection from the first page unit. */
  public initial(units: UnitReader): LearningSelection {
    return {
      selectedPageId: this.firstPageId(units),
      selectedChapterId: null,
      selectedCarouselCardBdcId: null,
      sectionSelection: null,
    }
  }

  /** Keeps only selections that still refer to content in a replaced unit store. */
  public afterReplace(units: UnitReader, current: LearningSelection): LearningSelection {
    return {
      selectedPageId: this.keepSelectedPage(units, current.selectedPageId),
      selectedChapterId: this.keepSelectedChapter(units, current.selectedChapterId),
      selectedCarouselCardBdcId: this.keepSelectedCarouselCard(units, current.selectedCarouselCardBdcId),
      sectionSelection: null,
    }
  }

  /** Selects a created page and preserves other valid selections by their unit keys. */
  public afterCommand(
    units: UnitReader,
    command: LearningDocumentCommand,
    current: LearningSelection,
    selectCreatedPage: boolean,
    selectionAfter?: SectionSelection | null,
  ): LearningSelection {
    const createdPageId = selectCreatedPage && command.type === 'page.create' ? command.pageId : null
    return {
      selectedPageId: createdPageId ?? this.keepSelectedPage(units, current.selectedPageId),
      selectedChapterId: createdPageId === null ? this.keepSelectedChapter(units, current.selectedChapterId) : null,
      selectedCarouselCardBdcId: createdPageId === null
        ? this.selectedCarouselCardAfterCommand(units, command, current.selectedCarouselCardBdcId)
        : null,
      sectionSelection: createdPageId !== null
        ? null
        : this.keepSectionSelection(units, selectionAfter ?? current.sectionSelection),
    }
  }

  /** Selects a page only while its page unit exists, then clears page-specific selection. */
  public selectPage(units: UnitReader, current: LearningSelection, pageId: PageId): LearningSelection {
    return {
      ...current,
      selectedPageId: this.keepSelectedPage(units, pageId),
      selectedChapterId: null,
      selectedCarouselCardBdcId: null,
      sectionSelection: null,
    }
  }

  /** Selects a chapter only while its chapter unit exists. */
  public selectChapter(units: UnitReader, current: LearningSelection, chapterId: ChapterId): LearningSelection {
    return {
      ...current,
      selectedChapterId: this.keepSelectedChapter(units, chapterId),
      selectedCarouselCardBdcId: null,
      sectionSelection: null,
    }
  }

  /** Selects a Card only when its parent unit is an authored Carousel. */
  public selectCarouselCard(units: UnitReader, current: LearningSelection, bdcId: string | null): LearningSelection {
    return {
      ...current,
      selectedCarouselCardBdcId: bdcId !== null && this.findCarouselCard(units, bdcId) ? bdcId : null,
    }
  }

  /** Replaces the Section caret retained with a history position. */
  public withSectionSelection(current: LearningSelection, sectionSelection: SectionSelection | null): LearningSelection {
    return { ...current, sectionSelection }
  }

  /** Keeps a saved caret while its Section BDC unit remains present. */
  public keepSectionSelection(units: UnitReader, selection: SectionSelection | null): SectionSelection | null {
    return selection !== null && units.has(bdcUnitKey(selection.sectionBdcId)) ? selection : null
  }

  /** Keeps the selected page unit, falling back to the first page key after removal. */
  public keepSelectedPage(units: UnitReader, selectedPageId: PageId | null): PageId | null {
    if (selectedPageId !== null && units.has(pageUnitKey(selectedPageId))) return selectedPageId
    return this.firstPageId(units)
  }

  /** Keeps the selected chapter only while its chapter unit exists. */
  public keepSelectedChapter(units: UnitReader, selectedChapterId: ChapterId | null): ChapterId | null {
    return selectedChapterId !== null && units.has(chapterUnitKey(selectedChapterId)) ? selectedChapterId : null
  }

  /** Selects the first new Carousel card or preserves a surviving selected Card. */
  public selectedCarouselCardAfterCommand(
    units: UnitReader,
    command: LearningDocumentCommand,
    currentBdcId: string | null,
  ): string | null {
    if (command.type === 'bdc.create' && command.bdcType === BDC_TYPE.CAROUSEL) {
      const carousel = units.read(bdcUnitKey(command.bdcId)) as LearningBdc | undefined
      return carousel?.carousel?.cards[0]?.bdcId ?? null
    }
    if (command.type === 'bdc.carousel.update') {
      if (currentBdcId !== null && command.carousel.cards.some((entry) => entry.bdcId === currentBdcId)) return currentBdcId
      return command.carousel.cards[0]?.bdcId ?? null
    }
    if (currentBdcId === null || this.findCarouselCard(units, currentBdcId)) return currentBdcId
    return this.firstCarouselCard(units)
  }

  /** Keeps a selected Carousel Card, falling back to the first available Carousel card. */
  public keepSelectedCarouselCard(units: UnitReader, bdcId: string | null): string | null {
    if (bdcId !== null && this.findCarouselCard(units, bdcId)) return bdcId
    return this.firstCarouselCard(units)
  }

  /** Checks one Card's parent unit instead of scanning all document BDCs. */
  public findCarouselCard(units: UnitReader, bdcId: string): boolean {
    const bdc = units.read(bdcUnitKey(bdcId)) as LearningBdc | undefined
    if (bdc?.parentBdcId === null || bdc?.parentBdcId === undefined) return false
    const parent = units.read(bdcUnitKey(bdc.parentBdcId)) as LearningBdc | undefined
    return parent?.type === BDC_TYPE.CAROUSEL && parent.carousel?.cards.some((entry) => entry.bdcId === bdcId) === true
  }

  /** Reads the first page key in creation order. */
  private firstPageId(units: UnitReader): PageId | null {
    const firstPageKey = units.keysOfKind(LEARNING_UNIT_KIND.PAGE)[0]
    return firstPageKey === undefined ? null : unitIdOf(firstPageKey) as PageId
  }

  /** Reads Carousel units in creation order only when the current selected Card was removed. */
  private firstCarouselCard(units: UnitReader): string | null {
    for (const key of units.keysOfKind(LEARNING_UNIT_KIND.BDC)) {
      const bdc = units.read(key) as LearningBdc | undefined
      if (bdc?.type === BDC_TYPE.CAROUSEL && bdc.carousel?.cards[0] !== undefined) return bdc.carousel.cards[0].bdcId
    }
    return null
  }
}

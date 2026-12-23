import { BDC_TYPE } from '../learning-definition'
import { CATALOG_REFERENCE } from '../../../core/catalog/catalog-config'
import { BDC_ORDER } from '../../../core/document/content-location'
import type { LearningBdc } from '../document/learning-document-types'
import type { PageEditorRenderState } from './learning-page-editor-types'

/** Starts a native drag for one direct page BDC. */
export function beginBdcDrag(event: DragEvent, bdcId: string, state: PageEditorRenderState): void {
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
  const page = state.editor.view.selectedPage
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
export function dragOverBdcNavigationItem(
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
export function dropBdcNavigationItem(
  event: DragEvent,
  bdcId: string,
  targetIndex: number,
  state: PageEditorRenderState,
): void {
  const target = bdcNavigationDropPosition(event, bdcId, targetIndex, state)
  if (target !== null) dropBdc(event, target.index, state)
}

/** Accepts only a direct BDC from the selected page as a trash drop target. */
export function dragOverBdcTrash(event: DragEvent, state: PageEditorRenderState): void {
  const page = state.editor.view.selectedPage
  const bdcId = state.draggedBdcId()
  if (event.dataTransfer === null || page === undefined || bdcId === null || !page.bdcIds.includes(bdcId)) return
  event.preventDefault()
  event.stopPropagation()
  event.dataTransfer.dropEffect = 'move'
  state.updateDropTarget(`elce-page-bdc-trash-${page.id}-drop`)
}

/** Deletes the dragged direct page BDC through its existing typed editor action. */
export function dropBdcOnTrash(event: DragEvent, state: PageEditorRenderState): void {
  const page = state.editor.view.selectedPage
  const bdcId = state.draggedBdcId()
  const bdc = state.editor.view.selectedPageBdcs.find((candidate) => candidate.id === bdcId)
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
export function dragOverBdcCatalog(event: DragEvent, state: PageEditorRenderState): void {
  const page = state.editor.view.selectedPage
  const bdcId = state.draggedBdcId()
  if (event.dataTransfer === null || page === undefined || bdcId === null || !page.bdcIds.includes(bdcId)) return
  event.preventDefault()
  event.stopPropagation()
  event.dataTransfer.dropEffect = 'move'
  state.updateDropTarget(`elce-page-bdc-catalog-${page.id}-drop`)
}

/** Returns the dragged direct page BDC to its catalog by its existing command. */
export function dropBdcOnCatalog(event: DragEvent, state: PageEditorRenderState): void {
  const page = state.editor.view.selectedPage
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
          const child = state.editor.view.bdcById.get(entry.bdcId)
          return child === undefined ? [] : [child]
        }),
        state.editor.view.documentUnit.revelationDefaults,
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
export function dragOverBdcSeparator(event: DragEvent, targetId: string, index: number, state: PageEditorRenderState): void {
  const transfer = event.dataTransfer
  if (transfer === null) return
  const localBdcId = state.draggedBdcId()
  const isCatalogBdc = transfer.effectAllowed === 'move'
    && Array.from(transfer.types).includes(CATALOG_REFERENCE.MIME_TYPE)
  if (localBdcId === null && !isCatalogBdc) return
  const page = state.editor.view.selectedPage
  if (page === undefined) return
  if (localBdcId !== null && !state.canMoveBdcToPage(localBdcId, page.id, index)) return
  event.preventDefault()
  event.stopPropagation()
  transfer.dropEffect = 'move'
  state.updateDropTarget(targetId)
}

/** Clears an insertion highlight when the pointer leaves its separator. */
export function dragLeaveBdcSeparator(event: DragEvent, state: PageEditorRenderState): void {
  const currentTarget = event.currentTarget
  if (currentTarget instanceof Node && event.relatedTarget instanceof Node && currentTarget.contains(event.relatedTarget)) return
  state.updateDropTarget(null)
}

/** Moves the dragged BDC through the existing facade at the selected index. */
export function dropBdc(event: DragEvent, index: number, state: PageEditorRenderState): void {
  const bdcId = state.draggedBdcId() ?? catalogBdcIdFromTransfer(event.dataTransfer)
  const page = state.editor.view.selectedPage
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
export function endBdcDrag(state: PageEditorRenderState): void {
  state.setDraggedBdcId(null)
  state.updateDropTarget(null)
}

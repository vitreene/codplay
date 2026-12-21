import type { ListContent } from '../domain/list-types'
import type { ListService } from '../domain/list-service'

/** Supplies immutable List edits to the shared editor from its owning facade. */
export interface ListEditorActions {
  readonly setPresentation: (list: ListContent, values: Partial<Pick<ListContent, 'prefix' | 'transition' | 'intervalMs' | 'start' | 'customMarker'>>) => ListContent
  readonly setRowText: (list: ListContent, rowId: string, text: string) => ListContent
  readonly setRowDelay: (list: ListContent, rowId: string, delayMs: number | null) => ListContent
  readonly addRow: (list: ListContent, rowId: string, afterRowId?: string) => ListContent
  readonly removeRow: (list: ListContent, rowId: string) => ListContent
  readonly moveRow: (list: ListContent, rowId: string, insertionSlot: number) => ListContent
  readonly replaceRowText: (list: ListContent, rowId: string, texts: readonly string[], createId: () => string) => ListContent
}

/** Adapts the domain List service to the editor's typed action surface. */
export function createListEditorActions(service: ListService): ListEditorActions {
  return {
    setPresentation: (list, values) => service.setPresentation(list, values),
    setRowText: (list, rowId, text) => service.setRowText(list, rowId, text),
    setRowDelay: (list, rowId, delayMs) => service.setRowDelay(list, rowId, delayMs),
    addRow: (list, rowId, afterRowId) => service.addRow(list, rowId, afterRowId),
    removeRow: (list, rowId) => service.removeRow(list, rowId),
    moveRow: (list, rowId, insertionSlot) => service.moveRow(list, rowId, insertionSlot),
    replaceRowText: (list, rowId, texts, createId) => service.replaceRowText(list, rowId, texts, createId),
  }
}

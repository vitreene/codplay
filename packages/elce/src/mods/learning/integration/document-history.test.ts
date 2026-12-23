import { describe, expect, it } from 'vitest'
import { learningDocumentService } from '../document/learning-document-service'
import { learningDocumentCommandService } from '../commands/learning-command-composition'
import { EMPTY_DOCUMENT_HISTORY, recordDocumentHistory, redoDocumentHistory, undoDocumentHistory } from '../../../core/history/document-history'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import type { LearningSelection } from '../authoring/learning-selection-service'

const selection: LearningSelection = {
  selectedPageId: 'page-a',
  selectedChapterId: null,
  selectedCarouselCardBdcId: null,
  sectionSelection: null,
}

/** Renames the document through the unit store and returns the batch of that gesture. */
function rename(store: ReturnType<typeof LearningUnitCodec.createStore>, name: string) {
  return learningDocumentCommandService.applyToStore(store, { type: 'document.rename', name })
}

describe('document history', () => {
  it('groups only adjacent edits of the same field within 500 ms into one batch', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    const first = store.view().data.name
    let history = recordDocumentHistory(EMPTY_DOCUMENT_HISTORY, rename(store, 'A'), selection, selection, 'title', 100)
    history = recordDocumentHistory(history, rename(store, 'AB'), selection, selection, 'title', 599)
    expect(history.past).toHaveLength(1)
    expect(history.past[0]?.batch.changes).toHaveLength(1)
    expect(history.past[0]?.batch.changes[0]?.before).toEqual(expect.objectContaining({ name: first }))
    expect(history.past[0]?.batch.changes[0]?.after).toEqual(expect.objectContaining({ name: 'AB' }))
    history = recordDocumentHistory(history, rename(store, 'ABC'), selection, selection, 'other', 600)
    history = recordDocumentHistory(history, rename(store, 'ABCD'), selection, selection, 'other', 1101)
    expect(history.past).toHaveLength(3)
  })

  it('does not record a gesture that changed no unit', () => {
    const history = recordDocumentHistory(EMPTY_DOCUMENT_HISTORY, { changes: [] }, selection, selection, null, 100)
    expect(history).toBe(EMPTY_DOCUMENT_HISTORY)
  })

  it('abandons Redo after a new author gesture, and undoes and redoes through the unit store', () => {
    const store = LearningUnitCodec.createStore(learningDocumentService.createInitialDocument())
    const initialName = store.view().data.name
    const batch = rename(store, 'Après')
    const history = recordDocumentHistory(EMPTY_DOCUMENT_HISTORY, batch, selection, selection, null, 100)
    const undone = undoDocumentHistory(history)
    store.revert(undone!.entry.batch)
    expect(store.view().data.name).toBe(initialName)
    const redone = redoDocumentHistory(undone!.history)
    store.replay(redone!.entry.batch)
    expect(store.view().data.name).toBe('Après')
    const alternative = recordDocumentHistory(undone!.history, rename(store, 'Autre'), selection, selection, null, 200)
    expect(alternative.future).toHaveLength(0)
    expect(redoDocumentHistory(alternative)).toBeNull()
  })
})

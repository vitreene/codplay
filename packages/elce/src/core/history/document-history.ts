import type { MediaId } from '../document/content-document-types'
import { composeBatches } from '../units/change-batch'
import type { ChangeBatch } from '../units/unit-types'

/** One author gesture: the units it changed, and the selection before and after it. */
export interface DocumentHistoryEntry<TSelection> {
  readonly batch: ChangeBatch
  readonly selectionBefore: TSelection
  readonly selectionAfter: TSelection
  readonly groupKey: string | null
  readonly recordedAt: number
}

/** Holds the gestures Undo can reverse and Redo can replay, as batches rather than documents. */
export interface DocumentHistory<TSelection> {
  readonly past: readonly DocumentHistoryEntry<TSelection>[]
  readonly future: readonly DocumentHistoryEntry<TSelection>[]
}

export const EMPTY_DOCUMENT_HISTORY: DocumentHistory<never> = { past: [], future: [] }

const HISTORY_LIMIT = 100
const TEXT_GROUP_DELAY_MS = 500

/** Records one successful author gesture in the actor-owned document history. */
export function recordDocumentHistory<TSelection>(
  history: DocumentHistory<TSelection>,
  batch: ChangeBatch,
  selectionBefore: TSelection,
  selectionAfter: TSelection,
  groupKey: string | null,
  recordedAt: number,
): DocumentHistory<TSelection> {
  if (batch.changes.length === 0) return history

  const last = history.past.at(-1)
  const merge = groupKey !== null
    && history.future.length === 0
    && last?.groupKey === groupKey
    && recordedAt - last.recordedAt >= 0
    && recordedAt - last.recordedAt <= TEXT_GROUP_DELAY_MS

  const entry: DocumentHistoryEntry<TSelection> = merge
    ? { ...last, batch: composeBatches(last.batch, batch), selectionAfter, recordedAt }
    : { batch, selectionBefore, selectionAfter, groupKey, recordedAt }
  const past = merge ? [...history.past.slice(0, -1), entry] : [...history.past, entry]
  return { past: past.slice(-HISTORY_LIMIT), future: [] }
}

/** Takes the last gesture to reverse and moves it to Redo. */
export function undoDocumentHistory<TSelection>(
  history: DocumentHistory<TSelection>,
): Readonly<{ history: DocumentHistory<TSelection>; entry: DocumentHistoryEntry<TSelection> }> | null {
  const entry = history.past.at(-1)
  if (entry === undefined) return null
  return { history: { past: history.past.slice(0, -1), future: [...history.future, entry] }, entry }
}

/** Takes the last reversed gesture to replay and moves it back to Undo. */
export function redoDocumentHistory<TSelection>(
  history: DocumentHistory<TSelection>,
): Readonly<{ history: DocumentHistory<TSelection>; entry: DocumentHistoryEntry<TSelection> }> | null {
  const entry = history.future.at(-1)
  if (entry === undefined) return null
  return { history: { past: [...history.past, entry], future: history.future.slice(0, -1) }, entry }
}

/** Identifies session-imported bytes that Undo or Redo may still need. */
export function retainedHistoryMediaIds<TSelection>(
  history: DocumentHistory<TSelection>,
  createdMediaIds: (batch: ChangeBatch) => readonly MediaId[],
): ReadonlySet<MediaId> {
  return new Set([...history.past, ...history.future].flatMap((entry) => createdMediaIds(entry.batch)))
}

/** Folds a server-confirmed duplicate into the batches that reference it. */
export function rebaseMediaMergeHistory<TSelection>(
  history: DocumentHistory<TSelection>,
  rebase: (batch: ChangeBatch) => ChangeBatch,
): DocumentHistory<TSelection> {
  /** Preserves each gesture boundary while rewriting its batch. */
  const rebaseEntry = (entry: DocumentHistoryEntry<TSelection>): DocumentHistoryEntry<TSelection> => {
    const batch = rebase(entry.batch)
    return batch === entry.batch ? entry : { ...entry, batch }
  }
  return { past: history.past.map(rebaseEntry), future: history.future.map(rebaseEntry) }
}

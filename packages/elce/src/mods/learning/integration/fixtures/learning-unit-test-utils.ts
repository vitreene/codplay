import { DocumentUnitStore } from '../../../../core/units/document-unit-store'
import type { ChangeBatch, UnitReader } from '../../../../core/units/unit-types'
import type { LearningDocument } from '../../document/learning-document'
import { LearningUnitCodec } from '../../units/learning-unit-codec'

/** Creates the unit reader a command factory receives in the editor. */
export function unitReaderOf(document: LearningDocument): UnitReader {
  return LearningUnitCodec.createStore(document).units
}

/** Creates an isolated unit store for a document fixture. */
export function unitStoreOf(document: LearningDocument): DocumentUnitStore<LearningDocument> {
  return LearningUnitCodec.createStore(document)
}

/** Applies committed unit batches to the document retained by a store test double. */
export function applyBatchesToDocument(document: LearningDocument, batches: readonly ChangeBatch[]): LearningDocument {
  const units = LearningUnitCodec.createStore(document)
  for (const batch of batches) {
    units.units.transact((transaction) => batch.changes.forEach((change) => {
      if (change.after === undefined) transaction.remove(change.key)
      else transaction.write(change.key, change.after)
    }))
  }
  return units.view()
}

/** Produces the patch between independent fixture values used by the real reader tests. */
export function patchBetweenFixtures(before: LearningDocument, after: LearningDocument) {
  const prior = unitReaderOf(before)
  const next = unitReaderOf(after)
  const kinds = ['document', 'scenario', 'catalog', 'chapter', 'page', 'bdc', 'media']
  const keys = new Set(kinds.flatMap((kind) => [...prior.keysOfKind(kind), ...next.keysOfKind(kind)]))
  return { units: [...keys].flatMap((key) => {
    const value = next.read(key)
    if (JSON.stringify(value) === JSON.stringify(prior.read(key))) return []
    return [value === undefined ? { key, removed: true as const } : { key, value }]
  }) }
}

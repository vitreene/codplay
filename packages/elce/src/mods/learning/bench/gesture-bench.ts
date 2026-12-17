import { applyDocumentCommand } from '../../../domain/commands/document-commands'
import type { LearningDocument } from '../document/learning-document'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { learningDocumentCommandService } from '../commands/learning-command-composition'
import { buildLargeLearningDocument, REFERENCE_LARGE_DOCUMENT_SHAPE, type LargeDocumentShape } from './large-document-generator'

/** One measured step of the bench: its label and its median duration in milliseconds. */
export type BenchMeasure = Readonly<{ label: string; medianMs: number }>

/** Runs `work` several times and returns the median duration in milliseconds. */
function medianDuration(work: () => void, runs: number): number {
  const durations = Array.from({ length: runs }, () => {
    const start = performance.now()
    work()
    return performance.now() - start
  }).sort((left, right) => left - right)
  return durations[Math.floor(durations.length / 2)] ?? 0
}

/** Builds the document and times the gestures whose cost grows with its size (the diagnostic table). */
export function measureGestures(shape: LargeDocumentShape = REFERENCE_LARGE_DOCUMENT_SHAPE): readonly BenchMeasure[] {
  const buildStart = performance.now()
  const document: LearningDocument = buildLargeLearningDocument(shape)
  const buildMs = performance.now() - buildStart
  const section = document.bdcs.find((bdc) => bdc.section?.markup.includes('mot'))
  if (section?.section == null) throw new Error('The generated document holds no Section.')
  const sectionUpdate = {
    type: 'bdc.section.update' as const,
    bdcId: section.id,
    title: section.section.title,
    markup: '<p>modifié</p>',
    content: { type: 'doc' as const, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'modifié' }] }] },
  }
  const data = document.toJSON()
  const storeStart = performance.now()
  const store = LearningUnitCodec.createStore(document)
  const storeBuildMs = performance.now() - storeStart
  const batch = learningDocumentCommandService.applyToStore(store, sectionUpdate)
  return [
    { label: `construction (${document.pages.length} pages)`, medianMs: buildMs },
    { label: 'applyDocumentCommand : mise à jour de Section', medianMs: medianDuration(() => { applyDocumentCommand(document, sectionUpdate) }, 7) },
    { label: 'JSON.stringify du document', medianMs: medianDuration(() => { JSON.stringify(data) }, 7) },
    { label: 'structuredClone du document', medianMs: medianDuration(() => { structuredClone(data) }, 7) },
    {
      label: 'commande sur unités : mise à jour de Section (écriture, règles, vue)',
      medianMs: medianDuration(() => { learningDocumentCommandService.applyToStore(store, sectionUpdate); store.view() }, 7),
    },
    { label: 'magasin : écriture des unités du document', medianMs: storeBuildMs },
    {
      label: 'magasin : annuler puis rétablir un lot de Section, relire la vue après chacun',
      medianMs: medianDuration(() => { store.revert(batch); store.view(); store.replay(batch); store.view() }, 7),
    },
    {
      label: 'panneau Scénario : pages.find par entrée',
      medianMs: medianDuration(() => { for (const page of document.pages) document.pages.find((candidate) => candidate.id === page.id) }, 7),
    },
  ]
}

/** Prints the measures as a table. */
export function printMeasures(measures: readonly BenchMeasure[]): void {
  for (const measure of measures) console.log(`${measure.medianMs.toFixed(1).padStart(9)} ms  ${measure.label}`)
}

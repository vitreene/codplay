import { createActor } from 'xstate'
import { describe, expect, it } from 'vitest'
import { DocumentUnitStore } from '../../../core/units/document-unit-store'
import type { ChangeBatch } from '../../../core/units/unit-types'
import { UnitImage, journalChangesOf } from '../../../core/persistence/local-cache/unit-image'
import type { DocumentSyncState, MediaBlob } from '../../../core/persistence/indexed-db/document-store-types'
import { BDC_TYPE, DEFAULT_PRESET_ID } from '../learning-definition'
import { BDC_LOCATION } from '../../../core/document/content-location'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import type { LearningDocument } from '../document/learning-document'
import { learningDocumentService } from '../document/learning-document-service'
import { learningControllerMachine as controllerMachine } from '../authoring/learning-controller-machine'
import { attachLearningDocumentPersistence as attachDocumentPersistence } from '../persistence/learning-document-persistence'
import type { LearningDocumentStore } from '../persistence/learning-document-store'
import { learningDocumentCodec } from '../persistence/learning-document-codec'

/** Keeps a document as an image of units plus a journal, like the IndexedDB store, without IndexedDB. */
class ImageJournalStore implements LearningDocumentStore {
  public image: UnitImage | null = null
  public journal: { documentId: string; changes: ReturnType<typeof journalChangesOf> }[] = []
  public wholeImageWrites = 0
  public compactions = 0
  public failNextAppend = false
  public holdNextAppend: (() => Promise<void>) | null = null
  public readonly syncStates = new Map<string, DocumentSyncState>()

  public async loadDocument(): Promise<LearningDocument | null> {
    if (this.image === null) return null
    const folded = new UnitImage(this.image.records('d'), this.image.nextUnitPosition)
    folded.replay(this.journal)
    return DocumentUnitStore.fromEntries(learningDocumentCodec.units, folded.entries()).view()
  }

  public async saveDocument(document: LearningDocument): Promise<void> {
    this.wholeImageWrites += 1
    this.image = UnitImage.fromEntries('d', DocumentUnitStore.fromDocument(learningDocumentCodec.units, document).units.snapshot())
    this.journal = []
  }

  public async saveDocumentAndDeleteMedia(document: LearningDocument): Promise<void> {
    await this.saveDocument(document)
  }

  public async appendBatches(documentId: string, _currentMediaIds: readonly string[], batches: readonly ChangeBatch[], _removedMediaIds: readonly string[] = []): Promise<void> {
    const holdAppend = this.holdNextAppend
    this.holdNextAppend = null
    await holdAppend?.()
    if (this.failNextAppend) {
      this.failNextAppend = false
      throw new Error('quota')
    }
    for (const batch of batches) this.journal.push({ documentId, changes: journalChangesOf(batch) })
  }

  public async compact(): Promise<void> {
    if (this.image === null) return
    this.compactions += 1
    const folded = new UnitImage(this.image.records('d'), this.image.nextUnitPosition)
    folded.replay(this.journal)
    this.image = folded
    this.journal = []
  }

  public async deleteDocument(): Promise<void> { }
  public async deleteMedia(): Promise<void> { }
  public async loadSyncState(documentId: string): Promise<DocumentSyncState> {
    return this.syncStates.get(documentId) ?? { documentId, remoteRevision: null, uploadedMediaIds: [], status: 'pending' }
  }
  public async saveSyncState(state: DocumentSyncState): Promise<void> {
    this.syncStates.set(state.documentId, state)
  }
  public async saveMedia(_media: MediaBlob): Promise<void> { }
  public async loadMedia(): Promise<Blob | null> { return null }
}

/** Gives the persistence a few turns to finish its queued writes. */
async function flushActor(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

/** The document as the persistence format writes it, to compare two documents by value. */
function written(document: LearningDocument | null): unknown {
  return document === null ? null : learningDocumentService.writeDocument(document)
}

describe('local cache journal', () => {
  it('writes one journal record with only the changed units for a gesture, and none of the image', async () => {
    const store = new ImageJournalStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    const persistence = await attachDocumentPersistence(actor, store, { compactionDelayMs: 60_000 })
    expect(store.wholeImageWrites).toBe(1)

    actor.send({ type: 'editor.access.activate' })
    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Renommé' } })
    await persistence.flushLocalChanges()

    expect(store.wholeImageWrites).toBe(1)
    expect(store.journal).toHaveLength(1)
    expect(store.journal[0]?.changes.map((change) => change.key)).toEqual(['document'])
    expect(written(await store.loadDocument())).toEqual(written(actor.getSnapshot().context.units.view()))
    persistence.detach()
    actor.stop()
  })

  it('reads back the document after several gestures, an Undo and a Redo, before and after compaction', async () => {
    const store = new ImageJournalStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    const persistence = await attachDocumentPersistence(actor, store, { compactionDelayMs: 60_000 })
    actor.send({ type: 'editor.access.activate' })
    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Un' } })
    actor.send({ type: 'document.apply', command: {
      type: 'bdc.create', bdcId: 'bdc-journal', bdcType: BDC_TYPE.QUESTION, presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    } })
    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Deux' } })
    actor.send({ type: 'history.undo' })
    actor.send({ type: 'history.redo' })
    await persistence.flushLocalChanges()
    const live = written(actor.getSnapshot().context.units.view())

    expect(store.journal.length).toBeGreaterThan(0)
    expect(written(await store.loadDocument())).toEqual(live)
    await store.compact()
    expect(store.journal).toHaveLength(0)
    expect(written(await store.loadDocument())).toEqual(live)
    persistence.detach()
    actor.stop()
  })

  it('folds the journal into the image once the application has been quiet, and when the project is closed', async () => {
    const store = new ImageJournalStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    const persistence = await attachDocumentPersistence(actor, store, { compactionDelayMs: 5 })
    actor.send({ type: 'editor.access.activate' })
    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Calme' } })
    await persistence.flushLocalChanges()
    expect(store.compactions).toBe(0)
    await new Promise<void>((resolve) => setTimeout(resolve, 30))
    await flushActor()
    expect(store.compactions).toBe(1)
    expect(store.journal).toHaveLength(0)

    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Fermeture' } })
    await persistence.flushLocalChanges()
    persistence.detach()
    await flushActor()
    expect(store.compactions).toBe(2)
    expect(store.journal).toHaveLength(0)
    expect(written(await store.loadDocument())).toEqual(written(actor.getSnapshot().context.units.view()))
    actor.stop()
  })

  it('replaces the whole image after a failed journal write, so the journal never has a hole', async () => {
    const store = new ImageJournalStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    const persistence = await attachDocumentPersistence(actor, store, { compactionDelayMs: 60_000 })
    actor.send({ type: 'editor.access.activate' })
    store.failNextAppend = true
    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Perdu' } })
    await expect(persistence.flushLocalChanges()).rejects.toThrow('quota')

    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Retrouvé' } })
    await persistence.flushLocalChanges()
    expect(store.wholeImageWrites).toBe(2)
    expect(written(await store.loadDocument())).toEqual(written(actor.getSnapshot().context.units.view()))
    persistence.detach()
    actor.stop()
  })

  it('replaces the image when a journal write fails before an already queued write', async () => {
    const store = new ImageJournalStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    const persistence = await attachDocumentPersistence(actor, store, { compactionDelayMs: 60_000 })
    actor.send({ type: 'editor.access.activate' })

    let markAppendStarted!: () => void
    let releaseAppend!: () => void
    const appendStarted = new Promise<void>((resolve) => { markAppendStarted = resolve })
    store.holdNextAppend = () => new Promise<void>((resolve) => {
      markAppendStarted()
      releaseAppend = resolve
    })
    store.failNextAppend = true
    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Écriture échouée' } })
    await appendStarted

    actor.send({ type: 'page.create', placement: { kind: PAGE_LOCATION.SCENARIO } })
    await flushActor()
    releaseAppend()
    await persistence.flushLocalChanges()

    expect(store.wholeImageWrites).toBe(2)
    expect(written(await store.loadDocument())).toEqual(written(actor.getSnapshot().context.units.view()))
    persistence.detach()
    actor.stop()
  })
})

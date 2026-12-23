import type { MediaId } from '../../document/content-document-types'
import { DocumentUnitStore } from '../../units/document-unit-store'
import type { ChangeBatch } from '../../units/unit-types'
import { IMAGE_STORES, appendJournal, compactImage, createImageStores, deleteImage, imageMediaIds, readImage, requestResult, writeImage } from '../local-cache/indexed-db-image'
import { markedPending } from '../local-cache/sync-marking'
import { UnitImage, journalChangesOf } from '../local-cache/unit-image'
import type { DocumentStore, DocumentStoreCodec, DocumentSyncState, MediaBlob } from './document-store-types'

const DATABASE_NAME = 'elce-poc'
const DATABASE_VERSION = 3
/** Holds the whole-document records of earlier versions; each is turned into an image the first time it is read. */
const LEGACY_DOCUMENT_STORE = 'documents'
const MEDIA_STORE = 'media'
const SYNC_STORE = 'sync'
/** Every object store a write to a document may touch. */
const DOCUMENT_STORES = [LEGACY_DOCUMENT_STORE, IMAGE_STORES.HEADERS, IMAGE_STORES.UNITS, IMAGE_STORES.JOURNAL, MEDIA_STORE, SYNC_STORE]

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
  })
}

/** Stores each document as an image of units plus a journal of gestures, with pending media blobs and sync checkpoints. */
export class IndexedDbDocumentStore<TDocument> implements DocumentStore<TDocument> {
  private readonly databasePromise: Promise<IDBDatabase>
  private readonly databaseName: string
  private readonly databaseVersion: number
  private readonly codec: DocumentStoreCodec<TDocument>

  /** Opens the document cache and adds its sync checkpoint store. */
  public constructor(
    codec: DocumentStoreCodec<TDocument>,
    databaseName: string = DATABASE_NAME,
    databaseVersion: number = DATABASE_VERSION,
  ) {
    this.codec = codec
    this.databaseName = databaseName
    this.databaseVersion = databaseVersion
    this.databasePromise = this.openDatabase()
  }

  /** Loads one project: its image with the journal replayed, or an earlier whole-document record. */
  public async loadDocument(documentId: string): Promise<TDocument | null> {
    const database = await this.databasePromise
    const transaction = database.transaction(DOCUMENT_STORES, 'readwrite')
    const transactionDone = transactionComplete(transaction)
    const read = await readImage(transaction, documentId)
    if (read !== null) {
      await transactionDone
      return DocumentUnitStore.fromEntries(this.codec.units, read.image.entries()).view()
    }
    const legacy = await requestResult(transaction.objectStore(LEGACY_DOCUMENT_STORE).get(documentId))
    if (legacy === undefined) {
      await transactionDone
      return null
    }
    const document = this.codec.readDocument(legacy)
    await writeImage(transaction, documentId, this.imageOf(document), this.codec.mediaIds(document))
    transaction.objectStore(LEGACY_DOCUMENT_STORE).delete(documentId)
    await transactionDone
    return document
  }

  /** Saves one project as a new image and marks it pending for server sync. */
  public async saveDocument(document: TDocument): Promise<void> {
    await this.saveDocumentAndDeleteMedia(document, [])
  }

  /** Saves a project as a new image and removes its unreferenced media in one transaction. */
  public async saveDocumentAndDeleteMedia(document: TDocument, mediaIds: readonly MediaId[]): Promise<void> {
    const database = await this.databasePromise
    const transaction = database.transaction(DOCUMENT_STORES, 'readwrite')
    const transactionDone = transactionComplete(transaction)
    const documentId = this.codec.documentId(document)
    await writeImage(transaction, documentId, this.imageOf(document), this.codec.mediaIds(document))
    transaction.objectStore(LEGACY_DOCUMENT_STORE).delete(documentId)
    for (const mediaId of mediaIds) transaction.objectStore(MEDIA_STORE).delete(mediaId)
    await this.markPending(documentId, this.codec.mediaIds(document), transaction, null)
    await transactionDone
  }

  /** Appends the gestures to the journal and marks the document pending; the image is not touched. */
  public async appendBatches(
    documentId: string,
    currentMediaIds: readonly MediaId[],
    batches: readonly ChangeBatch[],
    removedMediaIds: readonly MediaId[] = [],
  ): Promise<void> {
    const database = await this.databasePromise
    const transaction = database.transaction(DOCUMENT_STORES, 'readwrite')
    const transactionDone = transactionComplete(transaction)
    const records = batches.map((batch) => ({ documentId, changes: journalChangesOf(batch) }))
    await appendJournal(transaction, documentId, records, currentMediaIds)
    for (const mediaId of removedMediaIds) transaction.objectStore(MEDIA_STORE).delete(mediaId)
    await this.markPending(documentId, currentMediaIds, transaction, batches.flatMap((batch) => batch.changes.map((change) => change.key)))
    await transactionDone
  }

  /** Folds one project's journal into its image. */
  public async compact(documentId: string): Promise<void> {
    const database = await this.databasePromise
    const transaction = database.transaction([IMAGE_STORES.HEADERS, IMAGE_STORES.UNITS, IMAGE_STORES.JOURNAL], 'readwrite')
    const transactionDone = transactionComplete(transaction)
    await compactImage(transaction, documentId)
    await transactionDone
  }

  /** Removes one project's local image, checkpoint, and unshared media. */
  public async deleteDocument(documentId: string): Promise<void> {
    const database = await this.databasePromise
    const transaction = database.transaction(DOCUMENT_STORES, 'readwrite')
    const transactionDone = transactionComplete(transaction)
    const target = await requestResult(transaction.objectStore(IMAGE_STORES.HEADERS).get(documentId)) as { mediaIds: readonly MediaId[] } | undefined
    const legacy = await requestResult(transaction.objectStore(LEGACY_DOCUMENT_STORE).get(documentId)) as Record<string, unknown> | undefined
    const retainedMediaIds = new Set(await this.referencedMediaIds(transaction, documentId))
    const media = transaction.objectStore(MEDIA_STORE)
    for (const mediaId of [...(target?.mediaIds ?? []), ...(legacy === undefined ? [] : mediaIdsFrom(legacy))]) {
      if (!retainedMediaIds.has(mediaId)) media.delete(mediaId)
    }
    await deleteImage(transaction, documentId)
    transaction.objectStore(LEGACY_DOCUMENT_STORE).delete(documentId)
    transaction.objectStore(SYNC_STORE).delete(documentId)
    await transactionDone
  }

  /** Removes locally cached bytes after the server confirms their upload. */
  public async deleteMedia(mediaIds: readonly MediaId[]): Promise<void> {
    const database = await this.databasePromise
    const transaction = database.transaction(MEDIA_STORE, 'readwrite')
    const transactionDone = transactionComplete(transaction)
    const media = transaction.objectStore(MEDIA_STORE)
    for (const mediaId of mediaIds) media.delete(mediaId)
    await transactionDone
  }

  /** Removes local media bytes not referenced by any cached project document. */
  public async deleteOrphanedMedia(): Promise<void> {
    const database = await this.databasePromise
    const transaction = database.transaction(DOCUMENT_STORES, 'readwrite')
    const transactionDone = transactionComplete(transaction)
    const referencedMediaIds = await this.referencedMediaIds(transaction)
    const media = transaction.objectStore(MEDIA_STORE)
    const mediaKeys = await requestResult(media.getAllKeys())
    const orphanedIds = new Set(orphanedMediaIds(referencedMediaIds, mediaKeys.filter((key): key is string => typeof key === 'string')))
    for (const mediaId of mediaKeys) {
      if (typeof mediaId !== 'string' || orphanedIds.has(mediaId)) media.delete(mediaId)
    }
    await transactionDone
  }

  /** Loads the saved remote revision and whether the local document needs sync. */
  public async loadSyncState(documentId: string): Promise<DocumentSyncState> {
    const database = await this.databasePromise
    const transaction = database.transaction(SYNC_STORE, 'readonly')
    const transactionDone = transactionComplete(transaction)
    const stored = await requestResult(transaction.objectStore(SYNC_STORE).get(documentId)) as DocumentSyncState | undefined
    await transactionDone
    return stored ?? { documentId, remoteRevision: null, uploadedMediaIds: [], status: 'pending' }
  }

  /** Saves the remote checkpoint or conflict state for a local project. */
  public async saveSyncState(syncState: DocumentSyncState): Promise<void> {
    const database = await this.databasePromise
    const transaction = database.transaction(SYNC_STORE, 'readwrite')
    const transactionDone = transactionComplete(transaction)
    transaction.objectStore(SYNC_STORE).put(syncState)
    await transactionDone
  }

  /** Saves an imported media blob by its reusable media identifier. */
  public async saveMedia(media: MediaBlob): Promise<void> {
    const database = await this.databasePromise
    const transaction = database.transaction(MEDIA_STORE, 'readwrite')
    transaction.objectStore(MEDIA_STORE).put(media)
    await transactionComplete(transaction)
  }

  /** Loads an imported media blob without copying it out of IndexedDB. */
  public async loadMedia(mediaId: MediaId): Promise<Blob | null> {
    const database = await this.databasePromise
    const transaction = database.transaction(MEDIA_STORE, 'readonly')
    const media = await requestResult(transaction.objectStore(MEDIA_STORE).get(mediaId)) as MediaBlob | undefined
    await transactionComplete(transaction)
    return media?.blob ?? null
  }

  /** Marks a document pending in its checkpoint, keeping a saved conflict and the server revision. */
  private async markPending(
    documentId: string,
    mediaIds: readonly MediaId[],
    transaction: IDBTransaction,
    changedKeys: readonly string[] | null,
  ): Promise<void> {
    const sync = transaction.objectStore(SYNC_STORE)
    const stored = await requestResult(sync.get(documentId)) as DocumentSyncState | undefined
    sync.put(markedPending(stored, documentId, new Set(mediaIds), changedKeys))
  }

  /** Builds the image of a whole document, units numbered in creation order. */
  private imageOf(document: TDocument): UnitImage {
    return UnitImage.fromEntries(this.codec.documentId(document), DocumentUnitStore.fromDocument(this.codec.units, document).units.snapshot())
  }

  /** Lists the media every cached project references, those of earlier whole-document records included. */
  private async referencedMediaIds(transaction: IDBTransaction, exceptDocumentId?: string): Promise<MediaId[]> {
    const legacy = await requestResult(transaction.objectStore(LEGACY_DOCUMENT_STORE).getAll()) as Record<string, unknown>[]
    const legacyMediaIds = legacy.filter((stored) => stored.id !== exceptDocumentId).flatMap(mediaIdsFrom)
    return [...legacyMediaIds, ...await imageMediaIds(transaction, exceptDocumentId)]
  }

  private openDatabase(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(this.databaseName, this.databaseVersion)
      request.onupgradeneeded = () => {
        const database = request.result
        if (!database.objectStoreNames.contains(LEGACY_DOCUMENT_STORE)) database.createObjectStore(LEGACY_DOCUMENT_STORE, { keyPath: 'id' })
        if (!database.objectStoreNames.contains(MEDIA_STORE)) database.createObjectStore(MEDIA_STORE, { keyPath: 'id' })
        if (!database.objectStoreNames.contains(SYNC_STORE)) database.createObjectStore(SYNC_STORE, { keyPath: 'documentId' })
        createImageStores(database)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  }
}

/** Reads media identifiers from an earlier whole-document record without requiring its version. */
function mediaIdsFrom(stored: Record<string, unknown>): MediaId[] {
  if (!Array.isArray(stored.medias)) return []
  return stored.medias.flatMap((media: unknown) => {
    if (typeof media !== 'object' || media === null || !('id' in media)) return []
    const mediaId = media.id
    return typeof mediaId === 'string' ? [mediaId] : []
  })
}

/** Lists stored media keys that no local project references. */
export function orphanedMediaIds(referencedMediaIds: readonly MediaId[], storedMediaIds: readonly MediaId[]): MediaId[] {
  const referenced = new Set(referencedMediaIds)
  return storedMediaIds.filter((mediaId) => !referenced.has(mediaId))
}

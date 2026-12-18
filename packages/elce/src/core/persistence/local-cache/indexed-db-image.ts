import type { MediaId } from '../../document/content-document-types'
import { UnitImage } from './unit-image'
import type { ImageHeader, JournalRecord, UnitRecord } from './local-cache-types'

/** Names the IndexedDB object stores of the local image and its journal. */
export const IMAGE_STORES = { HEADERS: 'headers', UNITS: 'units', JOURNAL: 'journal' } as const

/** Name of the journal index that lists a document's records. */
const JOURNAL_BY_DOCUMENT = 'documentId'

/** Waits for one IndexedDB request. */
export function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** Creates the object stores of the image and the journal. */
export function createImageStores(database: IDBDatabase): void {
  if (!database.objectStoreNames.contains(IMAGE_STORES.HEADERS)) database.createObjectStore(IMAGE_STORES.HEADERS, { keyPath: 'documentId' })
  if (!database.objectStoreNames.contains(IMAGE_STORES.UNITS)) database.createObjectStore(IMAGE_STORES.UNITS, { keyPath: ['documentId', 'key'] })
  if (!database.objectStoreNames.contains(IMAGE_STORES.JOURNAL)) {
    const journal = database.createObjectStore(IMAGE_STORES.JOURNAL, { autoIncrement: true })
    journal.createIndex(JOURNAL_BY_DOCUMENT, 'documentId')
  }
}

/** Range covering every unit record of one document. */
function unitsOf(documentId: string): IDBKeyRange {
  return IDBKeyRange.bound([documentId], [documentId, []])
}

/** The image of a document with its journal replayed, and the journal keys to delete once it is folded. */
export interface ReadImage {
  readonly header: ImageHeader
  readonly image: UnitImage
  readonly journalKeys: readonly IDBValidKey[]
}

/** Reads a document's image and replays its journal; `null` when the cache holds no image of it. */
export async function readImage(transaction: IDBTransaction, documentId: string): Promise<ReadImage | null> {
  const header = await requestResult(transaction.objectStore(IMAGE_STORES.HEADERS).get(documentId)) as ImageHeader | undefined
  if (header === undefined) return null
  const records = await requestResult(transaction.objectStore(IMAGE_STORES.UNITS).getAll(unitsOf(documentId))) as UnitRecord[]
  const journal = transaction.objectStore(IMAGE_STORES.JOURNAL).index(JOURNAL_BY_DOCUMENT)
  const journalRecords = await requestResult(journal.getAll(IDBKeyRange.only(documentId))) as JournalRecord[]
  const journalKeys = await requestResult(journal.getAllKeys(IDBKeyRange.only(documentId)))
  const image = new UnitImage(records, header.nextPosition)
  image.replay(journalRecords)
  return { header, image, journalKeys }
}

/** Replaces a document's whole image and empties its journal. */
export async function writeImage(transaction: IDBTransaction, documentId: string, image: UnitImage, mediaIds: readonly MediaId[]): Promise<void> {
  const units = transaction.objectStore(IMAGE_STORES.UNITS)
  units.delete(unitsOf(documentId))
  await deleteJournal(transaction, documentId)
  for (const record of image.records(documentId)) units.put(record)
  transaction.objectStore(IMAGE_STORES.HEADERS).put({ documentId, nextPosition: image.nextUnitPosition, mediaIds } satisfies ImageHeader)
}

/** Removes a document's image and journal. */
export async function deleteImage(transaction: IDBTransaction, documentId: string): Promise<void> {
  transaction.objectStore(IMAGE_STORES.UNITS).delete(unitsOf(documentId))
  transaction.objectStore(IMAGE_STORES.HEADERS).delete(documentId)
  await deleteJournal(transaction, documentId)
}

/** Appends one journal record per gesture and keeps the header's media list current. */
export async function appendJournal(
  transaction: IDBTransaction,
  documentId: string,
  records: readonly JournalRecord[],
  mediaIds: readonly MediaId[],
): Promise<void> {
  const headers = transaction.objectStore(IMAGE_STORES.HEADERS)
  const header = await requestResult(headers.get(documentId)) as ImageHeader | undefined
  if (header === undefined) throw new Error('Aucune image locale à laquelle ajouter le journal.')
  const journal = transaction.objectStore(IMAGE_STORES.JOURNAL)
  for (const record of records) journal.add(record)
  headers.put({ ...header, mediaIds } satisfies ImageHeader)
}

/** Folds a document's journal into its image: rewrites the units it touched and empties it. */
export async function compactImage(transaction: IDBTransaction, documentId: string): Promise<void> {
  const read = await readImage(transaction, documentId)
  if (read === null || read.journalKeys.length === 0) return
  const units = transaction.objectStore(IMAGE_STORES.UNITS)
  for (const record of read.image.touchedRecords(documentId)) units.put(record)
  for (const key of read.image.removedKeys()) units.delete([documentId, key])
  const journal = transaction.objectStore(IMAGE_STORES.JOURNAL)
  for (const key of read.journalKeys) journal.delete(key)
  transaction.objectStore(IMAGE_STORES.HEADERS).put({ ...read.header, nextPosition: read.image.nextUnitPosition } satisfies ImageHeader)
}

/** Lists the media every image of the cache references, without rebuilding any document. */
export async function imageMediaIds(transaction: IDBTransaction, exceptDocumentId?: string): Promise<MediaId[]> {
  const headers = await requestResult(transaction.objectStore(IMAGE_STORES.HEADERS).getAll()) as ImageHeader[]
  return headers.filter((header) => header.documentId !== exceptDocumentId).flatMap((header) => [...header.mediaIds])
}

/** Removes every journal record of one document. */
async function deleteJournal(transaction: IDBTransaction, documentId: string): Promise<void> {
  const journal = transaction.objectStore(IMAGE_STORES.JOURNAL)
  const keys = await requestResult(journal.index(JOURNAL_BY_DOCUMENT).getAllKeys(IDBKeyRange.only(documentId)))
  for (const key of keys) journal.delete(key)
}

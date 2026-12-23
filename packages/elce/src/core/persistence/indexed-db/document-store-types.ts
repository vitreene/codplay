import type { MediaId } from '../../document/content-document-types'
import type { DocumentUnitCodec } from '../../units/document-unit-store'
import type { ChangeBatch, UnitKey } from '../../units/unit-types'

export interface MediaBlob {
  readonly id: MediaId
  readonly blob: Blob
}

/** Describes the local synchronization checkpoint for one project document. */
export interface DocumentSyncState {
  readonly documentId: string
  readonly remoteRevision: number | null
  readonly uploadedMediaIds: readonly MediaId[]
  readonly status: 'pending' | 'synced' | 'conflict'
  readonly independentCopyOf?: string
  readonly mediaSourceProjectIds?: Readonly<Record<MediaId, string>>
  /**
   * Units changed since the server last confirmed the document. Absent when
   * that set is not known (a full replacement is then what the server needs).
   */
  readonly pendingUnitKeys?: readonly UnitKey[]
}

export interface DocumentStoreCodec<TDocument> {
  /** Says how the document is split into the units the local cache keeps. */
  readonly units: DocumentUnitCodec<TDocument>
  readDocument(value: unknown): TDocument
  writeDocument(document: TDocument): unknown
  documentId(document: TDocument): string
  mediaIds(document: TDocument): readonly MediaId[]
}

export interface DocumentStore<TDocument> {
  loadDocument(documentId: string): Promise<TDocument | null>
  /** Replaces the whole local copy: a new image, and an empty journal. */
  saveDocument(document: TDocument): Promise<void>
  /** Replaces the whole local copy and removes the media nothing references any more. */
  saveDocumentAndDeleteMedia(document: TDocument, mediaIds: readonly MediaId[]): Promise<void>
  /**
   * Adds the batches of the gestures since the last write to the journal, which
   * is the only write a gesture costs. `document` is the document after them.
   */
  appendBatches(
    documentId: string,
    currentMediaIds: readonly MediaId[],
    batches: readonly ChangeBatch[],
    removedMediaIds?: readonly MediaId[],
  ): Promise<void>
  /** Folds the journal into the image and empties it. */
  compact(documentId: string): Promise<void>
  deleteDocument(documentId: string): Promise<void>
  deleteMedia(mediaIds: readonly MediaId[]): Promise<void>
  loadSyncState(documentId: string): Promise<DocumentSyncState>
  saveSyncState(syncState: DocumentSyncState): Promise<void>
  saveMedia(media: MediaBlob): Promise<void>
  loadMedia(mediaId: MediaId): Promise<Blob | null>
}

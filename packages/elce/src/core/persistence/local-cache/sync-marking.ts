import type { MediaId } from '../../document/content-document-types'
import type { UnitKey } from '../../units/unit-types'
import type { DocumentSyncState } from '../indexed-db/document-store-types'

/**
 * Gives the checkpoint a local write leaves behind: the document is pending,
 * a saved conflict stays a conflict, and the server revision is kept.
 * `changedKeys` lists the units of a journal write; `null` stands for a whole
 * replacement, after which the pending units are no longer known.
 */
export function markedPending(
  stored: DocumentSyncState | undefined,
  documentId: string,
  mediaIds: ReadonlySet<MediaId>,
  changedKeys: readonly UnitKey[] | null,
): DocumentSyncState {
  const known = stored?.pendingUnitKeys ?? (stored?.status === 'synced' ? [] : undefined)
  const pendingUnitKeys = changedKeys === null || known === undefined ? undefined : [...new Set([...known, ...changedKeys])]
  return {
    documentId,
    remoteRevision: stored?.remoteRevision ?? null,
    uploadedMediaIds: stored?.uploadedMediaIds.filter((mediaId) => mediaIds.has(mediaId)) ?? [],
    status: stored?.status === 'conflict' ? 'conflict' : 'pending',
    ...(pendingUnitKeys === undefined ? {} : { pendingUnitKeys }),
  }
}

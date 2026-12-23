import type { PageId } from '../document/content-document-types'
import type { UnitPatch } from '../units/unit-patch'

export const POPUP_PREVIEW_SESSION_PARAM = 'elce-preview-session'
export const POPUP_PREVIEW_PROJECT_PARAM = 'elce-preview-project'
export const POPUP_PREVIEW_PAGE_PARAM = 'elce-preview-page'
export const POPUP_PREVIEW_MOD_PARAM = 'mod'

export type PopupPreviewRequest = Readonly<{
  type: 'ready' | 'synchronize'
  sessionId: string
  requestId: number
}>

export type PopupPreviewResponse<DocumentPayload = unknown> =
  | Readonly<{
      type: 'theme-stylesheet'
      sessionId: string
      cssText: string
    }>
  | Readonly<{
      type: 'editor-changed'
      sessionId: string
    }>
  | Readonly<{
      type: 'snapshot'
      sessionId: string
      requestId: number
      document: DocumentPayload
      selectedPageId: PageId | null
      stylesheet?: string
      /** Rank of the last patch this document already includes; the reader applies the patches that follow. */
      sequence?: number
    }>

/**
 * The units a gesture changed, sent instead of a snapshot when the owner holds its document as units.
 * It is a separate message so readers that only follow snapshots never receive it.
 */
export type PopupPreviewUnitsResponse = Readonly<{
  type: 'units'
  sessionId: string
  /** Rank of this patch among the patches the owner sent in this session, starting at 1. */
  sequence: number
  patch: UnitPatch
}>

/**
 * The page the editor now shows, sent instead of a snapshot when the owner follows its document as units:
 * the reader moves to that page without rebuilding itself.
 */
export type PopupPreviewSelectionResponse = Readonly<{
  type: 'selection'
  sessionId: string
  selectedPageId: PageId | null
}>

/** Encodes snapshots at the owner boundary and decodes them in the receiving mod. */
export interface PopupPreviewDocumentCodec<Document, DocumentPayload = unknown> {
  encode(document: Document): DocumentPayload
  decode(payload: unknown): Document
}

/** Recognizes a request sent by a preview reader in the current browser origin. */
export function isPopupPreviewRequest(value: unknown): value is PopupPreviewRequest {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PopupPreviewRequest>
  return (candidate.type === 'ready' || candidate.type === 'synchronize')
    && typeof candidate.sessionId === 'string'
    && Number.isSafeInteger(candidate.requestId)
}

/** Recognizes a response sent by the editor to its preview reader. */
export function isPopupPreviewResponse(value: unknown): value is PopupPreviewResponse<unknown> {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PopupPreviewResponse<unknown>>
  if (candidate.type === 'theme-stylesheet') {
    return typeof candidate.sessionId === 'string' && typeof candidate.cssText === 'string'
  }
  if (candidate.type === 'editor-changed') return typeof candidate.sessionId === 'string'
  return candidate.type === 'snapshot'
    && typeof candidate.sessionId === 'string'
    && Number.isSafeInteger(candidate.requestId)
    && (candidate.stylesheet === undefined || typeof candidate.stylesheet === 'string')
    && (candidate.sequence === undefined || Number.isSafeInteger(candidate.sequence))
    && 'document' in candidate
}

/** Recognizes a unit patch sent by the editor to a reader that follows units. */
export function isPopupPreviewUnitsResponse(value: unknown): value is PopupPreviewUnitsResponse {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PopupPreviewUnitsResponse>
  return candidate.type === 'units'
    && typeof candidate.sessionId === 'string'
    && Number.isSafeInteger(candidate.sequence)
    && typeof candidate.patch === 'object' && candidate.patch !== null
    && Array.isArray(candidate.patch.units)
}

/** Recognizes the page the editor now shows, sent to a reader that follows units. */
export function isPopupPreviewSelectionResponse(value: unknown): value is PopupPreviewSelectionResponse {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PopupPreviewSelectionResponse>
  return candidate.type === 'selection'
    && typeof candidate.sessionId === 'string'
    && (candidate.selectedPageId === null || typeof candidate.selectedPageId === 'string')
}
